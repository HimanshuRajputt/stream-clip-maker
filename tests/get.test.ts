import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test, type TestContext } from "node:test";
import { findTool } from "../skills/make-clips/scripts/lib/tools.ts";
import { readStream, saveStream } from "../skills/make-clips/scripts/lib/workspace.ts";
import { clip, fakeProgram, tempDir } from "./helpers/fake-whisper.ts";

const ffmpeg = findTool("ffmpeg");
const media = { skip: !process.env.CI && !(ffmpeg && findTool("ffprobe")) && "ffmpeg is not installed" };
const link = { skip: media.skip || process.platform === "win32" };
/** A made-up video id. */
const ID = "abcDEF_12-3";
const URL_OF_ID = `https://www.youtube.com/watch?v=${ID}`;

let videos = "";
before(() => {
  videos = mkdtempSync(join(tmpdir(), "clipmaker videos-"));
  if (media.skip) return;
  const make = (name: string, size: string, tracks: number, seconds = 4) =>
    execFileSync(ffmpeg!, [
      ...["-v", "error", "-nostdin", "-y", "-f", "lavfi", "-i", `color=c=gray:s=${size}:r=30:d=${seconds}`],
      ...Array.from({ length: tracks }, () => ["-f", "lavfi", "-i", `sine=frequency=300:duration=${seconds}`]).flat(),
      ...["-map", "0:v", ...Array.from({ length: tracks }, (_, i) => ["-map", `${i + 1}:a`]).flat()],
      ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", name],
    ], { cwd: videos });
  make("two tracks.mkv", "1280x720", 2);
  make("other.mp4", "1280x720", 1);
  make("silent.mp4", "854x480", 0);
  make("upright.mp4", "720x1280", 1);
  make("long.mkv", "1280x720", 1, 30);
  make("broadcast.ts", "1280x720", 1);
  make("old.flv", "1280x720", 1);
});
after(() => rmSync(videos, { recursive: true, force: true }));

const video = (name: string) => join(videos, name);
const get = (dir: string, args: string[], env: Record<string, string> = {}) => clip(dir, ["get", ...args], env);

test("a file is described, listed and left where it is", media, (t) => {
  const dir = tempDir(t);
  const source = video("two tracks.mkv");
  const { status, out, all } = get(dir, [source, "--name", "friday"]);
  assert.equal(status, 0, all);
  assert.match(out, /Added "friday": 1280x720, 30 fps, 0:00:04 long\./);
  assert.match(out, /In clips you hear track 1\. The words are taken from track 2\./);
  assert.match(out, /Next: ruler friday/);
  const stream = readStream(dir, "friday")!;
  assert.equal(stream.source, source);
  assert.deepEqual(stream.audio, { clip: 1, voice: 2 });
  assert.equal(stream.camera, undefined);
  assert.equal(existsSync(join(dir, "streams", "friday", "source.mkv")), false);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "clipmaker.json"), "utf8")), {
    coverCamera: true,
    keepClear: [],
    language: "auto",
    model: "multilingual",
  });
});

test("track choices and the camera box stay when the same video is added again", media, (t) => {
  const dir = tempDir(t);
  const source = video("two tracks.mkv");
  get(dir, [source, "--name", "a", "--clip-track", "2", "--voice-track", "1"]);
  saveStream(dir, { ...readStream(dir, "a")!, camera: [10, 20, 300, 170] });
  assert.equal(get(dir, [source, "--name", "a"]).status, 0);
  assert.deepEqual(readStream(dir, "a")!.audio, { clip: 2, voice: 1 });
  assert.deepEqual(readStream(dir, "a")!.camera, [10, 20, 300, 170]);

  const bad = get(dir, [source, "--name", "a", "--voice-track", "3"]);
  assert.equal(bad.status, 1);
  assert.match(bad.err, /--voice-track 3: this video has 2 sound tracks\./);

  const other = get(dir, [video("other.mp4"), "--name", "a"]);
  assert.equal(other.status, 1);
  assert.match(other.err, /already used for another video.*Use another --name\./s);
  // The folder may hold finished clips and a download.
  assert.doesNotMatch(other.err, /delete/i);
});

