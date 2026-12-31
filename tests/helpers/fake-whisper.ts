/** Stand-ins for the two whisper.cpp tools, so no model is loaded. Not for Windows. */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TestContext } from "node:test";
import type { SttTools } from "../../skills/make-clips/scripts/lib/stt.ts";
import { writeWav } from "../../skills/make-clips/scripts/lib/wav.ts";

/** A word and its DTW time in centiseconds. */
export type FakeWord = [text: string, dtw: number];

export function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "clipmaker test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const CLIP = fileURLToPath(new URL("../../skills/make-clips/scripts/clip.mjs", import.meta.url));

/**
 * Runs `clip.mjs` in `cwd` as a user would. CLIPMAKER_ settings of the person running the tests are
 * not passed on. `nodeArgs` go in front of the script.
 */
export function clip(cwd: string, args: string[], env: Record<string, string> = {}, nodeArgs: string[] = []) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("CLIPMAKER_")));
  const result = spawnSync(process.execPath, [...nodeArgs, CLIP, ...args], {
    cwd,
    env: { ...clean, ...env },
    encoding: "utf8",
    timeout: 60_000,
  });
  return { status: result.status, out: result.stdout, err: result.stderr, all: `${result.stdout}${result.stderr}` };
}

/** A program that is a Node script. */
export function fakeProgram(dir: string, name: string, code: string): string {
  const file = join(dir, name);
  writeFileSync(file, `#!${process.execPath}\nconst fs = require("node:fs"); const args = process.argv.slice(2);\n${code}`);
  chmodSync(file, 0o755);
  return file;
}

/**
 * All of the wav is speech, and each piece gets `words`, or `longWords` when it is longer than 15 s.
 */
export function fakeTools(t: TestContext, seconds: number, words: FakeWord[] = [["yes", 50]], longWords = words) {
  const dir = tempDir(t);
  const wav = join(dir, "in.wav");
  writeWav(wav, new Int16Array(seconds * 16000).fill(8000));
  const log = join(dir, "calls.log");
  const argsLog = join(dir, "args.log");
  const json = (list: FakeWord[]) =>
    JSON.stringify({
      transcription: [
        { tokens: list.map(([text, dtw]) => ({ text: ` ${text}`, offsets: { from: 0, to: 500 }, p: 0.9, t_dtw: dtw })) },
      ],
    });
  const tools: SttTools = {
    whisperVad: fakeProgram(dir, "vad", `console.log("Speech segment 0: start = 0, end = ${seconds * 100}");`),
    whisperCli: fakeProgram(
      dir,
      "cli",
      `const inputs = args.filter((_, i) => args[i - 1] === "-f");
       const out = args.filter((_, i) => args[i - 1] === "-of");
       fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(out) + "\\n");
       fs.appendFileSync(${JSON.stringify(argsLog)}, JSON.stringify(args) + "\\n");
       out.forEach((base, i) => {
         const long = fs.statSync(inputs[i]).size > 15 * 32000 + 44;
         fs.writeFileSync(base + ".json", long ? ${JSON.stringify(json(longWords))} : ${JSON.stringify(json(words))});
       });`,
    ),
    model: join(dir, "speech.bin"),
    vadModel: join(dir, "vad.bin"),
    language: "en",
  };
  const lines = (file: string): string[][] =>
    existsSync(file)
      ? readFileSync(file, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as string[])
      : [];
  /** The output names of each whisper call so far. */
  const calls = () => lines(log);
  /** All arguments of each whisper call. */
  const args = () => lines(argsLog);
  return { tools, wav, calls, args, dir };
}
