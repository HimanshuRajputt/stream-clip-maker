// Looks for things that must never be in a public repository: personal paths and names, media and
// model files, large files and secrets. Run: node tools/check-repo.mjs [folder]
//
// The patterns are put together from pieces, so that this file does not match itself.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import { basename, extname, join, resolve } from "node:path";

const MAX_BYTES = 1024 * 1024;
const MEDIA = new Set([".mp4", ".mkv", ".mov", ".wav", ".m4a", ".mp3", ".jpg", ".jpeg", ".png", ".bin"]);
/** The one binary file that belongs here. */
const FONTS = new Set([".ttf"]);
/** Names too common to say anything about a person or a computer. */
const COMMON_NAMES = new Set(["localhost", "runner", "root", "user", "admin", "mac"]);

const glue = (...pieces) => pieces.join("");
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Matches `text` only where no letter or digit touches it. */
const word = (text) => new RegExp(`(?<![\\p{L}\\p{N}_])${literal(text)}(?![\\p{L}\\p{N}_])`, "iu");

const PATTERNS = [
  ["a Mac home path", new RegExp(glue("/Us", "ers/"))],
  ["a Linux home path", new RegExp(glue("/ho", "me/[\\w.-]+/"))],
  // One backslash in text, two inside a JSON string.
  ["a Windows home path", new RegExp(glue("[A-Za-z]:(?:\\\\{1,2}|/)Us", "ers(?:\\\\{1,2}|/)"), "i")],
  ["a GitHub token", new RegExp(glue("gh", "[pousr]_[A-Za-z0-9]{20}"))],
  ["a GitHub token", new RegExp(glue("github", "_pat_[A-Za-z0-9_]{20}"))],
  ["an Anthropic key", new RegExp(glue("sk-", "ant-[A-Za-z0-9_-]{10}"))],
  ["an AWS key", new RegExp(glue("AK", "IA[0-9A-Z]{16}"))],
  ["a private key", new RegExp(glue("-----BEGIN [A-Z ]*PRIVATE", " KEY-----"))],
  ["the name of another project", word(glue("VCS", " tool"))],
  ["the name of another project", word(glue("cli", "per"))],
  ["a path to private test material", new RegExp(glue("(?<![\\w-])test", "[12]/"))],
];

/** Words from outside the repository: the user and computer name, and the deny list. */
function privateWords() {
  const words = [];
  if (!process.env.CI) {
    const computer = hostname();
    const names = [userInfo().username, computer, computer.split(".")[0]];
    for (const name of new Set(names)) {
      if (name.length >= 3 && !COMMON_NAMES.has(name.toLowerCase())) words.push(["your user or computer name", word(name)]);
    }
  }
  const list = process.env.CLIPMAKER_DENYLIST;
  if (list) {
    const lines = readFileSync(list, "utf8").split(/\r?\n/);
    for (const [i, line] of lines.entries()) {
      // The word itself is not printed: the output may be shared.
      if (line.trim()) words.push([`line ${i + 1} of the deny list`, word(line.trim())]);
    }
  }
  return words;
}

/** Tracked files if this is a git repository, otherwise every file outside node_modules. */
function filesOf(root) {
  if (existsSync(join(root, ".git"))) {
    const out = execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 64 * MAX_BYTES });
    return out.split("\0").filter((file) => file && existsSync(join(root, file)));
  }
  const found = [];
  const walk = (folder) => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== ".git") walk(path);
      } else if (entry.name !== ".DS_Store") found.push(path);
    }
  };
  walk("");
  return found;
}

function problemsIn(root, file, patterns) {
  const problems = [];
  const name = basename(file);
  const type = extname(file).toLowerCase();
  const size = statSync(join(root, file)).size;
  if (MEDIA.has(type)) problems.push("is a media or model file");
  if (name === ".env" || name.startsWith(".env.")) problems.push("is an environment file");
  if (size > MAX_BYTES) problems.push("is larger than 1 MB");

  for (const [what, pattern] of patterns) if (pattern.test(file)) problems.push(`has ${what} in its name`);
  if (FONTS.has(type) || MEDIA.has(type) || size > MAX_BYTES) return problems;

  const lines = readFileSync(join(root, file), "utf8").split("\n");
  for (const [what, pattern] of patterns) {
    const at = lines.findIndex((line) => pattern.test(line));
    if (at >= 0) problems.push(`line ${at + 1}: ${what}`);
  }
  return problems;
}

const root = resolve(process.argv[2] ?? join(import.meta.dirname, ".."));
const patterns = [...PATTERNS, ...privateWords()];
const files = filesOf(root);
const found = files.flatMap((file) => problemsIn(root, file, patterns).map((problem) => `${file}: ${problem}`));

if (found.length) {
  console.error(found.join("\n"));
  console.error(`\n${found.length} problem${found.length === 1 ? "" : "s"}. These must not be published.`);
  process.exitCode = 1;
} else {
  console.log(`Checked ${files.length} files. Nothing personal, no media and no secrets found.`);
}
