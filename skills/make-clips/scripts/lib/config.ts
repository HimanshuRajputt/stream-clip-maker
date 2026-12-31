/** clipmaker.json in the work folder. A missing file or key means the default. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const CONFIG_FILE = "clipmaker.json";

export type ModelName = "multilingual" | "hinglish";

export interface Config {
  /** Black out the face camera in pictures that Claude reads. */
  coverCamera: boolean;
  /** Output heights (0 to 1920) where the game writes its own messages: [top, bottom] pairs. */
  keepClear: [number, number][];
  /** "auto" or a language code such as "en" or "hi". */
  language: string;
  /** Which speech model `listen` uses. */
  model: ModelName;
}

const KEYS = ["coverCamera", "keepClear", "language", "model"];
const LANGUAGE = /^(auto|[a-z]{2,3})$/;
const MODELS: readonly string[] = ["multilingual", "hinglish"];

const defaults = (): Config => ({ coverCamera: true, keepClear: [], language: "auto", model: "multilingual" });

const isPair = (value: unknown): value is [number, number] =>
  Array.isArray(value) &&
  value.length === 2 &&
  value.every((n) => typeof n === "number" && n >= 0 && n <= 1920) &&
  value[1] > value[0];

/** Checks the content of clipmaker.json and names every problem in one error. */
export function parseConfig(data: unknown): Config {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error(`${CONFIG_FILE} must be an object in curly brackets`);
  }
  const problems: string[] = [];
  const config = defaults();
  const given = data as Record<string, unknown>;
  for (const key of Object.keys(given)) {
    if (!KEYS.includes(key)) problems.push(`unknown key "${key}"; the allowed keys are ${KEYS.join(", ")}`);
  }
  const { coverCamera, keepClear, language, model } = given;
  if (coverCamera !== undefined) {
    if (typeof coverCamera !== "boolean") problems.push("coverCamera must be true or false");
    else config.coverCamera = coverCamera;
  }
  if (keepClear !== undefined) {
    if (!Array.isArray(keepClear) || !keepClear.every(isPair)) {
      problems.push("keepClear must be a list of [top, bottom] pairs from 0 to 1920, top first");
    } else config.keepClear = keepClear;
  }
  if (language !== undefined) {
    if (typeof language !== "string" || !LANGUAGE.test(language)) {
      problems.push('language must be "auto" or a code of 2 or 3 small letters, such as "en"');
    } else config.language = language;
  }
  if (model !== undefined) {
    if (typeof model !== "string" || !MODELS.includes(model)) problems.push(`model must be ${MODELS.join(" or ")}`);
    else config.model = model as ModelName;
  }
  if (problems.length) throw new Error(`${CONFIG_FILE}:\n  ${problems.join("\n  ")}`);
  return config;
}

export function loadConfig(root: string): Config {
  const file = join(root, CONFIG_FILE);
  if (!existsSync(file)) return defaults();
  let data: unknown;
  try {
    // Notepad may put a byte order mark in front.
    data = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new Error(`${CONFIG_FILE} is not valid JSON: ${(error as Error).message}`);
  }
  return parseConfig(data);
}
