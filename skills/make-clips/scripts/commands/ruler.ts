/** `ruler <name>`: a picture with a grid to read off the face camera box, and saving that box. */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { checkPicture, checkZoom, gridOf, parseBox, rulerPicture } from "../lib/ruler.ts";
import { needTool } from "../lib/tools.ts";
import { checkCamera, loadStream, openWorkspace, saveStream, streamPaths } from "../lib/workspace.ts";

const USAGE = "Usage: ruler <name> [--at seconds] [--zoom x,y,w,h]   or   ruler <name> --set x,y,w,h   or   ruler <name> --none";
const FACE = "This picture shows your face camera.";

function options(args: string[]) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      options: { at: { type: "string" }, zoom: { type: "string" }, set: { type: "string" }, none: { type: "boolean" } },
      allowPositionals: true,
    });
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${USAGE}`);
  }
  const [name, ...more] = parsed.positionals;
  const { at, zoom, set, none } = parsed.values;
  if (!name || more.length) throw new Error(USAGE);
  if ((set !== undefined && none) || ((set !== undefined || none) && zoom !== undefined)) {
    throw new Error(`Use only one of --zoom, --set and --none.\n${USAGE}`);
  }
  if (at !== undefined && (!at.trim() || !Number.isFinite(Number(at)) || Number(at) < 0)) {
    throw new Error(`--at must be a number of seconds, such as 90.\n${USAGE}`);
  }
  return { name, at: at === undefined ? undefined : Number(at), zoom, set, none: none === true };
}

export async function main(argv: string[]): Promise<void> {
  const { root, args } = openWorkspace(argv);
  const { name, at, zoom, set, none } = options(args);
  const stream = loadStream(root, name);
  const paths = streamPaths(root, name);
  const check = join(paths.dir, "camera-check.jpg");
  const middle = stream.durationS / 2;
  if (at !== undefined && at >= stream.durationS) {
    throw new Error(`--at must be below ${stream.durationS.toFixed(1)}, the length of the stream in seconds.`);
  }

  if (none) {
    saveStream(root, { ...stream, camera: null });
    rmSync(check, { force: true });
    console.log(`Saved: "${name}" has no face camera.`);
    console.log(`Next: listen ${name}, then sheets ${name}`);
    return;
  }

  const ffmpeg = needTool("ffmpeg");
  if (set !== undefined) {
    const box = checkCamera(parseBox(set, "--set"), stream.w, stream.h);
    saveStream(root, { ...stream, camera: box });
    // An old check picture must not pass for the new box.
    rmSync(check, { force: true });
    await checkPicture(ffmpeg, stream.source, at ?? middle, box, stream.w, stream.h, check);
    console.log(`Saved the camera box ${box.join(",")} for "${name}".`);
    console.log(`Check it: ${check}`);
    console.log(`${FACE} The red line must go around your whole camera and no more.`);
    console.log(`If it is wrong, run ruler ${name} --set x,y,w,h again. If it is right, next: listen ${name}`);
    return;
  }

  const area = zoom === undefined ? undefined : checkZoom(parseBox(zoom, "--zoom"), stream.w, stream.h);
  const grid = gridOf(stream.w, stream.h, area);
  const picture = join(paths.dir, "ruler.jpg");
  await rulerPicture(ffmpeg, stream.source, at ?? middle, grid, picture);
  console.log(picture);
  console.log(`${FACE} The numbers are pixels of your recording, with a line every ${grid.step}.`);
  console.log(`Find your camera box: x,y is its top left corner, w its width, h its height.`);
  console.log(`To look closer: ruler ${name} --zoom x,y,w,h`);
  console.log(`To save it: ruler ${name} --set x,y,w,h   (no camera: ruler ${name} --none)`);
}