test("a box from another stream of the same size is offered, never saved", media, (t) => {
  const dir = tempDir(t);
  get(dir, [video("two tracks.mkv"), "--name", "old"]);
  saveStream(dir, { ...readStream(dir, "old")!, camera: [10, 20, 300, 170] });
  const next = get(dir, [video("other.mp4"), "--name", "new"]);
  assert.ok(next.out.includes('Your other stream "old" has the box 10,20,300,170.'), next.out);
  assert.ok(next.out.includes("run: ruler new --set 10,20,300,170"), next.out);
  assert.match(next.out, /Next: ruler new/);
  assert.equal(readStream(dir, "new")!.camera, undefined);
  // Nothing shows a picture until the box was checked.
  assert.match(clip(dir, ["sheets", "new", "--from", "0", "--to", "2"]).err, /not set yet/);
  assert.match(clip(dir, ["peek", "new", "0", "2"]).err, /not set yet/);

  const small = get(dir, [video("silent.mp4"), "--name", "quiet"]);
  assert.doesNotMatch(small.out, /has the box/);
  assert.match(small.out, /no sound/);
});

test("the made-up box of the demo is never offered", media, (t) => {
  const dir = tempDir(t);
  get(dir, [video("two tracks.mkv"), "--name", "demo"]);
  saveStream(dir, { ...readStream(dir, "demo")!, camera: [10, 20, 300, 170], title: "made-up test video" });
  const next = get(dir, [video("other.mp4"), "--name", "new"]);
  assert.doesNotMatch(next.out, /has the box|10,20,300,170/);
  assert.equal(readStream(dir, "new")!.camera, undefined);
});

test("a changed video loses its camera box until it is checked again", media, (t) => {
  const dir = tempDir(t);
  const source = join(dir, "rec.mkv");
  copyFileSync(video("two tracks.mkv"), source);
  get(dir, [source, "--name", "a"]);
  saveStream(dir, { ...readStream(dir, "a")!, camera: [10, 20, 300, 170] });
  writeFileSync(source, Buffer.concat([readFileSync(source), Buffer.alloc(1000)]));
  assert.match(clip(dir, ["peek", "a", "0", "2"]).err, /The video has changed since it was added/);

  const again = get(dir, [source, "--name", "a"]);
  assert.equal(again.status, 0, again.all);
  assert.match(again.out, /The video has changed/);
  assert.ok(again.out.includes("Before, this stream had the box 10,20,300,170."), again.out);
  assert.equal(readStream(dir, "a")!.camera, undefined);
});

test("a recording that cannot be cut exactly is refused", media, (t) => {
  const dir = tempDir(t);
  for (const name of ["broadcast.ts", "old.flv"]) {
    const { status, err } = get(dir, [video(name), "--name", "a"]);
    assert.equal(status, 1, name);
    assert.match(err, /This kind of file cannot be cut exactly\. In OBS choose File, Remux Recordings/);
  }
  assert.equal(existsSync(join(dir, "streams")), false);
});

test("make skips the hidden files of other systems", media, (t) => {
  const dir = tempDir(t);
  get(dir, [video("other.mp4"), "--name", "a"]);
  saveStream(dir, { ...readStream(dir, "a")!, camera: null });
  mkdirSync(join(dir, "streams", "a", "edits"), { recursive: true });
  writeFileSync(join(dir, "streams", "a", "edits", "._one.json"), "junk");
  const { status, err } = clip(dir, ["make", "a"]);
  assert.equal(status, 1);
  assert.match(err, /^No edit files in /);
});

test("what cannot be used is refused in plain words", media, (t) => {
  const dir = tempDir(t);
  const cases: [string[], RegExp][] = [
    [[video("upright.mp4"), "--name", "a"], /upright.*landscape/],
    [["missing.mp4", "--name", "a"], /I cannot find the file/],
    [["https://example.com/video", "--name", "a"], /Only a link to one YouTube video/],
    [[video("other.mp4")], /--name friday/],
    [[video("other.mp4"), "--name", "Big Name"], /cannot be a stream name/],
    [["--name", "a"], /Give one video file or one link/],
    [[video("other.mp4"), "--name", "a", "--fast"], /Usage: get/],
  ];
  for (const [args, message] of cases) {
    const { status, err } = get(dir, args);
    assert.equal(status, 1, args.join(" "));
    assert.match(err, message);
  }
  assert.equal(existsSync(join(dir, "streams")), false);
});

