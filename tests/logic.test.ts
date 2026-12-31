/** Everything about an edit that needs no video: times, sound plan, captions, checks and text places. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { textWidth as assWidth } from "../skills/make-clips/scripts/lib/ass.ts";
import { captionEvents, editedWords, mask, maskBeeped } from "../skills/make-clips/scripts/lib/captions.ts";
import { parseEdit, type EditContext } from "../skills/make-clips/scripts/lib/edit.ts";
import { camCrop, cameraInGame, pieceSource, videoGraph } from "../skills/make-clips/scripts/lib/render.ts";
import { planSound, voiceGraph } from "../skills/make-clips/scripts/lib/sound.ts";
import { fitBox, HOOK, LEFT, planText, RIGHT, STRIP, textWidth } from "../skills/make-clips/scripts/lib/text.ts";
import { buildTimeline, mapPoint, mapRange } from "../skills/make-clips/scripts/lib/timeline.ts";
import type { Word } from "../skills/make-clips/scripts/lib/words.ts";

const STREAM: Omit<EditContext, "id"> = { durationS: 100, w: 1920, h: 1080, hasCamera: true };
const parse = (more: object = {}, context: Partial<EditContext> = {}) =>
  parseEdit(
    { id: "a", segments: [{ in: 10, out: 14 }, { in: 20, out: 23 }, { freeze: 23, dur: 1 }, { in: 30, out: 32 }], ...more },
    { id: "a", ...STREAM, ...context },
  );
/** An edit that shows the words of the transcript. */
const spoken = (more: object = {}) => parse({ captions: { from: "scan" }, ...more });
const word = (text: string, t0: number, t1: number, speaker: Word["speaker"] = "me"): Word => ({
  text,
  t0,
  t1,
  p: 1,
  unclear: false,
  speaker,
});
const spans = (list: { t0: number; t1: number }[]) => list.map((s) => [+s.t0.toFixed(3), +s.t1.toFixed(3)]);
const timeline = buildTimeline(parse().segments);
const camera: [number, number, number, number] = [1484, 806, 400, 224];

test("segments become whole frames with no gaps", () => {
  assert.equal(timeline.frames, 600);
  assert.deepEqual(timeline.pieces.map((p) => [p.from, p.frames, p.at]), [[600, 240, 0], [1200, 180, 240], [1380, 60, 420], [1800, 120, 480]]);
  const odd = buildTimeline([{ in: 1.004, out: 2.011 }, { in: 3.333, out: 4.444 }]);
  assert.deepEqual(odd.pieces.map((p) => [p.from, p.frames, p.at]), [[60, 61, 0], [200, 67, 61]]);
});

test("ranges are mapped through cuts and clipped", () => {
  assert.deepEqual(spans(mapRange(timeline, 11, 12)), [[1, 2]]);
  assert.deepEqual(spans(mapRange(timeline, 13, 21)), [[3, 5]]);
  assert.deepEqual(spans(mapRange(timeline, 8, 10.5)), [[0, 0.5]]);
  assert.deepEqual(spans(mapRange(timeline, 15, 19)), []);
  assert.deepEqual(spans(mapRange(timeline, 9, 10)), []);
});

test("a freeze is shown by what covers its moment", () => {
  assert.deepEqual(spans(mapRange(timeline, 22, 24)), [[6, 8]]);
  assert.deepEqual(spans(mapRange(timeline, 23, 24)), [[7, 8]]);
  assert.deepEqual(spans(mapRange(timeline, 22, 23)), [[6, 7]]);
  assert.deepEqual(spans(mapRange(timeline, 22.5, 31)), [[6.5, 9]]);
});

test("moments are mapped, the freeze first", () => {
  assert.equal(mapPoint(timeline, 10), 0);
  assert.equal(mapPoint(timeline, 21.5), 5.5);
  assert.equal(mapPoint(timeline, 23), 7);
  assert.equal(mapPoint(timeline, 14), 4);
  assert.equal(mapPoint(timeline, 31), 9);
  assert.equal(mapPoint(timeline, 17), null);
});

