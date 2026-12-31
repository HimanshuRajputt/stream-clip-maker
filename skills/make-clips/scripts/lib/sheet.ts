/** Grids of labelled frames for review, for `peek` and `look`. */
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { FONT } from "./files.ts";
import type { Rect } from "./layout.ts";
import { capture } from "./proc.ts";
import { needTool } from "./tools.ts";

export interface Sheet {
  /** Arguments up to and including the input file. */
  input: string[];
  /** Length of the range that `input` gives, seconds. */
  seconds: number;
  fps: number;
  /** Time of the first frame, added to the label. */
  offset: number;
  cellWidth: number;
  columns: number;
  rows: number;
  /** Folder and name without ending; ".part1", ".part2" are added if more than one file is needed. */
  output: string;
  /**
   * A part of every frame that is blacked out, in pixels of a `w` x `h` picture. Every frame is brought
   * to that size first, so the cover stays in place if the video changes its size.
   */
  cover?: { box: Rect; w: number; h: number };
}

/** Writes the grid files and returns their paths. Old files of the same name are removed. */
export async function writeSheets(sheet: Sheet): Promise<string[]> {
  const output = resolve(sheet.output);
  const folder = resolve(output, "..");
  const name = basename(output);
  mkdirSync(folder, { recursive: true });
  const stale = new RegExp(`^${name.replace(/[^\w-]/g, "\\$&")}(\\.part\\d+)?\\.jpg$`);
  for (const file of readdirSync(folder)) if (stale.test(file)) rmSync(join(folder, file));

  // ffmpeg runs in this folder, so no path gets into the filter string.
  const dir = mkdtempSync(`${output}.job-`);
  try {
    copyFileSync(FONT, join(dir, "font.ttf"));
    const count = Math.max(1, Math.ceil(sheet.seconds * sheet.fps - 1e-6));
    const cover = sheet.cover;
    // round=up: the frame in a cell is the one showing at the time on its label.
    const filter = [
      `fps=${sheet.fps}:round=up`,
      `trim=end_frame=${count}`,
      ...(cover
        ? [
            `scale=${cover.w}:${cover.h}`,
            `drawbox=x=${cover.box[0]}:y=${cover.box[1]}:w=${cover.box[2]}:h=${cover.box[3]}:color=black:t=fill`,
          ]
        : []),
      `scale=${sheet.cellWidth}:-2`,
      `drawtext=fontfile=font.ttf:text='%{eif\\:trunc((t+${sheet.offset})*100+0.5)/100\\:d}.` +
        `%{eif\\:mod(trunc((t+${sheet.offset})*100+0.5)\\,100)\\:d\\:2}':x=6:y=6:fontsize=${Math.round(sheet.cellWidth / 14)}:` +
        "fontcolor=white:box=1:boxcolor=black@0.75:boxborderw=4",
      `tile=${sheet.columns}x${sheet.rows}:padding=4:margin=4:color=0x808080`,
    ].join(",");
    const none = "There is no picture in this range.";
    try {
      await capture(
        needTool("ffmpeg"),
        [
          ...["-hide_banner", "-nostdin", "-v", "error", ...sheet.input],
          ...["-map", "0:v:0", "-vf", filter, "-fps_mode", "passthrough", "-q:v", "3", "-f", "image2", "%d.jpg"],
        ],
        { cwd: dir },
      );
    } catch (error) {
      // Newer ffmpeg fails instead of writing nothing when no frame comes out of the range.
      if (!(error as Error).message.includes("Could not open encoder before EOF")) throw error;
      throw new Error(none, { cause: error });
    }
    // ffmpeg makes fewer files than `count` asks for when the picture ends early.
    const made = readdirSync(dir)
      .filter((file) => /^\d+\.jpg$/.test(file))
      .sort((a, b) => parseInt(a) - parseInt(b));
    if (!made.length) throw new Error(none);
    return made.map((from, i) => {
      const file = made.length === 1 ? `${output}.jpg` : `${output}.part${i + 1}.jpg`;
      renameSync(join(dir, from), file);
      return file;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
