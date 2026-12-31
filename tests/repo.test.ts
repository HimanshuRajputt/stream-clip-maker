/** The files around the skill: manifests, the settings example, the README, the workflow and the check. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseConfig } from "../skills/make-clips/scripts/lib/config.ts";

const ROOT = join(import.meta.dirname, "..");
const read = (...path: string[]) => readFileSync(join(ROOT, ...path), "utf8").replace(/\r\n/g, "\n");
const json = (...path: string[]) => JSON.parse(read(...path));
const REPOSITORY = "https://github.com/HimanshuRajputt/stream-clip-maker";

test("the two manifests agree on names, owner and links", () => {
  const plugin = json(".claude-plugin", "plugin.json");
  const market = json(".claude-plugin", "marketplace.json");
  assert.equal(plugin.name, "stream-clip-maker");
  assert.equal(market.name, plugin.name);
  assert.equal(market.plugins.length, 1);
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(market.plugins[0].source, "./");
  assert.equal(market.owner.name, "HimanshuRajputt");
  assert.equal(plugin.author.name, market.owner.name);
  assert.equal(plugin.repository, REPOSITORY);
  assert.equal(plugin.homepage, `${REPOSITORY}#readme`);
  assert.equal(plugin.license, "MIT");
  assert.match(read("LICENSE"), /^Copyright \(c\) 2026 HimanshuRajputt$/m);
  // Without a version every push reaches the people who update.
  assert.equal(plugin.version, undefined);
  assert.equal(market.plugins[0].version, undefined);
});

test("the settings example is what a stream starts with", () => {
  const example = json("skills", "make-clips", "examples", "clipmaker.example.json");
  assert.deepEqual(parseConfig(example), parseConfig({}));
  assert.deepEqual(Object.keys(example), Object.keys(parseConfig({})));
});

test("the README names the real commands, addresses and links", () => {
  const readme = read("README.md");
  const commands = [...read("skills", "make-clips", "scripts", "clip.mjs").matchAll(/^ {2}(\w+): "/gm)].map((m) => m[1]);
  assert.equal(commands.length, 10);
  const table = readme.slice(readme.indexOf("### The ten commands"), readme.indexOf("### Where your files are"));
  assert.deepEqual([...table.matchAll(/^\| `(\w+)/gm)].map((m) => m[1]), commands);

  for (const [url] of readme.matchAll(/https:\/\/github\.com\/HimanshuRajputt\/[\w.-]+/g)) assert.equal(url, REPOSITORY);
  assert.ok(readme.includes("/plugin install stream-clip-maker@stream-clip-maker"));
  for (const [, path] of readme.matchAll(/\]\((?!https?:|#)([^)]+)\)/g)) {
    assert.ok(existsSync(join(ROOT, path!)), `no file ${path}`);
  }
  const anchors = [...readme.matchAll(/^#{1,6} (.+)$/gm)].map((m) =>
    m[1]!.toLowerCase().replace(/[^\p{L}\p{N} -]/gu, "").replace(/ /g, "-"),
  );
  for (const [, anchor] of readme.matchAll(/\]\(#([^)]+)\)/g)) assert.ok(anchors.includes(anchor!), `no heading #${anchor}`);
});

test("the workflow can only read, holds no secrets and uses GitHub's own actions", () => {
  const workflow = read(".github", "workflows", "test.yml");
  assert.match(workflow, /^permissions:\n  contents: read\n/m);
  assert.doesNotMatch(workflow, /secrets\.|: write/);
  const actions = [...workflow.matchAll(/uses: (\S+)/g)].map((m) => m[1]!);
  assert.ok(actions.length);
  for (const action of actions) assert.match(action, /^actions\/[\w-]+@v\d+$/);
});

/** Runs the repository check on a made-up folder. */
function check(t: TestContext, files: Record<string, string>, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "check repo test "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(ROOT, "tools", "check-repo.mjs"), dir], {
    encoding: "utf8",
    env: { ...process.env, CI: "1", CLIPMAKER_DENYLIST: "", ...env },
  });
  return { status, out: stdout + stderr };
}

test("this repository passes the check", () => {
  const { status, stderr } = spawnSync(process.execPath, [join(ROOT, "tools", "check-repo.mjs")], { encoding: "utf8" });
  assert.equal(status, 0, stderr);
});

test("a clean folder passes", (t) => {
  const { status, out } = check(t, { "a.txt": "an ordinary clipper of hedges, a clipmaker and latest/\n" });
  assert.equal(status, 0, out);
});

// Put together here, so that this file passes the check itself.
const glue = (...pieces: string[]) => pieces.join("");

test("personal paths, secrets, project names, media and large files fail", (t) => {
  const bad: Record<string, string> = {
    "mac.txt": glue("see /Us", "ers/someone/video"),
    "linux.txt": glue("see /ho", "me/someone/video"),
    "windows.json": JSON.stringify({ path: glue("C:\\Us", "ers\\someone") }),
    "github.txt": glue("gh", "p_", "a".repeat(36)),
    "pat.txt": glue("github", "_pat_", "a".repeat(30)),
    "anthropic.txt": glue("sk-", "ant-", "a".repeat(30)),
    "aws.txt": glue("AK", "IA", "A".repeat(16)),
    "key.pem": glue("-----BEGIN OPENSSH PRIVATE", " KEY-----"),
    "project.txt": glue("copied from the VCS", " tool"),
    "folder.txt": glue("see test", "2/src"),
    "clip.mp4": "x",
    "model.bin": "x",
    ".env.local": "x",
    "big.txt": "x".repeat(1024 * 1024 + 1),
  };
  const { status, out } = check(t, { ...bad, "node_modules/skipped.mp4": "x" });
  assert.equal(status, 1);
  for (const name of Object.keys(bad)) assert.ok(out.includes(`${name}: `), `${name} was not reported`);
  assert.ok(!out.includes("skipped.mp4"));
});

test("the deny list is one word per line, whole words, any case, and is not printed", (t) => {
  const list = join(mkdtempSync(join(tmpdir(), "deny ")), "list.txt");
  t.after(() => rmSync(dirname(list), { recursive: true, force: true }));
  writeFileSync(list, "Pumpernickel\r\n\nzeb\n");
  const env = { CLIPMAKER_DENYLIST: list };
  const found = check(t, { "a.txt": "one\nmy PUMPERNICKEL, again" }, env);
  assert.equal(found.status, 1);
  assert.match(found.out, /a\.txt: line 2: line 1 of the deny list/);
  assert.doesNotMatch(found.out, /pumpernickel/i);
  assert.equal(check(t, { "a.txt": "zebra" }, env).status, 0);
});

test("the user name is looked for outside CI only", (t) => {
  const name = userInfo().username;
  if (name.length < 3 || ["runner", "root", "user", "admin"].includes(name.toLowerCase())) return t.skip("a common name");
  const files = { "a.txt": `made by ${name} today` };
  assert.equal(check(t, files, { CI: "" }).status, 1);
  assert.equal(check(t, files).status, 0);
});
