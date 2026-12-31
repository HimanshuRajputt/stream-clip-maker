import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, parse, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { SKILL_DIR } from "../skills/make-clips/scripts/lib/files.ts";
import type { ProbeResult } from "../skills/make-clips/scripts/lib/probe.ts";
import {
  cameraOf,
  checkCamera,
  checkEditId,
  checkName,
  checkRoot,
  describeSource,
  listStreams,
  loadStream,
  openWorkspace,
  parseStream,
  readStream,
  saveStream,
  streamPaths,
  type Stream,
} from "../skills/make-clips/scripts/lib/workspace.ts";

function folder(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "work folder "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const probe: ProbeResult = {
  durationS: 12.5,
  format: "matroska,webm",
  video: {
    codec: "h264",
    width: 1920,
    height: 1080,
    fps: 60,
    avgFps: 60,
    rFps: 60,
    rotation: 0,
    colorTransfer: null,
  },
  audio: [
    { index: 1, codec: "aac", channels: 2, title: "Game" },
    { index: 2, codec: "aac", channels: 1, title: null },
  ],
};

test("stream names", () => {
  for (const good of ["a", "7", "race-night-2", "a".repeat(40), "console", "com10"]) {
    assert.equal(checkName(good), good);
  }
  const bad = ["", "-a", "Race", "a_b", "a b", "a.b", "../a", "a/b", "a".repeat(41), "con", "nul", "com1", "lpt9"];
  for (const name of bad) assert.throws(() => checkName(name), /stream name/, JSON.stringify(name));
});

test("edit ids", () => {
  for (const good of ["a", "A1", "_x", "big-jump_2", "a".repeat(40)]) assert.equal(checkEditId(good), good);
  const bad = ["", "-a", "a b", "a.json", "../a", "a".repeat(41), "CON", "Prn", "aux", "NUL", "Com9", "LPT1"];
  for (const id of bad) assert.throws(() => checkEditId(id), /edit id/, JSON.stringify(id));
});

test("folders that cannot be the work folder", (t) => {
  const dir = folder(t);
  const home = join(dir, "home");
  const plugin = join(dir, "plugin");
  for (const made of [home, join(plugin, "skills"), join(dir, "plugin-clips"), join(home, "clips")]) {
    mkdirSync(made, { recursive: true });
  }
  const options = { home, plugin };
  assert.equal(checkRoot(join(home, "clips"), options), join(home, "clips"));
  assert.equal(checkRoot(join(dir, "plugin-clips"), options), join(dir, "plugin-clips"));
  for (const [bad, why] of [
    [home, /your home folder/],
    [parse(dir).root, /a whole drive/],
    [plugin, /inside the plugin/],
    [join(plugin, "skills"), /inside the plugin/],
  ] as const) {
    assert.throws(() => checkRoot(bad, options), why, bad);
    assert.throws(() => checkRoot(bad, options), /Open Claude in a new empty folder for your clips\./);
  }
  assert.throws(() => checkRoot(join(dir, "missing"), options), /There is no folder/);
  assert.throws(() => checkRoot(SKILL_DIR), /inside the plugin/);
});

test("--folder is taken out of the arguments", (t) => {
  const dir = folder(t);
  assert.deepEqual(openWorkspace(["a", "--folder", dir, "--all"]), { root: dir, args: ["a", "--all"] });
  assert.deepEqual(openWorkspace([`--folder=${dir}`]), { root: dir, args: [] });
  assert.throws(() => openWorkspace(["--folder"]), /needs a folder/);
});

test("a new stream from a probe", () => {
  const { stream, warnings } = describeSource("race", "video.mkv", probe);
  assert.deepEqual(warnings, []);
  assert.deepEqual(stream, {
    name: "race",
    source: resolve("video.mkv"),
    w: 1920,
    h: 1080,
    fps: 60,
    constant60: true,
    durationS: 12.5,
    audioTracks: [
      { channels: 2, title: "Game" },
      { channels: 1, title: null },
    ],
    audio: { clip: 1, voice: 2 },
  });
  assert.equal("camera" in stream, false);
  assert.deepEqual(describeSource("a", "v.mp4", { ...probe, audio: [] }).stream.audio, { clip: 1, voice: 1 });
  const uneven = { ...probe, video: { ...probe.video!, avgFps: 59.94 } };
  assert.equal(describeSource("a", "v.mp4", uneven).stream.constant60, false);
});

test("stream.json is saved, read and listed", (t) => {
  const root = folder(t);
  const source = join(root, "my video.mkv");
  const { stream } = describeSource("race", source, probe);
  assert.deepEqual(listStreams(root), []);
  assert.equal(readStream(root, "race"), null);
  assert.throws(() => loadStream(root, "race"), /There is no stream "race"/);

  saveStream(root, stream);
  assert.deepEqual(listStreams(root), ["race"]);
  assert.deepEqual(readStream(root, "race"), stream);
  assert.equal("camera" in readStream(root, "race")!, false);
  assert.throws(() => loadStream(root, "race"), /I cannot find .*my video\.mkv\. Is the disk connected\?/);

  writeFileSync(source, "");
  saveStream(root, { ...stream, camera: null, title: "A night race" });
  assert.equal(loadStream(root, "race").camera, null);
  assert.equal(loadStream(root, "race").title, "A night race");

  // A source given relative to the stream folder is read as a full path.
  saveStream(root, { ...stream, source: "source.mkv" });
  assert.equal(readStream(root, "race")!.source, streamPaths(root, "race").download);
});

test("a video that changed since it was added is not used", (t) => {
  const root = folder(t);
  const source = join(root, "video.mkv");
  writeFileSync(source, "first");
  const { stream } = describeSource("race", source, probe);
  assert.equal(stream.bytes, 5);
  saveStream(root, stream);
  assert.equal(loadStream(root, "race").bytes, 5);

  writeFileSync(source, "a new recording");
  assert.throws(() => loadStream(root, "race"), /^Error: The video has changed since it was added\. Run get again and check the camera box\.$/);
  // A stream.json from before the size was kept says nothing about it.
  const { bytes, ...unsized } = stream;
  saveStream(root, unsized);
  assert.equal(loadStream(root, "race").name, "race");
});

test("camera: not set, none, or a box", () => {
  const { stream } = describeSource("race", "v.mkv", probe);
  assert.throws(() => cameraOf(stream), /not set yet[^]*ruler race --set/);
  assert.equal(cameraOf({ ...stream, camera: null }), null);
  assert.deepEqual(cameraOf({ ...stream, camera: [0, 0, 32, 32] }), [0, 0, 32, 32]);

  assert.deepEqual(checkCamera([1484, 806, 400, 224], 1920, 1080), [1484, 806, 400, 224]);
  const bad = [[0, 0, 31, 40], [0, 0, 40, 31], [-1, 0, 40, 40], [1900, 0, 40, 40], [0, 1060, 40, 40], [0.5, 0, 40, 40]];
  for (const box of [...bad, [0, 0, 40], "0,0,40,40", null]) {
    assert.throws(() => checkCamera(box, 1920, 1080), /camera box/, JSON.stringify(box));
  }
});

test("a broken stream.json names every problem", () => {
  const good = describeSource("race", "v.mkv", probe).stream;
  assert.deepEqual(parseStream(good), good);
  const broken: Partial<Record<keyof Stream, unknown>> = {
    ...good,
    w: 0,
    source: "",
    audio: { clip: 3, voice: 0 },
    camera: [0, 0, 1, 1],
  };
  assert.throws(() => parseStream(broken), /source must[^]*w must[^]*audio\.clip[^]*audio\.voice[^]*camera box/);
  for (const [key, value] of Object.entries(broken)) {
    if (value !== good[key as keyof Stream]) assert.throws(() => parseStream({ ...good, [key]: value }), /stream\.json/);
  }
});
