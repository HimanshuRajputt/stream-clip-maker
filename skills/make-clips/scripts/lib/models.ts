/** The speech models: where they come from, where they are kept and how they are fetched. */
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statfsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ModelName } from "./config.ts";
import { partialPath, sha256File } from "./files.ts";

export type ModelKey = ModelName | "vad";

export interface Model {
  key: ModelKey;
  file: string;
  /** Pinned to one commit of the repository, so the file behind it cannot change. */
  url: string;
  bytes: number;
  sha256: string;
  source: string;
  license: string;
}

const pinned = (repo: string, commit: string, file: string) =>
  `https://huggingface.co/${repo}/resolve/${commit}/${file}`;

export const MODELS: Record<ModelKey, Model> = {
  multilingual: {
    key: "multilingual",
    file: "ggml-large-v3-turbo-q5_0.bin",
    url: pinned("ggerganov/whisper.cpp", "5359861c739e955e79d9a303bcbc70fb988958b1", "ggml-large-v3-turbo-q5_0.bin"),
    bytes: 574_041_195,
    sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
    source: "ggerganov/whisper.cpp",
    license: "MIT",
  },
  hinglish: {
    key: "hinglish",
    file: "ggml-apex-hinglish-q8_0.bin",
    url: pinned("gouravg8/gtm-hi2hing-ggml", "9cabcd751eb16c0a21df35674c6bdd8d7c0254b7", "ggml-apex-hinglish-q8_0.bin"),
    bytes: 874_188_075,
    sha256: "bef6d9d571e9e7bd3cd2ebba8b2d5c9cc4731e210d6750ae6a9c621a87e60d4c",
    source: "gouravg8/gtm-hi2hing-ggml, made from Oriserve/Whisper-Hindi2Hinglish-Apex",
    license: "Apache-2.0",
  },
  vad: {
    key: "vad",
    file: "ggml-silero-v6.2.0.bin",
    url: pinned("ggml-org/whisper-vad", "9ffd54a1e1ee413ddf265af9913beaf518d1639b", "ggml-silero-v6.2.0.bin"),
    bytes: 885_098,
    sha256: "2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987",
    source: "ggml-org/whisper-vad",
    license: "MIT",
  },
};

/** Models are shared by all work folders. */
export function modelsDir(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  return env.CLIPMAKER_MODELS_DIR ? resolve(env.CLIPMAKER_MODELS_DIR) : join(home, ".stream-clip-maker", "models");
}

export type ModelState = "ok" | "wrong size" | "missing";

/** A quick look by size only. `setup --download` also checks the SHA-256. */
export function modelState(model: Model, dir: string = modelsDir()): ModelState {
  const file = join(dir, model.file);
  if (!existsSync(file)) return "missing";
  return statSync(file).size === model.bytes ? "ok" : "wrong size";
}

/** Free bytes on the disk that holds `path`, which need not exist yet. */
export function freeBytes(path: string): number {
  let dir = resolve(path);
  while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir);
  const { bavail, bsize } = statfsSync(dir);
  return bavail * bsize;
}

/**
 * Downloads to a partial file and keeps it only if the SHA-256 matches. `onProgress` gets the bytes
 * received so far.
 */
export async function downloadModel(
  model: Pick<Model, "file" | "url" | "sha256">,
  file: string,
  onProgress?: (bytes: number) => void,
): Promise<void> {
  const again = "Check your internet connection and run the same command again.";
  mkdirSync(dirname(file), { recursive: true });
  const partial = partialPath(file);
  try {
    let response: Response;
    try {
      response = await fetch(model.url);
    } catch (error) {
      throw new Error(`Could not reach ${new URL(model.url).host}. ${again}`, { cause: error });
    }
    if (!response.ok || !response.body) throw new Error(`${model.url} answered ${response.status}. ${again}`);
    let received = 0;
    const count = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        received += chunk.length;
        onProgress?.(received);
        done(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(response.body), count, createWriteStream(partial));
    } catch (error) {
      throw new Error(`The download of ${model.file} broke off. ${again}`, { cause: error });
    }
    if ((await sha256File(partial)) !== model.sha256) {
      throw new Error(`${model.file} arrived damaged (wrong SHA-256), so it was removed. ${again}`);
    }
    renameSync(partial, file);
  } finally {
    rmSync(partial, { force: true });
  }
}