test("sound follows the cuts, a freeze is silent and the chosen track is heard", () => {
  const graph = voiceGraph(timeline, [0, 1, null, 2]);
  assert.match(graph, /\[0:a:0\]/);
  assert.match(graph, /atrim=end_sample=192000/);
  assert.match(graph, /anullsrc=r=48000:cl=stereo,atrim=end_sample=48000/);
  assert.match(graph, /afade=t=out:ss=191520:ns=480/);
  assert.match(voiceGraph(timeline, [0, 1, null, 2], 2), /\[2:a:2\]aresample/);
  const plan = planSound(parse({ beeps: [[13.5, 20.5]], sfx: [{ kind: "boom", at: 23 }, { kind: "ding", atOut: 2 }] }), timeline);
  assert.deepEqual(spans(plan.beeps), [[3.5, 4.5]]);
  assert.deepEqual(plan.effects, [{ kind: "boom", db: -8, at: 7 }, { kind: "ding", db: -8, at: 2 }]);
  assert.throws(() => planSound(parse({ beeps: [[15, 16]] }), timeline), /beep \(15 to 16\) is wholly in a removed part/);
  assert.throws(() => planSound(parse({ sfx: [{ kind: "womp", at: 17 }] }), timeline), /sfx womp at 17 is in a removed part/);
  assert.throws(() => planSound(parse({ sfx: [{ kind: "womp", atOut: 10 }] }), timeline), /not inside the clip/);
});

test("fixes replace transcript words and drops remove them", () => {
  const scan = [word("left", 10, 10.4), word("rigt", 10.5, 10.9), word("tern", 11, 11.4), word("now", 12, 12.4)];
  const words = editedWords(scan, { from: "scan", drop: [[11.9, 12.5]], fix: [{ t0: 10.4, t1: 11.6, text: "right turn" }] });
  assert.deepEqual(words.map((w) => w.text), ["left", "right", "turn"]);
  assert.deepEqual(spans(words.slice(1)), [[10.4, 11], [11, 11.6]]);
  const only = editedWords(scan, { from: "none", drop: [], fix: [{ t0: 1, t1: 2, text: "typed by" }] });
  assert.deepEqual(only.map((w) => w.text), ["typed", "by"]);
});

test("beeped words are masked and keep their punctuation", () => {
  assert.equal(mask("darn"), "d***");
  assert.equal(mask("Heck!?"), "H***!?");
  assert.equal(mask('"blast,'), '"b***,');
  const words = [word("oh", 1, 1.3), word("heck", 1.3, 1.6), word("no", 1.6, 2)];
  assert.deepEqual(maskBeeped(words, [[1.3, 1.6]]).map((w) => w.text), ["oh", "h***", "no"]);
  // A short beep in the middle of a long word masks it too.
  assert.deepEqual(maskBeeped(words, [[1.75, 1.8]]).map((w) => w.text), ["oh", "heck", "n***"]);
});

test("captions are in clip time, without cut words or those of other speakers", () => {
  const scan = [word("ready", 11, 11.5), word("skipped", 16, 16.5), word("guard", 12, 12.4, "npc"), word("jump", 21, 21.5)];
  const { events } = captionEvents(scan, spoken({ beeps: [[21, 21.5]] }), timeline, 740);
  assert.deepEqual(events.map((e) => e.text), ["ready", "j***"]);
  assert.deepEqual(events.map((e) => e.t0), [1, 5]);
  assert.ok(events.every((e) => e.line.includes("\\pos(540,740)")));
});

test("without being asked, no words of the transcript are shown", () => {
  assert.equal(parse().captions.from, "none");
  assert.deepEqual(captionEvents([word("ready", 11, 11.5)], parse(), timeline, 740).events, []);
});

test("a fix that is cut away is an error, one that straddles a cut is clipped", () => {
  const gone = { captions: { fix: [{ t0: 15, t1: 16, text: "never shown" }] } };
  assert.throws(() => captionEvents([], parse(gone), timeline, 740), /caption fix "never shown" \(15 to 16\) is wholly/);
  const half = { captions: { fix: [{ t0: 13.5, t1: 15.5, text: "stays gone" }] } };
  const { events, warnings } = captionEvents([], parse(half), timeline, 740);
  assert.deepEqual(events.map((e) => e.text), ["stays"]);
  assert.match(warnings[0]!, /"gone" is cut away/);
});

