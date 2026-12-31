/** Real renders of other source shapes: 720p at 30 fps, ultrawide, no sound track, and libx264. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { parseEdit } from "../skills/make-clips/scripts/lib/edit.ts";
import { pickEncoder } from "../skills/make-clips/scripts/lib/encoder.ts";
import type { Rect } from "../skills/make-clips/scripts/lib/layout.ts";
import { renderEdit, type Rendered } from "../skills/make-clips/scripts/lib/render.ts";
import { needTool } from "../skills/make-clips/scripts/lib/tools.ts";
import type { Stream } from "../skills/make-clips/scripts/lib/workspace.ts";
import { addStream, colourAt, ffmpeg, ffprobe, noMedia, removeFolder, tempFolder } from "./helpers/media.ts";

const RED = "0xd02020";

describe("other sources", { skip: noMedia }, () => {
  let dir: string;
  let encoder: string[];
  before(async () => {
    dir = tempFolder("layout");
    encoder = await pickEncoder(needTool("ffmpeg"));
  });
  after(() => removeFolder(dir));

  /** A blue picture with a red box where the face camera is, for 7 s. */
  async function source(name: string, size: string, rate: number, camera: Rect, sound = true): Promise<string> {
    const file = join(dir, `${name}.mkv`);
    const [x, y, w, h] = camera;
    await ffmpeg([
      ...["-f", "lavfi", "-i", `color=c=0x2040c0:s=${size}:r=${rate}:d=7,drawbox=x=${x}:y=${y}:w=${w}:h=${h}:c=${RED}:t=fill`],
      ...(sound ? ["-f", "lavfi", "-i", "sine=f=440:r=48000:d=7", "-c:a", "aac"] : []),
      ...["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", file],
    ]);
    return file;
  }

  async function render(stream: Stream, id: string, mode: "box" | "none" | undefined, video = encoder) {
    const edit = parseEdit(
      { id, segments: [{ in: 0, out: 4, zoomTo: 1.1 }, { freeze: 4, dur: 1 }, { in: 5, out: 6 }], cam: { mode }, hook: { text: "one small test" } },
      { id, durationS: stream.durationS, w: stream.w, h: stream.h, hasCamera: Boolean(stream.camera) },
    );
    const output = join(dir, `${id}.mp4`);
    const result: Rendered = await renderEdit({
      edit,
      source: stream.source,
      words: [],
      output,
      stream,
      keepClear: [],
      encoder: video,
    });
    const { streams } = await ffprobe(["-count_frames", "-show_streams", output]);
    assert.equal(Number(streams[0].nb_read_frames), 360);
    assert.equal(result.frames, 360);
    assert.deepEqual(result.warnings, []);
    return output;
  }

  const isRed = ([r, g, b]: number[]) => r! > 150 && g! < 80 && b! < 80;
  const isBlue = ([r, , b]: number[]) => b! > 130 && r! < 90;

  test("720p at 30 fps, with the camera panel and without", async () => {
    const camera: Rect = [1020, 574, 260, 146];
    const file = await source("small", "1280x720", 30, camera);
    const stream = await addStream(dir, "small", file, camera);
    assert.equal(stream.constant60, false);
    const box = await render(stream, "box", "box");
    assert.ok(isRed(await colourAt(box, 540, 297, 200)), "no camera in the panel");
    assert.ok(isBlue(await colourAt(box, 540, 1500, 200)), "no game below");

    const bare = await addStream(dir, "bare", file, null);
    const none = await render(bare, "none", undefined);
    assert.ok(isBlue(await colourAt(none, 540, 297, 200)), "the game does not fill the top");
    assert.ok(isBlue(await colourAt(none, 540, 1800, 200)), "the game does not fill the bottom");
  });

  test("an ultrawide source", async () => {
    const camera: Rect = [2920, 1148, 520, 292];
    const stream = await addStream(dir, "wide", await source("wide", "3440x1440", 30, camera), camera);
    const box = await render(stream, "ultrawide", "box");
    assert.ok(isRed(await colourAt(box, 540, 297, 200)));
    assert.ok(isBlue(await colourAt(box, 1070, 1900, 200)));
  });

  test("a source without sound, with a 4:3 camera", async () => {
    const camera: Rect = [1520, 780, 400, 300];
    const stream = await addStream(dir, "mute", await source("mute", "1920x1080", 60, camera, false), camera);
    assert.deepEqual(stream.audioTracks, []);
    const box = await render(stream, "silent", "box");
    // The panel is narrower, 536 wide, and the whole camera is in it.
    assert.ok(isRed(await colourAt(box, 280, 297, 200)));
    assert.ok(isRed(await colourAt(box, 800, 297, 200)));
    assert.ok(!isRed(await colourAt(box, 250, 297, 200)));
  });

  test("libx264", async () => {
    const camera: Rect = [1020, 574, 260, 146];
    const stream = await addStream(dir, "x264", await source("x264", "1280x720", 60, camera), camera);
    const video = await pickEncoder(needTool("ffmpeg"), { env: { CLIPMAKER_ENCODER: "libx264" } });
    assert.ok(video.includes("libx264"));
    await render(stream, "x264", "box", video);
  });
});
