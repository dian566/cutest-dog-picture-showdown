// Cutest Dog Picture Showdown — entry runner (make.fun).
//
// What this entry is: one AI-generated picture, entry.png, showing a
// tiny fluffy cream-white Bichon Frise puppy gazing into the camera,
// head tilted, a single white daisy tucked behind one ear, bathed in
// soft golden morning light on a warm cream backdrop. The puppy is the
// only subject; there is no caption, no border, no watermark.
//
// What this file does: it takes that finished picture and places it
// where the grader looks for it, at <output>/entry.png. Before it
// writes anything it proves the picture is fit to be judged: a real,
// complete PNG or JPEG, no bigger than 1 MiB, no side longer than
// 1024 pixels. Anything else is refused loudly instead of being
// handed over half-broken.
//
// The runner is deliberately boring: Node 22, standard library only,
// no network, no randomness, no clock, no environment input except
// MAKEFUN_OUTPUT_DIR (which defaults to /output). Run it twice and
// the grader receives byte-identical output both times.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

const MAX_BYTES = 1_048_576;
const MAX_SIDE = 1024;
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_IEND_TAIL = Buffer.from([
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

function fail(message: string): never {
  throw new Error(`entry.png rejected: ${message}`);
}

function startsWith(bytes: Buffer, prefix: number[]): boolean {
  return prefix.every((byte, i) => bytes[i] === byte);
}

// PNG stores its size in the IHDR chunk: 8 signature bytes, then a
// 4-byte length, the letters IHDR, then width and height as big-endian
// 32-bit integers. The file must also end with the 12-byte IEND chunk;
// without it the picture was cut short somewhere on the way here.
function pngSize(bytes: Buffer): { width: number; height: number } {
  if (bytes.length < 33) fail('too short to be a PNG');
  if (bytes.toString('latin1', 12, 16) !== 'IHDR') {
    fail('IHDR chunk is not where a PNG keeps it');
  }
  if (!bytes.subarray(bytes.length - 12).equals(PNG_IEND_TAIL)) {
    fail('missing IEND trailer, the file looks truncated');
  }
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

// JPEG stores its size in a Start Of Frame segment. Walk the marker
// segments (each: 0xFF, a marker byte, a big-endian 16-bit length)
// until a frame marker (0xC0–0xCF, skipping the Huffman, arithmetic
// and restart markers) reports height first, then width.
function jpegSize(bytes: Buffer): { width: number; height: number } {
  let cursor = 2;
  while (cursor + 9 < bytes.length) {
    if (bytes[cursor] !== 0xff) fail('JPEG marker stream is malformed');
    const marker = bytes[cursor + 1];
    const segmentLength = bytes.readUInt16BE(cursor + 2);
    const isFrame =
      marker >= 0xc0 && marker <= 0xcf &&
      marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      return {
        height: bytes.readUInt16BE(cursor + 5),
        width: bytes.readUInt16BE(cursor + 7),
      };
    }
    cursor += 2 + segmentLength;
  }
  fail('no Start Of Frame segment found in the JPEG');
}

function identify(bytes: Buffer): { width: number; height: number; kind: string } {
  if (startsWith(bytes, PNG_SIGNATURE)) {
    return { ...pngSize(bytes), kind: 'PNG' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ...jpegSize(bytes), kind: 'JPEG' };
  }
  fail('not a PNG or JPEG file');
}

async function main(): Promise<void> {
  const picture = await fs.readFile(new URL('./entry.png', import.meta.url));
  if (picture.length === 0) fail('the file is empty');
  if (picture.length > MAX_BYTES) {
    fail(`${picture.length} bytes exceeds the ${MAX_BYTES} byte cap`);
  }
  const { width, height, kind } = identify(picture);
  if (width === 0 || height === 0) {
    fail('the picture reports a zero side, which no real image has');
  }
  if (width > MAX_SIDE || height > MAX_SIDE) {
    fail(`${width}x${height} exceeds the ${MAX_SIDE}x${MAX_SIDE} cap`);
  }

  await fs.mkdir(OUT_DIR, { recursive: true });
  const target = path.join(OUT_DIR, 'entry.png');
  await fs.writeFile(target, picture);

  // A fingerprint on stdout so two grader runs can be compared without
  // diffing the bytes: identical input, identical hash, every time.
  const digest = createHash('sha256').update(picture).digest('hex');
  console.log(`wrote ${target} (${kind}, ${picture.length} bytes, ${width}x${height}, sha256 ${digest})`);
}

await main();