test("a caption does not outlive a cut, but stays over a freeze", () => {
  const end = (t0: number) => captionEvents([word("landed", t0, t0 + 0.4)], spoken(), timeline, 740).events[0]!;
  // Ends at 13.9, a tenth before the cut at output 4 s.
  assert.equal(end(13.5).t1, 4);
  assert.match(end(13.5).line, /^Dialogue: 0,0:00:03\.50,0:00:04\.00,/);
  // Ends at 22.9, before the freeze at output 7 s.
  assert.ok(end(22.5).t1 > 7);
});

test("a word Anton cannot draw is named", () => {
  assert.throws(() => captionEvents([word("こんにちは", 11, 12)], spoken(), timeline, 740), /cannot draw the word.*at 11/);
});

test("unknown keys, bad times and missing characters are all named", () => {
  assert.throws(
    () =>
      parse({
        oops: 1,
        segments: [{ in: 5, out: 4 }, { in: 1, out: 200, zoom: 2 }, { freeze: 3, dur: 1, zoomTo: 1.1 }],
        cam: { mode: "small" },
        hook: { text: "こんにちは", size: 3 },
        strips: [{ text: "hi {x}", from: 3, to: 2, look: "red" }],
        captions: { from: "file", fix: [{ t0: 2, t1: 1, text: "x" }] },
        sfx: [{ kind: "bang", at: 1, atOut: 1 }],
      }),
    (error: Error) => {
      for (const part of [
        'unknown key "oops"',
        "out 4 is not at least a frame after in 5",
        "segments[1].out: must be a number from 0 to 100",
        "segments[1].zoom",
        'segments[2]: unknown key "zoomTo"',
        "cam.mode: must be one of box, big, tight, none",
        'hook: unknown key "size"',
        "hook.text: Anton cannot draw",
        'strips[0].text: Anton cannot draw "{" (U+007b)',
        "to 2 is not after from 3",
        "strips[0].look",
        "captions.from",
        "end 1 is not after start 2",
        "sfx[0].kind",
        'exactly one of "at" and "atOut"',
      ]) {
        assert.ok(error.message.includes(part), `missing "${part}" in\n${error.message}`);
      }
      return true;
    },
  );
});

test("the clip length, the id and the camera are checked", () => {
  assert.throws(() => parse({ segments: [{ in: 0, out: 5 }] }), /5\.00 s long; it must be 6 to 45 s/);
  assert.throws(() => parse({ segments: [{ in: 0, out: 46 }] }), /46\.00 s long/);
  assert.throws(() => parse({ id: "b" }), /id: must be "a"/);
  assert.throws(() => parse({ cam: { mode: "tight" } }), /needs "crop"/);
  assert.throws(() => parse({ cam: { mode: "box", crop: [0, 0, 100, 100] } }), /not used by "box"/);
  assert.throws(() => parse({ cam: { mode: "none", crop: [0, 0, 100, 100] } }), /not used by "none"/);
  assert.throws(() => parse({ gameX: 1200 }), /gameX: must be a number from 0 to 1088/);
});

test("the game crop and the limits follow the size of the stream", () => {
  assert.equal(parse().gameX, 544);
  assert.equal(parse({ cam: { mode: "big" } }).gameX, 516);
  assert.equal(parse({}, { w: 1280, h: 720 }).gameX, 364);
  assert.equal(parse({}, { w: 3440, h: 1440 }).gameX, 1166);
  assert.throws(() => parse({ gameX: 800 }, { w: 1280, h: 720 }), /gameX: must be a number from 0 to 726/);
  assert.throws(
    () => parse({ cam: { mode: "tight", crop: [1200, 0, 100, 100] } }, { w: 1280, h: 720 }),
    /cam\.crop w: must be a number from 32 to 80/,
  );
});

