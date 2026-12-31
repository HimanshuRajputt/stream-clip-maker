import { readFileSync, writeFileSync } from "node:fs";

export const SAMPLE_RATE = 16000;

/** `fmt` is the start of the format chunk. */
function checkFormat(fmt: Buffer, file: string): void {
  const [format, channels, rate, bits] = [0, 2, 4, 14].map((offset) => fmt.readUInt16LE(offset));
  if (format !== 1 || channels !== 1 || rate !== SAMPLE_RATE || bits !== 16) {
    throw new Error(`Expected 16 kHz mono 16-bit PCM: ${file}`);
  }
}

/** Reads the samples of a 16 kHz mono s16le wav. */
export function readWav(file: string): Int16Array {
  const data = readFileSync(file);
  if (data.toString("latin1", 0, 4) !== "RIFF" || data.toString("latin1", 8, 12) !== "WAVE") {
    throw new Error(`Not a wav file: ${file}`);
  }
  for (let at = 12; at + 8 <= data.length; ) {
    const id = data.toString("latin1", at, at + 4);
    const size = data.readUInt32LE(at + 4);
    if (id === "fmt ") checkFormat(data.subarray(at + 8, at + 24), file);
    if (id === "data") {
      const bytes = new Uint8Array(data.subarray(at + 8, at + 8 + size));
      return new Int16Array(bytes.buffer, 0, bytes.length >> 1);
    }
    at += 8 + size + (size % 2);
  }
  throw new Error(`No audio data in ${file}`);
}

/** A whole 16 kHz mono s16le wav file of these samples. */
export function wavBytes(samples: Int16Array): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)]);
}

export function writeWav(file: string, samples: Int16Array): void {
  writeFileSync(file, wavBytes(samples));
}

/** Loudness in dB below full scale between two times. Silence is -100. */
export function rmsDb(samples: Int16Array, t0 = 0, t1 = samples.length / SAMPLE_RATE): number {
  const from = Math.max(0, Math.round(t0 * SAMPLE_RATE));
  const to = Math.min(samples.length, Math.round(t1 * SAMPLE_RATE));
  let sum = 0;
  for (let i = from; i < to; i++) sum += (samples[i]! / 32768) ** 2;
  return sum > 0 ? Math.max(-100, 10 * Math.log10(sum / (to - from))) : -100;
}
