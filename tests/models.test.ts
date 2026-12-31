import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, truncateSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { downloadModel, freeBytes, MODELS, modelsDir, modelState } from "../skills/make-clips/scripts/lib/models.ts";
import { tempDir } from "./helpers/fake-whisper.ts";

test("every model is pinned to a commit and has a size, a hash and a licence", () => {
  for (const [key, model] of Object.entries(MODELS)) {
    assert.equal(model.key, key);
    assert.match(model.url, new RegExp(`^https://huggingface\\.co/[\\w.-]+/[\\w.-]+/resolve/[0-9a-f]{40}/${model.file}$`));
    assert.match(model.sha256, /^[0-9a-f]{64}$/);
    assert.ok(model.bytes > 500_000 && model.license && model.source);
  }
  assert.equal(MODELS.vad.bytes, 885_098);
});

test("models are kept in the home folder, or where CLIPMAKER_MODELS_DIR says", (t) => {
  assert.equal(modelsDir({}, "/somewhere"), join("/somewhere", ".stream-clip-maker", "models"));
  const dir = tempDir(t);
  assert.equal(modelsDir({ CLIPMAKER_MODELS_DIR: dir }, "/somewhere"), dir);
});

test("a model is judged by its size alone", (t) => {
  const dir = tempDir(t);
  assert.equal(modelState(MODELS.vad, dir), "missing");
  const file = join(dir, MODELS.vad.file);
  writeFileSync(file, "short");
  assert.equal(modelState(MODELS.vad, dir), "wrong size");
  truncateSync(file, MODELS.vad.bytes);
  assert.equal(modelState(MODELS.vad, dir), "ok");
  assert.ok(freeBytes(join(dir, "not", "there", "yet")) > 0);
});

test("a download is kept only when the SHA-256 matches", async (t) => {
  const server = createServer((request, response) => {
    if (request.url !== "/m.bin") response.statusCode = 404;
    response.end("model bytes");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const file = join(tempDir(t), "new folder", "m.bin");
  const model = { file: "m.bin", url: `${base}/m.bin`, sha256: "0".repeat(64) };

  await assert.rejects(downloadModel(model, file), /wrong SHA-256.*run the same command again/s);
  assert.equal(existsSync(file), false);
  assert.equal(existsSync(`${file}.partial`), false);
  await assert.rejects(downloadModel({ ...model, url: `${base}/other` }, file), /answered 404/);

  const sha256 = createHash("sha256").update("model bytes").digest("hex");
  let received = 0;
  await downloadModel({ ...model, sha256 }, file, (bytes) => (received = bytes));
  assert.equal(readFileSync(file, "utf8"), "model bytes");
  assert.equal(received, "model bytes".length);
  assert.equal(existsSync(`${file}.partial`), false);
});
