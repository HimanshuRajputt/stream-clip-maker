import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  checkArgs,
  downloadArgs,
  explainFailure,
  LinkError,
  readLink,
  spaceNeeded,
  stateProblem,
  videoIdOf,
  type YtTools,
} from "../skills/make-clips/scripts/lib/youtube.ts";
import { fakeProgram, tempDir } from "./helpers/fake-whisper.ts";

const posix = { skip: process.platform === "win32" };
/** A made-up video id. */
const ID = "abcDEF_12-3";

test("only a link to one YouTube video gives an id", () => {
  const good = [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=30s&list=PL123`,
    `http://m.youtube.com/watch?app=desktop&v=${ID}`,
    `  www.youtube.com/watch?v=${ID}  `,
    `youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://youtube.com/shorts/${ID}/`,
    `https://www.youtube.com/embed/${ID}`,
    `https://studio.youtube.com/video/${ID}/edit`,
    `studio.youtube.com/video/${ID}/livestreaming`,
    `HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}`,
  ];
  for (const link of good) assert.equal(videoIdOf(link), ID, link);

  const bad = [
    "",
    ID,
    "https://www.youtube.com/",
    "https://www.youtube.com/watch",
    "https://www.youtube.com/watch?v=short",
    `https://www.youtube.com/watch?v=${ID}x`,
    "https://www.youtube.com/@somebody",
    "https://www.youtube.com/playlist?list=PL123",
    `https://www.youtube.com/live/${ID}/more`,
    `https://vimeo.com/watch?v=${ID}`,
    `https://youtube.com.example.org/watch?v=${ID}`,
    `https://youtube.com@example.org/watch?v=${ID}`,
    `ftp://youtube.com/watch?v=${ID}`,
    `javascript:alert("${ID}")`,
    `file:///youtu.be/${ID}`,
    "https://youtu.be/..%2F..%2Fapp",
    "/tmp/videos/stream.mkv",
  ];
  for (const link of bad) assert.equal(videoIdOf(link), null, link);
});

const paths: YtTools = { ytDlp: "/tools/yt-dlp", ffmpeg: "/tools/bin/ffmpeg", deno: "/tools/deno" };
const after = (args: string[], option: string) => args[args.indexOf(option) + 1];

test("yt-dlp reads no settings, plugins or cookies, and gets only the video id", () => {
  for (const args of [checkArgs(paths, ID), downloadArgs(paths, ID)]) {
    for (const option of ["--ignore-config", "--no-plugin-dirs", "--no-remote-components", "--no-cookies"]) {
      assert.ok(args.includes(option), option);
    }
    assert.equal(after(args, "--js-runtimes"), "deno:/tools/deno");
    assert.equal(after(args, "--ffmpeg-location"), "/tools/bin");
    assert.deepEqual(args.slice(-2), ["--", `https://www.youtube.com/watch?v=${ID}`]);
  }
  assert.ok(checkArgs(paths, ID).includes("--skip-download"));
  const download = downloadArgs(paths, ID);
  assert.equal(after(download, "-o"), "video.%(ext)s");
  assert.ok(!download.includes("-P") && !download.includes("--skip-download"));
  assert.equal(after(checkArgs({ ...paths, deno: null }, ID), "--js-runtimes"), `node:${process.execPath}`);
});

interface Plan {
  info?: object;
  stdout?: string[];
  stderr?: string[];
  exit?: number;
  hang?: boolean;
}

function fakeYtDlp(t: TestContext) {
  const dir = tempDir(t);
  const planFile = join(dir, "plan.json");
  const argsFile = join(dir, "args.json");
  const ytDlp = fakeProgram(
    dir,
    "yt-dlp",
    `const plan = JSON.parse(fs.readFileSync(${JSON.stringify(planFile)}));
     fs.writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify(args));
     if (plan.info) console.log(JSON.stringify(plan.info));
     for (const line of plan.stdout ?? []) console.log(line);
     for (const line of plan.stderr ?? []) console.error(line);
     if (plan.hang) setInterval(() => {}, 1000);
     else process.exitCode = plan.exit ?? 0;`,
  );
  const tools: YtTools = { ytDlp, ffmpeg: join(dir, "ffmpeg"), deno: null };
  return {
    tools,
    dir,
    plan: (plan: Plan) => writeFileSync(planFile, JSON.stringify(plan)),
    args: () => JSON.parse(readFileSync(argsFile, "utf8")) as string[],
  };
}

