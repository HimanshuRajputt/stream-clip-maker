import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { capture, ProcError, run } from "../skills/make-clips/scripts/lib/proc.ts";

const node = process.execPath;

test("lines, folder and output", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "proc "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out: string[] = [];
  const err: string[] = [];
  const script = 'console.log("a\\rb"); console.error("c"); console.log(require("path").basename(process.cwd()))';
  await run(node, ["-e", script], { cwd: dir, onStdoutLine: (l) => out.push(l), onStderrLine: (l) => err.push(l) });
  assert.deepEqual(out, ["a", "b", basename(dir)]);
  assert.deepEqual(err, ["c"]);

  const got = await capture(node, ["-e", "process.stdout.write(Buffer.from([0,255,7])); console.error('note')"]);
  assert.deepEqual([...got.stdout], [0, 255, 7]);
  assert.match(got.stderr, /note/);
});

test("a failing program gives its last lines", async () => {
  const args = ["-e", "for (let i = 0; i < 30; i++) console.error('line ' + i); process.exit(3)"];
  for (const call of [run, capture]) {
    await assert.rejects(call(node, args), (error: ProcError) => {
      assert.equal(error.code, 3);
      assert.equal(error.stderrTail.length, 20);
      assert.equal(error.stderrTail.at(-1), "line 29");
      return true;
    });
  }
});

test("a program is never started by a bare name", async () => {
  await assert.rejects(run("node", ["-v"]), /full path/);
  await assert.rejects(capture("node", ["-v"]), /full path/);
});