/** A yt-dlp that answers for one 30 s video and "downloads" by copying `file`. */
function fakeYtDlp(t: TestContext, file: string, filesize = 4_000_000) {
  const bin = tempDir(t);
  const log = join(bin, "cwd.log");
  const info = {
    title: "Evening stream",
    channel: "Test channel",
    channel_id: "UC0",
    duration: 30,
    format_id: "1",
    requested_formats: [{ vcodec: "avc1", width: 1280, height: 720, filesize }],
  };
  const program = fakeProgram(
    bin,
    "yt-dlp",
    `if (args.includes("--dump-single-json")) console.log(${JSON.stringify(JSON.stringify(info))});
     else { fs.writeFileSync(${JSON.stringify(log)}, process.cwd()); fs.copyFileSync(${JSON.stringify(video(file))}, "video.mkv"); }`,
  );
  return { env: { CLIPMAKER_YT_DLP: program }, cwd: () => readFileSync(log, "utf8") };
}

test("a link is only shown without --download", link, (t) => {
  const dir = tempDir(t);
  const { env } = fakeYtDlp(t, "long.mkv");
  const { status, out, all } = get(dir, [`youtu.be/${ID}?si=x`, "--name", "yt"], env);
  assert.equal(status, 0, all);
  assert.match(out, /Title: {3}Evening stream\nChannel: Test channel\nLength: {2}0:00:30\nSize: {4}4 MB/);
  assert.match(out, /Needs: {3}5\.0 GB free/);
  assert.ok(out.includes(`Nothing was downloaded. To download it, run: get '${URL_OF_ID}' --name yt --download`));
  assert.equal(existsSync(join(dir, "streams")), false);
  assert.equal(existsSync(join(dir, "clipmaker.json")), false);
});

test("--download fetches into parts, checks and renames; a second run has nothing to do", link, (t) => {
  const dir = tempDir(t);
  const fake = fakeYtDlp(t, "long.mkv");
  const first = get(dir, [URL_OF_ID, "--name", "yt", "--download"], fake.env);
  assert.equal(first.status, 0, first.all);
  assert.ok(fake.cwd().endsWith(join("streams", "yt", "parts")), fake.cwd());
  const folder = join(dir, "streams", "yt");
  assert.equal(existsSync(join(folder, "parts")), false);
  assert.equal(realpathSync(readStream(dir, "yt")!.source), realpathSync(join(folder, "source.mkv")));

  const again = get(dir, [URL_OF_ID, "--name", "yt", "--download"], { CLIPMAKER_YT_DLP: "/nothing/here" });
  assert.equal(again.status, 0, again.all);
  assert.match(again.out, /downloaded already/);

  const other = get(dir, ["youtu.be/zzzzzzzzzzz", "--name", "yt"], fake.env);
  assert.match(other.err, /already used for another link/);
  assert.match(get(dir, [video("other.mp4"), "--name", "yt"]).err, /already used for another video/);
});

test("a download that stopped before the rename is finished", link, (t) => {
  const dir = tempDir(t);
  const fake = fakeYtDlp(t, "long.mkv");
  const parts = join(dir, "streams", "yt", "parts");
  mkdirSync(parts, { recursive: true });
  copyFileSync(video("long.mkv"), join(parts, "video.mkv"));
  const run = get(dir, [URL_OF_ID, "--name", "yt", "--download"], fake.env);
  assert.equal(run.status, 0, run.all);
  assert.equal(existsSync(join(dir, "streams", "yt", "source.mkv")), true);
});

test("a short download is removed, and no stream is made", link, (t) => {
  const dir = tempDir(t);
  // 4 s where YouTube says 30 s.
  const { env } = fakeYtDlp(t, "other.mp4");
  const { status, err } = get(dir, [URL_OF_ID, "--name", "yt", "--download"], env);
  assert.equal(status, 1);
  assert.match(err, /not complete.*Run again: get/);
  assert.equal(existsSync(join(dir, "streams", "yt", "parts")), false);
  assert.equal(readStream(dir, "yt"), null);
});

test("too little room stops before anything is downloaded", link, (t) => {
  const dir = tempDir(t);
  const { env } = fakeYtDlp(t, "long.mkv", 1e15);
  const { status, err } = get(dir, [URL_OF_ID, "--name", "yt", "--download"], env);
  assert.equal(status, 1);
  assert.match(err, /Not enough room/);
  assert.equal(existsSync(join(dir, "streams")), false);
});
