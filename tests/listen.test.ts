import assert from "node:assert/strict";
import { loudnessOf } from "../skills/make-clips/scripts/commands/listen.ts";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test, type TestContext } from "node:test";
import { MODELS } from "../skills/make-clips/scripts/lib/models.ts";
import { findTool } from "../skills/make-clips/scripts/lib/tools.ts";
import { clip, fakeTools, tempDir } from "./helpers/fake-whisper.ts";

const ffmpeg = findTool("ffmpeg");
const media = { skip: !process.env.CI && !(ffmpeg && findTool("ffprobe")) && "ffmpeg is not installed" };

let videos = "";
before(() => {
  videos = mkdtempSync(join(tmpdir(), "clipmaker videos-"));
  if (media.skip) return;
  const make = (name: string, sound: string[]) =>
    execFileSync(ffmpeg!, [
      ...["-v", "error", "-nostdin", "-y", "-f", "lavfi", "-i", "color=c=gray:s=854x480:r=30:d=6"],
      ...sound,
      ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", "6", name],
    ], { cwd: videos });
  make("sound.mp4", ["-f", "lavfi", "-i", "sine=frequency=300:duration=6"]);
  make("silent.mp4", []);
});
after(() => rmSync(videos, { recursive: true, force: true }));

/** A work folder with one stream called "s" and no camera. */
function folder(t: TestContext, file = "sound.mp4"): string {
  const dir = tempDir(t);
  const added = clip(dir, ["get", join(videos, file), "--name", "s"]);
  assert.equal(added.status, 0, added.all);
  assert.equal(clip(dir, ["ruler", "s", "--none"]).status, 0);
  return dir;
}

const read = (dir: string) => JSON.parse(readFileSync(join(dir, "streams", "s", "words.json"), "utf8"));
const NO_TOOLS = { CLIPMAKER_WHISPER_CLI: "/nothing/cli", CLIPMAKER_WHISPER_VAD: "/nothing/vad" };

test("with no whisper it writes the loudness, says what is missing and succeeds", media, (t) => {
  const dir = folder(t);
  const { status, out, all } = clip(dir, ["listen", "s"], { ...NO_TOOLS, CLIPMAKER_MODELS_DIR: dir });
  assert.equal(status, 0, all);
  assert.match(out, /No transcript, because this is missing: whisper-cli .*whisper-vad-speech-segments .*setup --model multilingual --download/);
  assert.match(out, /Next: sheets s/);
  const words = read(dir);
  assert.deepEqual(Object.keys(words).sort(), ["doubtful", "loudness", "speech", "timing", "words"]);
  assert.deepEqual(words.words, []);
  assert.equal(words.loudness.stepS, 0.5);
  assert.equal(words.loudness.db.length, 12);
  assert.ok(words.loudness.db[2] > -40);
  assert.equal(existsSync(join(dir, "streams", "s", "cache", "listen", "voice.wav")), false);
});

test("only the VAD tool missing is enough to skip the words", media, (t) => {
  const dir = folder(t);
  const { status, out } = clip(dir, ["listen", "s"], { CLIPMAKER_WHISPER_VAD: "/nothing/vad" });
  assert.equal(status, 0);
  assert.match(out, /No transcript, because this is missing: .*CLIPMAKER_WHISPER_VAD/);
});

test("a recording without sound gives empty lists", media, (t) => {
  const dir = folder(t, "silent.mp4");
  const { status, out, all } = clip(dir, ["listen", "s"]);
  assert.equal(status, 0, all);
  assert.match(out, /no sound/);
  assert.deepEqual(read(dir).loudness.db, []);
  assert.deepEqual(read(dir).words, []);
});

test("with whisper it writes words, and an earlier transcript is not thrown away", { skip: media.skip || process.platform === "win32" }, (t) => {
  const dir = folder(t);
  const fake = fakeTools(t, 6, [["hello", 50]]);
  const models = join(dir, "models");
  mkdirSync(models);
  // Empty files of the right size, which take no room on the disk.
  for (const model of [MODELS.multilingual, MODELS.vad]) {
    writeFileSync(join(models, model.file), "");
    truncateSync(join(models, model.file), model.bytes);
  }
  writeFileSync(join(dir, "clipmaker.json"), '{"language":"hi"}');
  const env = {
    CLIPMAKER_WHISPER_CLI: fake.tools.whisperCli,
    CLIPMAKER_WHISPER_VAD: fake.tools.whisperVad,
    CLIPMAKER_MODELS_DIR: models,
  };
  const { status, out, all } = clip(dir, ["listen", "s"], env);
  assert.equal(status, 0, all);
  assert.match(out, /Wrote words\.json with 1 words\./);
  assert.equal(read(dir).words[0].text, "hello");
  assert.equal(read(dir).loudness.db.length, 12);
  const given = fake.args()[0]!;
  assert.equal(given[given.indexOf("-l") + 1], "hi");
  assert.equal(given[given.indexOf("-m") + 1], join(models, MODELS.multilingual.file));

  const again = clip(dir, ["listen", "s"], NO_TOOLS);
  assert.match(again.out, /kept the words\.json of an earlier run/);
  assert.equal(read(dir).words.length, 1);
});

test("a few milliseconds at the end do not count as another half second", () => {
  const count = (seconds: number) => loudnessOf(new Int16Array(Math.round(seconds * 16000))).db.length;
  assert.deepEqual([0, 0.02, 0.5, 6, 6.03, 6.2].map(count), [0, 1, 1, 12, 12, 13]);
});