test("a stream without a camera gets the game alone", () => {
  const bare = { hasCamera: false };
  const edit = parse({}, bare);
  assert.equal(edit.cam.mode, "none");
  assert.equal(edit.gameX, 656);
  assert.equal(parse({ cam: {} }, bare).cam.mode, "none");
  assert.throws(() => parse({ cam: { mode: "box" } }, bare), /no face camera; use "none"/);
  assert.throws(
    () => parse({ segments: [{ in: 0, out: 7, face: [0, 0, 100, 100] }] }, bare),
    /segments\[0\]\.face: is not used by "none"/,
  );
  const picture = { w: 1920, h: 1080, camera: null, constant60: true };
  const graph = videoGraph(edit, buildTimeline(edit.segments).pieces, "text.ass", picture);
  assert.match(graph, /crop=608:1080:656:0,scale=1080:1920/);
  assert.doesNotMatch(graph, /vstack|gblur|split/);
  const plan = planText(parse({ hook: { text: "no camera here", dur: 2 }, strips: [{ text: "Cow: moo", from: 11, to: 13 }] }, bare), timeline, []);
  const centre = (name: string) => {
    const box = plan.placed.find((p) => p.name.startsWith(name))!;
    return (box.y0 + box.y1) / 2;
  };
  assert.deepEqual([centre("the hook"), centre("strip")], [330, 630]);
});

test("the camera panel keeps a narrow camera whole", () => {
  const panel = (mode: object, box = camera) => camCrop(parse({ cam: mode }).cam, box);
  assert.deepEqual(panel({}), { x: 1484, y: 806, w: 400, h: 224, outW: 720, outH: 402 });
  assert.deepEqual(panel({}, [100, 100, 400, 300]), { x: 100, y: 100, w: 400, h: 300, outW: 536, outH: 402 });
  assert.deepEqual(panel({ mode: "big" }), { x: 1486, y: 806, w: 396, h: 224, outW: 1080, outH: 608 });
  const tight = panel({ mode: "tight", crop: [1550, 820, 300, 200] });
  assert.deepEqual([tight.outW, tight.outH], [720, 402]);
  assert.ok(Math.abs(tight.w / tight.h - 720 / 402) < 0.02 && tight.w <= 300 && tight.h <= 200);

  // A closer crop of one piece is trimmed to the panel that the clip really has.
  const edit = parse({ segments: [{ in: 0, out: 7, face: [0, 0, 300, 300] }] });
  const picture = { w: 1920, h: 1080, camera: [100, 100, 400, 300] as typeof camera, constant60: true };
  const graph = videoGraph(edit, buildTimeline(edit.segments).pieces, "text.ass", picture);
  assert.match(graph, /crop=300:224:0:38,.*scale=536:402/);
  assert.match(graph, /pad=548:414:6:6:white/);
  assert.match(graph, /overlay=\(W-w\)\/2:90\[top0\]/);
});

test("a steady 60 fps source is read as it is, any other with a second of lead-in", () => {
  const [play, , freeze] = timeline.pieces;
  assert.deepEqual(pieceSource(play!, true), {
    start: 10 - 0.003,
    length: 4.2,
    filter: "fps=60,tpad=stop_mode=clone:stop_duration=1,trim=end_frame=240,setpts=N/60/TB",
  });
  assert.equal(pieceSource(freeze!, true).filter, "fps=60,trim=end_frame=1");
  const other = pieceSource(play!, false);
  assert.deepEqual([other.start, other.length], [9, 5.2]);
  assert.match(other.filter, /fps=60:start_time=0:round=up,tpad=.*trim=start_frame=60:end_frame=300,/);
  assert.match(pieceSource(freeze!, false).filter, /trim=start_frame=60:end_frame=61$/);
  // At the very start of the video there is less to read before the piece.
  const early = pieceSource(buildTimeline([{ in: 0.5, out: 1 }]).pieces[0]!, false);
  assert.equal(early.start, 0);
  assert.match(early.filter, /trim=start_frame=30:end_frame=60,/);
});

test("a game picture that shows the camera is noticed", () => {
  const found = (more: object) => {
    const edit = parse(more);
    return cameraInGame(edit, buildTimeline(edit.segments).pieces, { h: 1080, camera });
  };
  assert.equal(found({}), false);
  assert.equal(found({ gameX: 656 }), false, "4 px are let through");
  assert.equal(found({ gameX: 658 }), true);
  assert.equal(found({ segments: [{ in: 0, out: 7, gameX: 900 }] }), true);
  assert.equal(cameraInGame(parse({ gameX: 1000 }), timeline.pieces, { h: 1080, camera: null }), false);
});

test("width is that of the font", () => {
  for (const text of ["THE LADDER WINS AGAIN", "Guard: who left that there?", "d*** 100%"]) {
    assert.equal(textWidth(text, 120).toFixed(2), assWidth(text, 120).toFixed(2));
  }
  assert.ok(textWidth("…", 100) < textWidth("@", 100));
});

