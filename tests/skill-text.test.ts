/** The skill's text must agree with the code: its commands, options, edit keys and examples. */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseEdit, type EditContext } from "../skills/make-clips/scripts/lib/edit.ts";
import { cameraInGame } from "../skills/make-clips/scripts/lib/render.ts";
import { planSound } from "../skills/make-clips/scripts/lib/sound.ts";
import { planText } from "../skills/make-clips/scripts/lib/text.ts";
import { buildTimeline } from "../skills/make-clips/scripts/lib/timeline.ts";

const SKILL = join(import.meta.dirname, "..", "skills", "make-clips");
const read = (...path: string[]) => readFileSync(join(SKILL, ...path), "utf8").replace(/\r\n/g, "\n");
const references = readdirSync(join(SKILL, "reference")).filter((f) => f.endsWith(".md")).sort();
const skill = read("SKILL.md");
const documents = [skill, ...references.map((f) => read("reference", f))];
const jsonBlocks = (text: string) => [...text.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]!));
const commandFile = (name: string) => read("scripts", "commands", `${name}.ts`);

const camera: [number, number, number, number] = [1484, 806, 400, 224];
const context: Omit<EditContext, "id"> = { durationS: 3600, w: 1920, h: 1080, hasCamera: true };

test("SKILL.md is short, has its front matter and names every reference file", () => {
  assert.ok(skill.split("\n").length <= 200, "SKILL.md is over 200 lines");
  const front = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1] ?? "";
  assert.match(front, /^name: make-clips$/m);
  for (const phrase of ["make clips from my stream", "shorts", "reels", "gaming clips"]) {
    assert.ok(front.includes(phrase), `the description lacks "${phrase}"`);
  }
  const allowed = [...front.matchAll(/^ {2}- Bash\(node "\$\{CLAUDE_SKILL_DIR\}\/scripts\/clip\.mjs" ([a-z]+)\*\)$/gm)];
  assert.deepEqual(allowed.map((m) => m[1]), ["doctor", "sheets", "peek", "make", "look"]);
  assert.deepEqual(references, ["edit-file.md", "finding-moments.md", "style-guide.md", "worked-example.md"]);
  for (const file of references) assert.ok(skill.includes(file), `SKILL.md does not mention ${file}`);
  const rules = skill.slice(skill.indexOf("## The rules that carry clip quality"));
  assert.deepEqual([...rules.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1])), Array.from({ length: 14 }, (_, i) => i + 1));
});

test("every command and option in the text exists", () => {
  const launcher = read("scripts", "clip.mjs");
  const commands = readdirSync(join(SKILL, "scripts", "commands")).map((f) => f.slice(0, -3));
  const options = new Set(["--version"]); // of node itself
  for (const name of commands) for (const [option] of commandFile(name).matchAll(/--[a-z][a-z-]*/g)) options.add(option);

  let seen = 0;
  for (const text of documents) {
    // Every command is written in full, through the skill folder.
    for (const [line] of text.matchAll(/^.*clip\.mjs.*$/gm)) {
      if (line.startsWith("  - Bash(")) continue;
      for (const part of line.split("clip.mjs").slice(1)) {
        const found = /^" ([a-z]+)([^`]*)/.exec(part);
        if (!found && /<command>/.test(part)) continue;
        assert.ok(found && line.includes('node "${CLAUDE_SKILL_DIR}/scripts/clip.mjs"'), `badly written: ${line}`);
        const [, command, rest] = found;
        assert.ok(commands.includes(command!) && launcher.includes(`  ${command}:`), `no command ${command}`);
        for (const [option] of rest!.matchAll(/--[a-z][a-z-]*/g)) {
          assert.ok(commandFile(command!).includes(option), `${command} has no ${option}`);
        }
        seen++;
      }
    }
    for (const [option] of text.matchAll(/(?<![-\w])--[a-z][a-z-]*/g)) assert.ok(options.has(option), `no option ${option}`);
  }
  assert.ok(seen >= 15, `only ${seen} commands found`);
});

test("every JSON block in edit-file.md is a clip that can be made without a warning", () => {
  const blocks = jsonBlocks(read("reference", "edit-file.md"));
  assert.ok(blocks.length >= 4);
  for (const data of blocks) {
    const edit = parseEdit(data, { id: data.id, ...context });
    const timeline = buildTimeline(edit.segments);
    const { warnings } = planText(edit, timeline, []);
    assert.deepEqual(warnings, [], `${edit.id}: ${warnings.join("; ")}`);
    planSound(edit, timeline);
    assert.equal(cameraInGame(edit, timeline.pieces, { h: 1080, camera }), false, `${edit.id} shows the camera`);
  }
});

test("every key that an edit may have is in edit-file.md", () => {
  const keys = new Set<string>();
  const unknown = { nothing: 1 };
  for (const data of [
    { ...unknown, id: "a", segments: [{ ...unknown, in: 0, out: 8 }, { ...unknown, freeze: 8, dur: 1 }] },
    { id: "a", segments: [{ in: 0, out: 8 }], cam: unknown, hook: unknown, strips: [unknown], captions: { ...unknown, fix: [unknown] }, sfx: [unknown] },
  ]) {
    assert.throws(
      () => parseEdit(data, { id: "a", ...context }),
      (error: Error) => {
        for (const [, list] of error.message.matchAll(/unknown key "nothing" \(allowed: ([^)]*)\)/g)) {
          for (const key of list!.split(", ")) keys.add(key);
        }
        return true;
      },
    );
  }
  assert.ok(keys.size > 30, `only ${keys.size} keys found`);
  const text = read("reference", "edit-file.md");
  for (const key of keys) assert.ok(text.includes(`\`${key}\``), `edit-file.md does not explain "${key}"`);
});

test("the worked example is the demo's own edit", () => {
  const demo = JSON.parse(read("examples", "demo-edit.json"));
  const example = read("reference", "worked-example.md");
  assert.deepEqual(jsonBlocks(example), [demo]);
  const edit = parseEdit(demo, { id: "demo", ...context, durationS: 16 });
  const timeline = buildTimeline(edit.segments);
  assert.equal(timeline.frames, 456);
  assert.deepEqual(timeline.pieces.map((p) => +((p.at + p.frames) / 60).toFixed(2)), [2.8, 3.1, 5.1, 7.6]);
  assert.deepEqual(planText(edit, timeline, []).warnings, []);
});

test("the reference files that exist are all reachable", () => {
  for (const file of references) assert.ok(existsSync(join(SKILL, "reference", file)));
});
