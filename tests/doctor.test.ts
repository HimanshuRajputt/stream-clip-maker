import assert from "node:assert/strict";
import { test } from "node:test";
import { renderTest } from "../skills/make-clips/scripts/commands/doctor.ts";
import { encoderArgs } from "../skills/make-clips/scripts/lib/encoder.ts";
import { findTool } from "../skills/make-clips/scripts/lib/tools.ts";
import { clip, fakeProgram, tempDir } from "./helpers/fake-whisper.ts";

const media = { skip: !process.env.CI && !(findTool("ffmpeg") && findTool("ffprobe")) && "ffmpeg is not installed" };
const EXTRAS = ["CLIPMAKER_WHISPER_CLI", "CLIPMAKER_WHISPER_VAD", "CLIPMAKER_YT_DLP", "CLIPMAKER_DENO"];

test("with only ffmpeg and Node, clips can be made and every extra is optional", media, (t) => {
  const dir = tempDir(t);
  const env = Object.fromEntries(EXTRAS.map((name) => [name, "/nothing/here"]));
  const { status, out } = clip(dir, ["doctor"], { ...env, CLIPMAKER_MODELS_DIR: dir });
  assert.equal(status, 0, out);
  assert.match(out, /^ok {8}test render of 1 s at 1080x1920, encoder (h264_videotoolbox|libx264)$/m);
  assert.doesNotMatch(out, /MISSING/);
  assert.equal(out.match(/^optional {2}/gm)!.length, 7);
  assert.match(out, /You can make clips now\.\n$/);
  // Asking for the small speech finder alone also fetches a large model.
  assert.match(out, /speech finder is not downloaded\. To get it: setup --download \(it also gets the speech model, 574 MB or 874 MB, if that is not there\)/);
});

test("without ffmpeg it says what to install and fails", (t) => {
  const dir = tempDir(t);
  const { status, out } = clip(dir, ["doctor"], { CLIPMAKER_FFMPEG: "/nothing/ffmpeg", CLIPMAKER_MODELS_DIR: dir });
  assert.equal(status, 1);
  assert.match(out, /^MISSING {3}ffmpeg \(CLIPMAKER_FFMPEG/m);
  assert.match(out, /Not ready yet\. Do this, then run doctor again:\n {2}\S/);
  assert.doesNotMatch(out, /You can make clips now/);
});

test("a failed render names the first part that does not work", { skip: process.platform === "win32" }, async (t) => {
  const dir = tempDir(t);
  const ffmpeg = fakeProgram(
    dir,
    "ffmpeg",
    `if (args.some((a) => a.includes("perspective") || a.includes("drawtext"))) {
       console.error("No such filter");
       process.exitCode = 1;
     }`,
  );
  await assert.rejects(renderTest(ffmpeg, encoderArgs("libx264")), /cannot use the perspective filter/);
});
