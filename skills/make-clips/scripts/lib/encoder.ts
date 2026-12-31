/** Which H.264 encoder to use. */
import { capture } from "./proc.ts";

export type EncoderName = "h264_videotoolbox" | "libx264";

/** `ultrafast` must never be used: it writes another H.264 profile. */
const ARGS: Record<EncoderName, readonly string[]> = {
  h264_videotoolbox: ["-c:v", "h264_videotoolbox", "-b:v", "12M", "-profile:v", "high", "-fps_mode", "passthrough"],
  libx264: [
    ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-maxrate", "16M", "-bufsize", "32M"],
    ...["-profile:v", "high", "-pix_fmt", "yuv420p", "-fps_mode", "passthrough"],
  ],
};

/** The video output arguments for one encoder. */
export const encoderArgs = (name: EncoderName): string[] => [...ARGS[name]];

/** The encoder named in such arguments. */
export const encoderName = (args: string[]): EncoderName => args[args.indexOf("-c:v") + 1] as EncoderName;

/** Encodes 0.2 s at the size of a clip. */
async function works(ffmpeg: string, name: EncoderName): Promise<Error | null> {
  try {
    await capture(ffmpeg, [
      ...["-hide_banner", "-nostdin", "-v", "error"],
      ...["-f", "lavfi", "-i", "color=c=black:s=1080x1920:r=60:d=0.2,format=yuv420p"],
      ...ARGS[name],
      ...["-f", "null", "-"],
    ]);
    return null;
  } catch (error) {
    return error as Error;
  }
}

/**
 * The video output arguments for the best encoder that really works here. CLIPMAKER_ENCODER forces
 * one without a test.
 */
export async function pickEncoder(
  ffmpeg: string,
  options: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {},
): Promise<string[]> {
  const { env = process.env, platform = process.platform } = options;
  const forced = env.CLIPMAKER_ENCODER;
  if (forced) {
    if (!Object.hasOwn(ARGS, forced)) {
      throw new Error(`CLIPMAKER_ENCODER must be ${Object.keys(ARGS).join(" or ")}, not "${forced}"`);
    }
    return encoderArgs(forced as EncoderName);
  }
  const names: EncoderName[] = platform === "darwin" ? ["h264_videotoolbox", "libx264"] : ["libx264"];
  let failure: Error | null = null;
  for (const name of names) {
    failure = await works(ffmpeg, name);
    if (!failure) return encoderArgs(name);
  }
  throw new Error(`This ffmpeg cannot make H.264 video.\n${failure?.message}`);
}
