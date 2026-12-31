import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { findTool, installLine, needTool, toolProblem, type ToolName } from "../skills/make-clips/scripts/lib/tools.ts";

// The fake programs are shell scripts, which Windows cannot start.
const skip = process.platform === "win32" ? "needs shell scripts" : false;
const TEXT = `echo " .. ass               V->V       Render subtitles"\necho " T. drawtext          V->V       Draw text"`;

function folder(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "tools "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function program(dir: string, name: string, body = ""): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
}

// "linux" keeps the fixed Mac folders out of the search.
const find = (name: ToolName, env: NodeJS.ProcessEnv) => findTool(name, { env, platform: "linux" });

test("found on PATH, skipping empty and relative entries", { skip }, (t) => {
  const dir = folder(t);
  const tool = program(join(dir, "bin"), "yt-dlp");
  assert.equal(find("yt-dlp", { PATH: ["", ".", "bin", join(dir, "bin")].join(delimiter) }), tool);
  assert.equal(find("yt-dlp", { PATH: ["", ".", "bin"].join(delimiter) }), null);
  assert.equal(toolProblem("yt-dlp"), null);
});

test("an ffmpeg counts only if it can draw text", { skip }, (t) => {
  const dir = folder(t);
  const poor = program(join(dir, "a"), "ffmpeg", `echo " .. assq V->V"`);
  program(join(dir, "a"), "ffprobe");
  assert.equal(find("ffmpeg", { PATH: join(dir, "a") }), null);
  assert.equal(toolProblem("ffmpeg"), `found ${poor}, but it cannot draw text`);

  const good = program(join(dir, "b"), "ffmpeg", TEXT);
  const probe = program(join(dir, "b"), "ffprobe");
  const env = { PATH: [join(dir, "a"), join(dir, "b")].join(delimiter) };
  assert.equal(find("ffmpeg", env), good);
  assert.equal(toolProblem("ffmpeg"), null);
  // ffprobe is taken from the folder of that ffmpeg, not the first one on PATH.
  assert.equal(find("ffprobe", env), probe);
});

test("an environment variable is the only candidate", { skip }, (t) => {
  const dir = folder(t);
  program(join(dir, "path"), "whisper-vad-speech-segments");
  const own = program(join(dir, "own"), "vad");
  const PATH = join(dir, "path");
  const name = "whisper-vad-speech-segments";
  assert.equal(find(name, { PATH, CLIPMAKER_WHISPER_VAD: own }), own);
  assert.equal(find(name, { PATH, CLIPMAKER_WHISPER_VAD: join(dir, "nothing") }), null);
  assert.match(toolProblem(name)!, /CLIPMAKER_WHISPER_VAD points to no program/);
  assert.equal(find(name, { PATH, CLIPMAKER_WHISPER_VAD: "own/vad" }), null);
  assert.match(toolProblem(name)!, /full path/);
  const poor = program(join(dir, "own"), "ffmpeg");
  assert.equal(find("ffmpeg", { PATH, CLIPMAKER_FFMPEG: poor }), null);
  assert.match(toolProblem("ffmpeg")!, /cannot draw text/);
});

test("Windows takes .exe files only", { skip }, (t) => {
  const dir = folder(t);
  const env = { PATH: join(dir, "bin"), LOCALAPPDATA: join(dir, "local") };
  program(join(dir, "bin"), "deno.cmd");
  program(join(dir, "bin"), "deno");
  assert.equal(findTool("deno", { env, platform: "win32" }), null);
  const linked = program(join(dir, "local", "Microsoft", "WinGet", "Links"), "deno.exe");
  assert.equal(findTool("deno", { env, platform: "win32" }), linked);
  const cmd = join(dir, "bin", "deno.cmd");
  assert.equal(findTool("deno", { env: { CLIPMAKER_DENO: cmd }, platform: "win32" }), null);
  assert.match(toolProblem("deno")!, /\.exe/);
});

test("a missing tool comes with the line that installs it", () => {
  const env = { PATH: "" };
  assert.throws(() => needTool("yt-dlp", { env, platform: "linux" }), /yt-dlp is missing[^]*github\.com\/yt-dlp/);
  assert.match(installLine("ffmpeg", "darwin"), /^brew install ffmpeg-full$/);
  assert.match(installLine("ffmpeg", "win32"), /winget install Gyan\.FFmpeg.*reopen/);
  assert.match(installLine("ffmpeg", "linux"), /apt install ffmpeg/);
  assert.equal(installLine("ffmpeg", "freebsd"), installLine("ffmpeg", "linux"));
});
