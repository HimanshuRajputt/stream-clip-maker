/** `listen <name>`: the loudness of a stream and, with whisper.cpp and the models, its words. */
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig } from "../lib/config.ts";
import { partialPath, sha256File, writeFileAtomic } from "../lib/files.ts";
import { MODELS, modelsDir, modelState } from "../lib/models.ts";
import { run } from "../lib/proc.ts";
import { transcribe, type SttTools, type Transcript } from "../lib/stt.ts";
import { findTool, installLine, needTool, toolProblem, type ToolName } from "../lib/tools.ts";
import { readWav, rmsDb, SAMPLE_RATE } from "../lib/wav.ts";
import { loadWords } from "../lib/words.ts";
import { loadStream, openWorkspace, streamPaths, type Stream } from "../lib/workspace.ts";

const USAGE = "Usage: listen <name>";
const STEP_S = 0.5;

export function loudnessOf(samples: Int16Array): { stepS: number; db: number[] } {
  // Some ffmpeg versions add a few milliseconds at the end. A last piece under 0.1 s says nothing, so it is left out.
  const steps = samples.length ? Math.max(1, Math.ceil(samples.length / SAMPLE_RATE / STEP_S - 0.2)) : 0;
  const db = Array.from({ length: steps }, (_, i) => Math.round(rmsDb(samples, i * STEP_S, (i + 1) * STEP_S) * 10) / 10);
  return { stepS: STEP_S, db };
}

/** 16 kHz mono of one sound track, counted from 1. */
async function toWav(ffmpeg: string, stream: Stream, track: number, out: string): Promise<void> {
  const partial = partialPath(out);
  await run(ffmpeg, [
    ...["-v", "error", "-nostdin", "-y", "-i", stream.source, "-map", `0:a:${track - 1}`],
    // first_pts=0 keeps the wav on the same clock as the file it comes from.
    ...["-af", "aresample=async=1:first_pts=0", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"],
    ...["-f", "wav", partial],
  ]);
  renameSync(partial, out);
}

/** The whisper programs and models, or what is missing for them. */
function findSpeechTools(language: string, name: "multilingual" | "hinglish"): SttTools | string[] {
  const missing: string[] = [];
  const find = (tool: ToolName) => {
    const found = findTool(tool);
    if (!found) missing.push(`${tool} (${toolProblem(tool) ?? installLine(tool)})`);
    return found;
  };
  const whisperCli = find("whisper-cli");
  const whisperVad = find("whisper-vad-speech-segments");
  const dir = modelsDir();
  const speech = MODELS[name];
  if (modelState(speech, dir) !== "ok" || modelState(MODELS.vad, dir) !== "ok") {
    missing.push(`the speech models (run: setup --model ${name} --download)`);
  }
  if (missing.length || !whisperCli || !whisperVad) return missing;
  return {
    whisperCli,
    whisperVad,
    model: join(dir, speech.file),
    vadModel: join(dir, MODELS.vad.file),
    // This model writes Hindi in Latin letters only when it is told the language is English.
    language: name === "hinglish" ? "en" : language,
  };
}

export async function main(argv: string[]): Promise<void> {
  const { root, args } = openWorkspace(argv);
  let positionals: string[];
  try {
    ({ positionals } = parseArgs({ args, options: {}, allowPositionals: true }));
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${USAGE}`);
  }
  const [name, ...more] = positionals;
  if (!name || more.length) throw new Error(USAGE);

  const stream = loadStream(root, name);
  const config = loadConfig(root);
  const paths = streamPaths(root, name);
  const save = (transcript: Transcript, loudness: ReturnType<typeof loudnessOf>) =>
    writeFileAtomic(paths.words, JSON.stringify({ ...transcript, loudness }));
  const nothing: Transcript = { words: [], speech: [], timing: "dtw", doubtful: [] };

  if (!stream.audioTracks.length) {
    save(nothing, { stepS: STEP_S, db: [] });
    console.log("This recording has no sound, so there is nothing to listen to. I wrote empty lists.");
    console.log(`Next: sheets ${name}`);
    return;
  }

  const ffmpeg = needTool("ffmpeg");
  const work = join(paths.cache, "listen");
  mkdirSync(work, { recursive: true });
  const wav = join(work, "voice.wav");
  console.log(`Reading sound track ${stream.audio.voice}...`);
  await toWav(ffmpeg, stream, stream.audio.voice, wav);
  const loudness = loudnessOf(readWav(wav));
  // The wav is made anew each time and is large for a long stream, so it does not stay.
  const dropWav = () => rmSync(wav, { force: true });

  // A transcript from an earlier run is worth more than none, so it is not thrown away.
  let earlier = false;
  try {
    earlier = loadWords(paths.words).length > 0;
  } catch {
    // A damaged file is written again.
  }

  const tools = findSpeechTools(config.language, config.model);
  if (Array.isArray(tools)) {
    console.log(`No transcript, because this is missing: ${tools.join(", ")}.`);
    if (earlier) {
      console.log("I kept the words.json of an earlier run.");
    } else {
      save(nothing, loudness);
      console.log("I wrote the loudness list only. Everything else works without a transcript.");
    }
    dropWav();
    console.log(`Next: sheets ${name}`);
    return;
  }

  if (!earlier) save(nothing, loudness);
  // Finished batches are kept until words.json is written. Another input gets another folder.
  const key = createHash("sha256")
    .update(JSON.stringify([await sha256File(wav), MODELS[config.model].sha256, MODELS.vad.sha256, tools.language]))
    .digest("hex")
    .slice(0, 16);
  for (const old of readdirSync(work)) {
    if (old.startsWith("batches-") && old !== `batches-${key}`) rmSync(join(work, old), { recursive: true, force: true });
  }
  const saveDir = join(work, `batches-${key}`);
  console.log("Listening for words. A long stream takes a while; if it stops, run listen again and it goes on.");
  let transcript: Transcript;
  try {
    transcript = await transcribe(tools, wav, 0, {
      saveDir,
      progress: (fraction) => console.log(`  ${Math.round(fraction * 100)}%`),
      log: (message) => console.log(`  ${message}`),
    });
  } catch (error) {
    throw new Error(
      `The words step failed. ${earlier ? "The words.json of an earlier run is kept" : "The loudness list is saved"}, ` +
        `so you can go on with: sheets ${name}\n` +
        `Or run listen ${name} again. The reason:\n${(error as Error).message}`,
    );
  }
  save(transcript, loudness);
  rmSync(saveDir, { recursive: true, force: true });
  dropWav();
  console.log(`Wrote words.json with ${transcript.words.length} words.`);
  console.log(`Next: sheets ${name}`);
}