test("a box shrinks, then wraps, and never leaves x 100 to 980", () => {
  const short = fitBox("LADDER", HOOK);
  assert.deepEqual([short.lines, short.size], [["LADDER"], HOOK.size]);
  assert.equal(short.width, Math.ceil(textWidth("LADDER", HOOK.size)) + 2 * HOOK.pad);
  const shrunk = fitBox("THE LADDER WINS YET AGAIN AND AGAIN", HOOK);
  assert.equal(shrunk.lines.length, 1);
  assert.ok(shrunk.size < HOOK.size && shrunk.size >= HOOK.min);
  const long = "Guard: I stood at this door all day and nobody told me there was a second one";
  const wrapped = fitBox(long, STRIP);
  assert.equal(wrapped.lines.length, 2);
  assert.equal(wrapped.lines.join(" "), long);
  assert.ok(wrapped.height > fitBox("Guard: hi", STRIP).height);
  for (const fit of [short, shrunk, wrapped]) assert.ok(fit.width <= RIGHT - LEFT);
  assert.throws(() => fitBox("x ".repeat(80).trim(), STRIP), /too long/);
});

test("texts never overlap: a strip moves, a fixed height is an error", () => {
  const strip = (more: object) => ({ text: "Guard: halt right there", from: 10, to: 12, ...more });
  const said = [word("words", 10.5, 11.5)];
  assert.throws(() => planText(spoken({ strips: [strip({ y: 740 })] }), timeline, said), /caption "words" and strip .* overlap/);
  const two = planText(spoken({ strips: [strip({}), strip({ text: "second" })] }), timeline, said);
  const [first, second] = two.placed.filter((p) => p.name.startsWith("strip"));
  assert.ok(second!.y0 >= first!.y1);
  assert.match(two.warnings.join(), /moved down/);
  assert.throws(() => planText(parse({ strips: [strip({ from: 15, to: 16 })] }), timeline, []), /wholly in a removed part/);
});

test("the places the game writes in are warned about and kept free by moved strips", () => {
  const strips = [{ text: "Guard: halt", from: 10, to: 12, y: 1200 }];
  assert.deepEqual(planText(parse({ strips }), timeline, []).warnings, []);
  assert.deepEqual(planText(parse({ strips }), timeline, [], [[1080, 1240], [1120, 1200]]).warnings, [
    'strip "Guard: halt" covers where the game shows its own messages',
  ]);

  // Two strips at once: the second is moved down, but not into a range that starts below 900.
  const pair = parse({
    strips: [
      { text: "Guard: halt right there", from: 10, to: 12 },
      { text: "Cow: no", from: 10, to: 12 },
    ],
  });
  assert.doesNotThrow(() => planText(pair, timeline, []));
  assert.doesNotThrow(() => planText(pair, timeline, [], [[100, 300]]));
  assert.throws(() => planText(pair, timeline, [], [[960, 1100]]), /has no free place/);
});

test("a box that goes by too fast to read is warned about", () => {
  const edit = parse({
    hook: { text: "one two three four five", dur: 1.2 },
    strips: [
      // 6 words need 1.8 s: 1.79 is within the slack, 1.7 is not.
      { text: "Cow: one two three four five", from: 10, to: 11.79 },
      { text: "Cow: six two three four five", from: 20, to: 21.7 },
    ],
  });
  assert.deepEqual(planText(edit, timeline, []).warnings, [
    "the hook shows for 1.20 s; 5 words need about 1.55 s",
    'strip "Cow: six two three four five" shows for 1.70 s; 6 words need about 1.80 s',
  ]);
});

test("every text box gets a short ding when it appears, also after a cut", () => {
  const edit = parse({
    segments: [{ in: 10, out: 14 }, { in: 20, out: 24 }],
    hook: { text: "HOOK", dur: 1 },
    strips: [{ text: "Cow: one", from: 11, to: 12 }, { text: "Cow: two", from: 21, to: 23 }],
  });
  const { effects } = planSound(edit, buildTimeline(edit.segments));
  assert.deepEqual(effects.map((e) => [e.kind, Number(e.at.toFixed(2))]), [["message", 0.05], ["message", 1], ["message", 5]]);
});
