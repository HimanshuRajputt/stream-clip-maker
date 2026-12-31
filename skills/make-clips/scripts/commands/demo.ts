/** `demo`: makes a test video in streams/demo/ and renders one clip from it. */
import { copyFileSync, existsSync, lstatSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { pickEncoder } from "../lib/encoder.ts";
import { EXAMPLES_DIR, partialPath } from "../lib/files.ts";
import type { Rect } from "../lib/layout.ts";
import { probe } from "../lib/probe.ts";
import { run } from "../lib/proc.ts";
import { needTool } from "../lib/tools.ts";
import { DEMO_TITLE, describeSource, openWorkspace, readStream, saveStream, streamPaths } from "../lib/workspace.ts";
import { make, report } from "./make.ts";

const NAME = "demo";
/** Where the drawn "face camera" sits in the test video. */
const CAMERA: Rect = [1484, 806, 400, 224];

/** A sky with platforms, a ball that falls, a drawn face in the corner, a few tones; 16 s. */
function sourceArgs(video: string[], output: string): string[] {
  const world =
    "color=c=0x6fb7e9:s=1920x1080:r=60:d=16,drawbox=x=0:y=940:w=1920:h=140:c=0x3d7a3a:t=fill," +
    "drawbox=x=560:y=500:w=520:h=40:c=0x8a5a2b:t=fill,drawbox=x=300:y=700:w=120:h=240:c=0x555555:t=fill," +
    "drawbox=x=1300:y=640:w=140:h=300:c=0x555555:t=fill";
  const ball =
    "color=c=0xe2483d:s=120x120:r=60:d=16,format=rgba," +
    "geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*lte(hypot(X-59.5,Y-59.5),59)':enable='eq(n,0)'";
  const tones =
    "aevalsrc='0.25*sin(2*PI*(180+40*sin(2*PI*3*t))*t)*(between(t,4.6,5.4)+between(t,9,9.6))" +
    "+0.6*between(t,7.8,8.1)*exp(-(t-7.8)*18)*sin(2*PI*70*t)+0.004*sin(2*PI*110*t)':s=48000:d=16";
  const graph =
    "[1:v]trim=end_frame=1,loop=loop=-1:size=1,setpts=N/60/TB,trim=duration=16[ball];" +
    "[0:v][ball]overlay=x='620+150*clip(t-4,0,3.1)+60*clip(t-7.1,0,0.7)':" +
    "y='380+clip(780*pow(max(t-7,0),2),0,440)':eval=frame:shortest=1[g];" +
    "[2:v]drawbox=x=140:y=52:w=120:h=120:c=0xf2c14e:t=fill,drawbox=x=170:y=88:w=16:h=24:c=black:t=fill," +
    "drawbox=x=214:y=88:w=16:h=24:c=black:t=fill,drawbox=x=175:y=138:w=50:h=8:c=black:t=fill:enable='lt(t,7)'," +
    "drawbox=x=185:y=128:w=30:h=30:c=black:t=fill:enable='gte(t,7)'[cam];" +
    `[g][cam]overlay=${CAMERA[0]}:${CAMERA[1]}[v]`;
  return [
    ...["-hide_banner", "-nostdin", "-v", "error", "-y"],
    ...["-f", "lavfi", "-i", world],
    ...["-f", "lavfi", "-i", ball],
    ...["-f", "lavfi", "-i", "color=c=0x2a2a3a:s=400x224:r=60:d=16"],
    ...["-f", "lavfi", "-i", tones],
    ...["-filter_complex", graph, "-map", "[v]", "-map", "3:a", "-pix_fmt", "yuv420p"],
    ...video,
    ...["-c:a", "aac", "-b:a", "128k", "-t", "16", "-f", "matroska", output],
  ];
}

export async function main(given: string[]): Promise<void> {
  const { root, args } = openWorkspace(given);
  if (args.length) throw new Error("Usage: demo");
  const paths = streamPaths(root, NAME);
  const old = readStream(root, NAME);
  // A stream of the streamer's own must never be written over.
  if (old && old.title !== DEMO_TITLE) {
    throw new Error(`There is already a stream called "${NAME}" here. Run demo in another empty folder.`);
  }

  const ffmpeg = needTool("ffmpeg");
  const ffprobe = needTool("ffprobe");
  const encoder = await pickEncoder(ffmpeg);
  mkdirSync(paths.edits, { recursive: true });
  if (!existsSync(paths.download)) {
    console.log("Making the test video ...");
    const partial = partialPath(paths.download);
    await run(ffmpeg, sourceArgs(encoder, partial));
    renameSync(partial, paths.download);
  }
  const { stream } = describeSource(NAME, paths.download, await probe(ffprobe, paths.download));
  // A path inside the stream's own folder, so the work folder can be moved.
  saveStream(root, { ...stream, source: "source.mkv", camera: CAMERA, title: DEMO_TITLE });
  const edit = join(paths.edits, `${NAME}.json`);
  // An edit that was changed to try something out is kept.
  // lstat, so that a link that leads nowhere is not written through.
  if (!lstatSync(edit, { throwIfNoEntry: false })) copyFileSync(join(EXAMPLES_DIR, "demo-edit.json"), edit);

  console.log("Rendering the clip ...");
  const started = Date.now();
  console.log(report(NAME, await make(root, NAME, NAME, encoder), Date.now() - started));
}
