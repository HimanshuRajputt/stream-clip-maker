/** `setup`: lists the speech models and, only with --download, fetches them. */
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig, type ModelName } from "../lib/config.ts";
import { sha256File } from "../lib/files.ts";
import { downloadModel, freeBytes, MODELS, modelsDir, modelState, type Model, type ModelKey } from "../lib/models.ts";

const USAGE = "Usage: setup [--model multilingual|hinglish] [--download]";
/** Free space to leave over after the download. */
const SPARE_BYTES = 1e9;
const NAMES: Record<ModelKey, string> = {
  multilingual: "speech model for most languages",
  hinglish: "speech model for Hindi mixed with English, written in Latin letters",
  vad: "speech finder, needed with either model",
};

const size = (bytes: number) => (bytes < 1e8 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.round(bytes / 1e6)} MB`);

function options(args: string[]): { model?: ModelName; download: boolean; folder: string } {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      options: { model: { type: "string" }, download: { type: "boolean" }, folder: { type: "string" } },
    }));
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${USAGE}`);
  }
  const { model } = values;
  if (model !== undefined && model !== "multilingual" && model !== "hinglish") {
    throw new Error(`--model must be multilingual or hinglish, not "${model}".\n${USAGE}`);
  }
  return { model, download: values.download === true, folder: resolve(values.folder ?? process.cwd()) };
}

export async function main(args: string[]): Promise<void> {
  const { model, download, folder } = options(args);
  const config = loadConfig(folder);
  const chosen = model ?? config.model;
  const wanted: Model[] = [MODELS[chosen], MODELS.vad];
  const dir = modelsDir();

  const shown: Model[] = model ? wanted : [MODELS.multilingual, MODELS.hinglish, MODELS.vad];
  console.log(`Models are kept in ${dir}\n`);
  for (const item of shown) {
    const state = modelState(item, dir);
    console.log(`${item.file}: ${NAMES[item.key]}`);
    console.log(`  size:    ${size(item.bytes)}`);
    console.log(`  licence: ${item.license}`);
    console.log(`  source:  ${item.source}`);
    console.log(`  from:    ${item.url}`);
    console.log(`  to:      ${join(dir, item.file)}`);
    console.log(`  now:     ${state === "ok" ? "already there" : state === "missing" ? "not downloaded" : "wrong size"}\n`);
  }

  const missing = wanted.filter((item) => modelState(item, dir) !== "ok");
  const total = missing.reduce((sum, item) => sum + item.bytes, 0);
  const command = `setup${model ? ` --model ${model}` : ""} --download`;
  const hint =
    chosen === config.model ? "" : `\nTo use this model, put "model": "${chosen}" in clipmaker.json in your work folder.`;

  if (!download) {
    console.log(
      missing.length
        ? `Nothing was downloaded. To get ${missing.map((item) => item.file).join(" and ")} (${size(total)}), run: ${command}`
        : `Nothing was downloaded. The ${chosen} model and the speech finder are already there.`,
    );
    if (hint) console.log(hint.trim());
    return;
  }

  // A file of the right size can still be damaged, so it is checked before it is kept.
  const needed: Model[] = [];
  for (const item of wanted) {
    const file = join(dir, item.file);
    if (existsSync(file) && (await sha256File(file)) === item.sha256) console.log(`${item.file}: already there and correct`);
    else needed.push(item);
  }
  if (needed.length) {
    mkdirSync(dir, { recursive: true });
    const bytes = needed.reduce((sum, item) => sum + item.bytes, 0);
    const free = freeBytes(dir);
    if (free < bytes + SPARE_BYTES) {
      throw new Error(
        `Not enough room: this needs ${size(bytes + SPARE_BYTES)} free and you have ${size(free)}. ` +
          `Free some space, then run: ${command}`,
      );
    }
  }
  for (const item of needed) {
    console.log(`${item.file}: downloading ${size(item.bytes)}`);
    let next = 10;
    await downloadModel(item, join(dir, item.file), (received) => {
      const percent = Math.floor((received / item.bytes) * 100);
      if (percent >= next && percent <= 100) {
        console.log(`  ${percent}%`);
        next = percent - (percent % 10) + 10;
      }
    });
    console.log(`${item.file}: downloaded and checked`);
  }
  console.log(`\nThe models are ready. Next: listen <name>${hint}`);
}
