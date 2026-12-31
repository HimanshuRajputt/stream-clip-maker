import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { encoderArgs, encoderName, pickEncoder } from "../skills/make-clips/scripts/lib/encoder.ts";
import { findTool } from "../skills/make-clips/scripts/lib/tools.ts";

const ffmpeg = findTool("ffmpeg");
const noFfmpeg = !ffmpeg && !process.env.CI ? "no ffmpeg here" : false;

test("the two sets of arguments", () => {
  assert.equal(
    encoderArgs("libx264").join(" "),
    "-c:v libx264 -preset veryfast -crf 18 -maxrate 16M -bufsize 32M -profile:v high -pix_fmt yuv420p -fps_mode passthrough",
  );
  assert.equal(
    encoderArgs("h264_videotoolbox").join(" "),
    "-c:v h264_videotoolbox -b:v 12M -profile:v high -fps_mode passthrough",
  );
  assert.equal(encoderName(encoderArgs("libx264")), "libx264");
});

test("CLIPMAKER_ENCODER forces one without a test", async () => {
  const forced = await pickEncoder("unused", { env: { CLIPMAKER_ENCODER: "h264_videotoolbox" } });
  assert.equal(encoderName(forced), "h264_videotoolbox");
  await assert.rejects(pickEncoder("unused", { env: { CLIPMAKER_ENCODER: "mpeg4" } }), /CLIPMAKER_ENCODER/);
});

test("videotoolbox is tried only on a Mac", { skip: process.platform === "win32" && "needs shell scripts" }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "encoder "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = (name: string, body: string) => {
    const file = join(dir, name);
    writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return file;
  };
  const all = fake("all", "exit 0");
  const x264 = fake("x264", 'case "$*" in *videotoolbox*) echo "no device" >&2; exit 1;; esac');
  const none = fake("none", 'echo "no encoder" >&2; exit 1');
  const env = {};
  assert.equal(encoderName(await pickEncoder(all, { env, platform: "darwin" })), "h264_videotoolbox");
  assert.equal(encoderName(await pickEncoder(all, { env, platform: "linux" })), "libx264");
  assert.equal(encoderName(await pickEncoder(x264, { env, platform: "darwin" })), "libx264");
  await assert.rejects(pickEncoder(none, { env, platform: "linux" }), /cannot make H\.264[^]*no encoder/);
});

test("the chosen encoder works with the real ffmpeg", { skip: noFfmpeg }, async () => {
  assert.ok(ffmpeg, "ffmpeg is missing");
  assert.match(encoderName(await pickEncoder(ffmpeg, { env: {} })), /^(libx264|h264_videotoolbox)$/);
});
