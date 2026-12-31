/** Cuts, beeps and synthesised effects. No sound files are used. */
import type { Edit, SfxKind } from "./edit.ts";
import { FPS, mapPoint, mapRange, RATE, SAMPLES_PER_FRAME, type Span, type Timeline } from "./timeline.ts";

const FADE_S = 0.01;
const BEEP_DB = -12;
/** Peak of the short ding that plays whenever a text box appears, so viewers look up and read it. */
const MESSAGE_DB = -11;
/** The hook is there from the first frame; its ding waits a moment so players do not swallow it. */
const HOOK_DING_S = 0.05;
const STEREO = `aformat=sample_fmts=fltp:sample_rates=${RATE}:channel_layouts=stereo`;

export interface Effect {
  kind: SfxKind;
  db: number;
  /** Output seconds. */
  at: number;
}

export interface SoundPlan {
  effects: Effect[];
  beeps: Span[];
}

/** Moves effects and beeps to output time. Throws if one was cut away. */
export function planSound(edit: Edit, timeline: Timeline): SoundPlan {
  const problems: string[] = [];
  const beeps = edit.beeps.flatMap(([a, b]) => {
    const spans = mapRange(timeline, a, b);
    if (!spans.length) problems.push(`beep (${a} to ${b}) is wholly in a removed part`);
    return spans;
  });
  const effects = edit.sfx.flatMap((sfx): Effect[] => {
    const at = "atOut" in sfx ? sfx.atOut : mapPoint(timeline, sfx.at);
    if (at === null) problems.push(`sfx ${sfx.kind} at ${(sfx as { at: number }).at} is in a removed part`);
    else if (at >= timeline.seconds - 1 / FPS) {
      problems.push(`sfx ${sfx.kind} at output ${at.toFixed(2)} s is not inside the clip (${timeline.seconds.toFixed(2)} s)`);
    } else return [{ kind: sfx.kind, db: sfx.db, at }];
    return [];
  });
  const message = (at: number): Effect => ({ kind: "message", db: MESSAGE_DB, at });
  if (edit.hook) effects.push(message(HOOK_DING_S));
  for (const strip of edit.strips) effects.push(...mapRange(timeline, strip.from, strip.to).map((span) => message(span.t0)));
  if (problems.length) throw new Error(`Edit "${edit.id}":\n  ${problems.join("\n  ")}`);
  return { effects, beeps };
}

/**
 * The voice of the pieces, joined. Input i is piece i; a freeze has no input of its own. `track` is
 * the sound track of the video that is heard, counted from 0.
 */
export function voiceGraph(timeline: Timeline, inputs: (number | null)[], track = 0): string {
  const chains = timeline.pieces.map((piece, i) => {
    const samples = piece.frames * SAMPLES_PER_FRAME;
    const input = inputs[i];
    const source =
      input === null || input === undefined
        ? `anullsrc=r=${RATE}:cl=stereo,atrim=end_sample=${samples}`
        : `[${input}:a:${track}]aresample=${RATE}:async=1:first_pts=0,${STEREO},apad=whole_len=${samples},atrim=end_sample=${samples}`;
    const fade = Math.min(FADE_S * RATE, Math.floor(samples / 2));
    return (
      `${source},${STEREO},asetpts=N/SR/TB,afade=t=in:ss=0:ns=${fade},` +
      `afade=t=out:ss=${samples - fade}:ns=${fade}[a${i}]`
    );
  });
  const labels = timeline.pieces.map((_, i) => `[a${i}]`).join("");
  return `${chains.join(";")};${labels}concat=n=${timeline.pieces.length}:v=0:a=1[a]`;
}

/** Mono sources. The number in front of each was measured to bring its peak to 0 dBFS, so `db` is its peak. */
const EFFECTS: Record<SfxKind, string> = {
  // A low hit that falls from 110 to 45 Hz, with an overtone that small speakers can play.
  boom:
    "aevalsrc='0.893*min(t/0.003,1)*exp(-t/0.16)*(sin(2*PI*(45*t+65*0.07*(1-exp(-t/0.07))))" +
    "+0.35*sin(4*PI*(45*t+65*0.07*(1-exp(-t/0.07)))))':s=48000:d=0.8",
  ding:
    "aevalsrc='0.725*min(t/0.002,1)*min((1.1-t)/0.05,1)*(sin(2*PI*1318*t)*exp(-t/0.3)+0.5*sin(2*PI*2637*t)*exp(-t/0.18)" +
    "+0.25*sin(2*PI*3951*t)*exp(-t/0.1))':s=48000:d=1.1",
  // The ding, but short enough not to ring over the voice.
  message:
    "aevalsrc='0.794*min(t/0.002,1)*min((0.3-t)/0.05,1)*(sin(2*PI*1318*t)*exp(-t/0.075)+0.5*sin(2*PI*2637*t)*exp(-t/0.05))'" +
    ":s=48000:d=0.3",
  whoosh:
    "anoisesrc=r=48000:a=1:c=white:seed=7:d=0.45,bandpass=f=1400:width_type=o:w=1.6," +
    "volume='1.539*pow(sin(PI*min(t,0.45)/0.45),2)':eval=frame",
  womp:
    "aevalsrc='if(lt(t,0.32)," +
    "0.823*min(t/0.01,1)*min((0.32-t)/0.04,1)*(sin(2*PI*(294*t-30*t*t))+0.4*sin(4*PI*(294*t-30*t*t)))," +
    "0.823*min((t-0.32)/0.01,1)*min((0.95-t)/0.25,1)*(sin(2*PI*(233*(t-0.32)-55*pow(t-0.32,2)))" +
    "+0.4*sin(4*PI*(233*(t-0.32)-55*pow(t-0.32,2)))))':s=48000:d=0.95",
};

// The sources are mono. Each channel gets them at full level; a plain change of layout would take 3 dB off.
const delayed = (source: string, at: number) =>
  `${source},aresample=${RATE},pan=stereo|c0=c0|c1=c0,${STEREO},asetnsamples=n=480:p=0,` +
  `adelay=delays=${Math.round(at * RATE)}S:all=1`;

/**
 * Levelled voice plus beeps and effects. `level` is the filter that brought the voice to level. Under a
 * beep the voice is silent. Nothing else is turned down.
 */
export function mixGraph(plan: SoundPlan, level: string): string {
  const muted = plan.beeps.map((b) => `between(t,${b.t0.toFixed(4)},${(b.t1 - 1e-4).toFixed(4)})`).join("+");
  const voice = `[0:a:0]${level}${muted ? `,asetnsamples=n=48:p=0,volume=0:enable='${muted}'` : ""},${STEREO}[m0]`;
  const extra = [
    ...plan.beeps.map((b) => {
      const length = b.t1 - b.t0;
      return delayed(
        `sine=f=1000:r=${RATE}:d=${length.toFixed(4)},volume=${(BEEP_DB + 18.0618).toFixed(2)}dB,` +
          `afade=t=in:d=0.005,afade=t=out:st=${Math.max(0, length - 0.005).toFixed(4)}:d=0.005`,
        b.t0,
      );
    }),
    ...plan.effects.map((e) => delayed(`${EFFECTS[e.kind]},volume=${e.db}dB`, e.at)),
  ].map((chain, i) => `${chain}[m${i + 1}]`);
  if (!extra.length) return `${voice};[m0]anull[a]`;
  const labels = Array.from({ length: extra.length + 1 }, (_, i) => `[m${i}]`).join("");
  return `${voice};${extra.join(";")};${labels}amix=inputs=${extra.length + 1}:duration=first:normalize=0[a]`;
}
