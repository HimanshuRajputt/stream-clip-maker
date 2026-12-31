/** Runs programs without a shell. A program is always named by its absolute path. */
import { spawn } from "node:child_process";
import { basename, isAbsolute } from "node:path";
import type { Readable } from "node:stream";

export interface RunOptions {
  cwd?: string;
  signal?: AbortSignal;
  onStdoutLine?: (line: string) => void;
  onStderrLine?: (line: string) => void;
}

export interface CaptureOptions {
  cwd?: string;
  signal?: AbortSignal;
}

export class ProcError extends Error {
  code: number | null;
  stderrTail: string[];

  constructor(message: string, code: number | null, stderrTail: string[]) {
    super(message);
    this.name = "ProcError";
    this.code = code;
    this.stderrTail = stderrTail;
  }
}

const TAIL_LINES = 20;
const KILL_AFTER_MS = 5000;
/** How long a stopped program's output is still read, when something it started holds the pipe open. */
const DRAIN_MS = 3000;

function checkCommand(command: string): void {
  // A bare name could be found in the current folder on Windows.
  if (!isAbsolute(command)) throw new Error(`A program must be given by its full path, not "${command}"`);
}

// ffmpeg ends its progress lines with "\r", so that counts as a line break too.
function readLines(stream: Readable, onLine: (line: string) => void): void {
  let rest = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    const lines = (rest + chunk).split(/\r\n|\r|\n/);
    rest = lines.pop() ?? "";
    for (const line of lines) onLine(line);
  });
  stream.on("end", () => {
    if (rest) onLine(rest);
  });
}

/** Resolves on exit code 0. The error holds the last lines of stderr. */
export function run(command: string, args: string[], options: RunOptions = {}): Promise<void> {
  const { cwd, signal, onStdoutLine, onStderrLine } = options;
  const name = basename(command);

  return new Promise((resolve, reject) => {
    checkCommand(command);
    signal?.throwIfAborted();
    const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    const tail: string[] = [];
    let failure: Error | undefined;
    let killTimer: NodeJS.Timeout | undefined;
    let drainTimer: NodeJS.Timeout | undefined;
    let stopped = false;

    // "close" waits for the pipes, and a child of the program can keep them open after it is gone.
    const drain = () => {
      drainTimer ??= setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
      }, DRAIN_MS);
    };
    const abort = () => {
      stopped = true;
      clearTimeout(killTimer);
      child.kill("SIGTERM");
      killTimer = setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS);
      if (child.exitCode !== null || child.signalCode !== null) drain();
    };
    child.on("exit", () => {
      if (stopped) drain();
    });
    signal?.addEventListener("abort", abort, { once: true });

    // A throwing line callback must fail this call, not crash the process.
    const guard = (callback?: (line: string) => void) => (line: string) => {
      if (failure) return;
      try {
        callback?.(line);
      } catch (error) {
        failure = error as Error;
        abort();
      }
    };
    const stderrLine = guard(onStderrLine);
    readLines(child.stdout, guard(onStdoutLine));
    readLines(child.stderr, (line) => {
      if (line.trim()) {
        tail.push(line);
        if (tail.length > TAIL_LINES) tail.shift();
      }
      stderrLine(line);
    });

    child.on("error", (error) => {
      failure ??= new ProcError(`Could not run ${command}: ${error.message}`, null, []);
    });
    child.on("close", (code, killedBy) => {
      clearTimeout(killTimer);
      clearTimeout(drainTimer);
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) return reject(signal.reason);
      if (failure) return reject(failure);
      if (code === 0) return resolve();
      const how = killedBy ? `was killed by ${killedBy}` : `exited with code ${code}`;
      reject(new ProcError([`${name} ${how}`, ...tail].join("\n"), code, tail));
    });
  });
}

/** As `run`, but gives back everything the program wrote: stdout as bytes, stderr as text. */
export function capture(
  command: string,
  args: string[],
  options: CaptureOptions = {},
): Promise<{ stdout: Buffer; stderr: string }> {
  const { cwd, signal } = options;
  return new Promise((resolve, reject) => {
    checkCommand(command);
    signal?.throwIfAborted();
    const child = spawn(command, args, { cwd, signal, stdio: ["ignore", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    let failure: Error | undefined;
    child.on("error", (error) => {
      failure = error;
    });
    child.on("close", (code, killedBy) => {
      if (signal?.aborted) return reject(signal.reason);
      if (failure) return reject(new ProcError(`Could not run ${command}: ${failure.message}`, null, []));
      const stderr = Buffer.concat(err).toString();
      if (code === 0) return resolve({ stdout: Buffer.concat(out), stderr });
      const tail = stderr.split(/\r\n|\r|\n/).filter((line) => line.trim()).slice(-TAIL_LINES);
      const how = killedBy ? `was killed by ${killedBy}` : `exited with code ${code}`;
      reject(new ProcError([`${basename(command)} ${how}`, ...tail].join("\n"), code, tail));
    });
  });
}