const answer = (more: object = {}) => ({
  id: ID,
  title: "Evening stream",
  channel: "Test channel",
  channel_id: "UC0",
  duration: 3600,
  live_status: "was_live",
  width: 1920,
  height: 1080,
  fps: 60,
  format_id: "299+251",
  requested_formats: [
    { vcodec: "avc1.64002a", width: 1920, height: 1080, fps: 60, filesize: 4_000_000_000 },
    { vcodec: "none", filesize: null, filesize_approx: 60_000_000.4 },
  ],
  ...more,
});

test("the check gives title, size and picture without downloading", posix, async (t) => {
  const fake = fakeYtDlp(t);
  fake.plan({ info: answer() });
  const info = await readLink(fake.tools, ID);
  assert.deepEqual(info, {
    videoId: ID,
    title: "Evening stream",
    channel: "Test channel",
    durationS: 3600,
    bytes: 4_060_000_000,
    state: "finished",
    video: { width: 1920, height: 1080, fps: 60 },
  });
  assert.deepEqual(fake.args(), checkArgs(fake.tools, ID));
  assert.equal(dirname(fake.tools.ffmpeg), after(fake.args(), "--ffmpeg-location"));
  assert.equal(spaceNeeded(info), 2 * 4_060_000_000 + 5e9);
  assert.equal(spaceNeeded(info, 1e9), 2 * 4_060_000_000 - 1e9 + 5e9);
  assert.equal(spaceNeeded({ bytes: null, durationS: 3600 }), 2 * 3.6e9 + 5e9);
});

test("names are cleaned and cut, and a missing size means no size", posix, async (t) => {
  const fake = fakeYtDlp(t);
  fake.plan({
    info: answer({
      title: `\u001b[31m ../../x\n$(rm) \u202e${"a".repeat(300)}`,
      channel: null,
      uploader: "An\u0000other",
      requested_formats: [{ vcodec: "vp9", width: 1280, height: 720 }, { vcodec: "none", filesize: 5 }],
      width: null,
      height: null,
      fps: 30,
    }),
  });
  const info = await readLink(fake.tools, ID);
  assert.equal(info.title.length, 200);
  assert.ok(info.title.startsWith("[31m ../../x $(rm)  aaa"), info.title);
  assert.equal(info.channel, "An other");
  assert.equal(info.bytes, null);
  assert.deepEqual(info.video, { width: 1280, height: 720, fps: 30 });

  // One format with sound and picture together.
  fake.plan({ info: answer({ requested_formats: undefined, format_id: "18", filesize_approx: 777 }) });
  assert.equal((await readLink(fake.tools, ID)).bytes, 777);
});

test("a stream that is not finished is reported", posix, async (t) => {
  const fake = fakeYtDlp(t);
  const states = [
    ["is_live", "live", /still live/],
    ["post_live", "processing", /still preparing/],
    ["is_upcoming", "upcoming", /not started yet/],
  ] as const;
  for (const [status, state, problem] of states) {
    fake.plan({ info: { id: ID, live_status: status, channel_id: "UC0" }, stderr: ["WARNING: No video formats found!"] });
    const info = await readLink(fake.tools, ID);
    assert.equal(info.state, state);
    assert.match(stateProblem(info)!, problem);
    assert.equal(info.bytes, null);
    assert.equal(info.video, null);
  }
  fake.plan({ info: answer({ live_status: "not_live" }) });
  assert.equal(stateProblem(await readLink(fake.tools, ID)), null);
});

