import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isConstant60, parseProbe, probe } from "../skills/make-clips/scripts/lib/probe.ts";
import { capture } from "../skills/make-clips/scripts/lib/proc.ts";
import { findTool } from "../skills/make-clips/scripts/lib/tools.ts";

const ffmpeg = findTool("ffmpeg");
const ffprobe = findTool("ffprobe");
const noFfmpeg = !(ffmpeg && ffprobe) && !process.env.CI ? "no ffmpeg here" : false;

test("rates, rotation, colour and audio tracks", () => {
  const { durationS, format, video, audio } = parseProbe(
    {
      format: { duration: "12.5", format_name: "mpegts" },
      streams: [
        { index: 0, codec_type: "video", codec_name: "mjpeg", disposition: { attached_pic: 1 } },
        {
          index: 1,
          codec_type: "video",
          codec_name: "hevc",
          width: 1080,
          height: 1920,
          avg_frame_rate: "30000/1001",
          r_frame_rate: "60/1",
          color_transfer: "smpte2084",
          side_data_list: [{ side_data_type: "Display Matrix", rotation: -90 }],
        },
        { index: 2, codec_type: "audio", codec_name: "aac", channels: 2, tags: { title: "Game" } },
      ],
    },
    "v.mp4",
  );
  assert.equal(durationS, 12.5);
  assert.equal(format, "mpegts");
  assert.equal(video!.codec, "hevc");
  assert.equal(video!.rotation, 270);
  assert.equal(video!.colorTransfer, "smpte2084");
  assert.equal(video!.fps, 30000 / 1001);
  assert.equal(isConstant60(video!), false);
  assert.deepEqual(audio, [{ index: 2, codec: "aac", channels: 2, title: "Game" }]);
});

test("steady 60 means both rates within 0.05", () => {
  assert.equal(isConstant60({ avgFps: 60, rFps: 60 }), true);
  assert.equal(isConstant60({ avgFps: 59.96, rFps: 60.04 }), true);
  assert.equal(isConstant60({ avgFps: 59.94, rFps: 60 }), false);
  assert.equal(isConstant60({ avgFps: 60, rFps: 120 }), false);
});

test("a file without a duration is refused", () => {
  assert.throws(() => parseProbe({ format: {}, streams: [] }, "v.mp4"), /No duration in v\.mp4/);
});

test("a real file, with a space and no sound", { skip: noFfmpeg }, async (t) => {
  assert.ok(ffmpeg && ffprobe, "ffmpeg is missing");
  const dir = mkdtempSync(join(tmpdir(), "probe me "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "a video.mkv");
  await capture(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=s=640x480:r=60:d=0.5", "-c:v", "mpeg4", file]);
  const got = await probe(ffprobe, file);
  assert.equal(got.video!.width, 640);
  assert.equal(got.video!.height, 480);
  assert.equal(isConstant60(got.video!), true);
  assert.deepEqual(got.audio, []);
});
