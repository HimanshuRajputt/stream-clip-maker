import assert from "node:assert/strict";
import { existsSync, readdirSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { MODELS } from "../skills/make-clips/scripts/lib/models.ts";
import { clip, tempDir } from "./helpers/fake-whisper.ts";

/** Runs before the command: no connection can be opened, and `fetch` gives made-up bytes. */
const NO_NETWORK = `--import=data:text/javascript,${encodeURIComponent(`
  import net from "node:net";
  net.Socket.prototype.connect = () => { throw new Error("NETWORK USED"); };
  globalThis.fetch = async (url) => { console.log("FETCH " + url); return new Response("not a model"); };
`)}`;

const run = (dir: string, args: string[]) => clip(dir, ["setup", ...args], { CLIPMAKER_MODELS_DIR: join(dir, "models") }, [NO_NETWORK]);

test("without --download it lists three files and makes no network call", (t) => {
  const dir = tempDir(t);
  const { status, all } = run(dir, []);
  assert.equal(status, 0, all);
  for (const model of Object.values(MODELS)) {
    for (const part of [model.file, model.url, model.license, model.source]) assert.ok(all.includes(part), part);
  }
  assert.match(all, /size: {4}574 MB/);
  assert.match(all, /Nothing was downloaded\..*run: setup --download/);
  assert.doesNotMatch(all, /FETCH|NETWORK USED/);
  assert.equal(existsSync(join(dir, "models")), false);
});

test("--model chooses what is listed, and says how to use it", (t) => {
  const dir = tempDir(t);
  const { status, all } = run(dir, ["--model", "hinglish"]);
  assert.equal(status, 0, all);
  assert.ok(all.includes(MODELS.hinglish.file) && !all.includes(MODELS.multilingual.file));
  assert.match(all, /run: setup --model hinglish --download/);
  assert.match(all, /"model": "hinglish" in clipmaker\.json/);
  // The choice in clipmaker.json is the default.
  writeFileSync(join(dir, "clipmaker.json"), '{"model":"hinglish"}');
  assert.match(run(dir, []).all, /To get ggml-apex-hinglish-q8_0\.bin and/);
  assert.match(run(dir, ["--model", "large"]).err, /multilingual or hinglish/);
});

test("a download that does not match its hash is thrown away", (t) => {
  const dir = tempDir(t);
  const { status, out, err } = run(dir, ["--download"]);
  assert.equal(status, 1);
  assert.match(out, new RegExp(`FETCH ${MODELS.multilingual.url}`));
  assert.match(err, /wrong SHA-256.*run the same command again/);
  assert.deepEqual(readdirSync(join(dir, "models")), []);
});

test("files of the right size count as there", (t) => {
  const dir = tempDir(t);
  run(dir, ["--download"]);
  for (const model of [MODELS.multilingual, MODELS.vad]) {
    const file = join(dir, "models", model.file);
    writeFileSync(file, "");
    truncateSync(file, model.bytes);
  }
  const { all } = run(dir, []);
  assert.match(all, /Nothing was downloaded\. The multilingual model and the speech finder are already there\./);
});