test("a video that cannot be had gives a plain message", posix, async (t) => {
  const fake = fakeYtDlp(t);
  const refused = async (message: RegExp, options?: { timeoutMs: number }) => {
    await assert.rejects(readLink(fake.tools, ID, options), (error) => error instanceof LinkError && message.test(error.message));
  };

  // With --ignore-no-formats-error the reason is only a warning, and yt-dlp still answers.
  fake.plan({ info: { id: ID }, stderr: ["WARNING: [youtube] x: Private video. Sign in if you've been granted access"] });
  await refused(/^This video is private\./);
  fake.plan({ stderr: ["ERROR: [youtube] x: Sign in to confirm you\u2019re not a bot."], exit: 1 });
  await refused(/^YouTube asked for a robot check\./);
  fake.plan({ stdout: ["{not json"] });
  await refused(/^YouTube did not give the video\./);
  fake.plan({ info: answer({ channel_id: null }) });
  await refused(/^YouTube did not give the video\./);
  fake.plan({ hang: true });
  await refused(/^The internet connection was lost\./, { timeoutMs: 500 });

  await assert.rejects(readLink({ ...fake.tools, ytDlp: join(fake.dir, "nothing") }, ID), /Run doctor/);
  await assert.rejects(readLink(fake.tools, "../../etc"), LinkError);
});

test("each failure has its own message", () => {
  const cases: [string, string, RegExp][] = [
    ["ERROR: Sign in to confirm you're not a bot", "robot", /robot check/],
    ["ERROR: Video unavailable. YouTube is requiring a captcha challenge before playback", "robot", /robot check/],
    ["ERROR: Private video", "private", /Set it to Unlisted/],
    ["ERROR: This video is private", "private", /Set it to Unlisted/],
    ["ERROR: Join this channel to get access to members-only content", "members", /members only/],
    ["ERROR: Sign in to confirm your age", "age", /age limit/],
    ["ERROR: The uploader has not made this video available in your country", "country", /blocked in your country/],
    ["ERROR: Video unavailable. This video has been removed by the uploader", "gone", /not on YouTube any more/],
    ["ERROR: the account associated with this video has been terminated", "gone", /not on YouTube any more/],
    ["ERROR: unable to write data: [Errno 28] No space left on device", "disk", /disk is full/],
    ["ERROR: Failed to resolve 'www.youtube.com'", "network", /connection was lost/],
    ["ERROR: Read timed out.", "network", /connection was lost/],
    ["ERROR: [Errno 51] Network is unreachable", "network", /connection was lost/],
    ["ERROR: unable to download video data: HTTP Error 403: Forbidden", "refused", /refused the download/],
    ["ERROR: HTTP Error 429: Too Many Requests", "refused", /refused the download/],
    ["ERROR: Video unavailable. The current session has been rate-limited by YouTube", "refused", /refused the download/],
    ["Could not run /tools/yt-dlp: spawn ENOENT", "missing", /Run doctor/],
    ["WARNING: No supported JavaScript runtime could be found", "missing", /Run doctor/],
    ["ERROR: Requested format is not available", "old", /upgrade yt-dlp/],
    ["yt-dlp: error: no such option: --no-js-runtimes", "old", /upgrade yt-dlp/],
    ["WARNING: n challenge solving failed", "old", /upgrade yt-dlp/],
    ["WARNING: YouTube is forcing SABR streaming", "old", /upgrade yt-dlp/],
    ["ERROR: HTTP Error 503: Service Unavailable", "other", /Try again later/],
  ];
  for (const [line, kind, message] of cases) {
    const found = explainFailure([line]);
    assert.equal(found.kind, kind, line);
    assert.match(found.message, message, line);
  }
  assert.equal(explainFailure([]).kind, "other");
  // An ERROR line counts before a warning, whatever the order of the two.
  assert.equal(explainFailure(["WARNING: Private video", "ERROR: HTTP Error 403: Forbidden"]).kind, "refused");
  // And a warning counts when the ERROR line says nothing known.
  const fragment = ["WARNING: Got error: HTTP Error 403: Forbidden", "ERROR: fragment 1 not found, unable to continue"];
  assert.equal(explainFailure(fragment).kind, "refused");
});
