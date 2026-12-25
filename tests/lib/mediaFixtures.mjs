import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

// 1x1 transparent PNG (67 bytes)
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function createSilentWavBuffer(durationSec = 1, sampleRate = 8000) {
  const numSamples = durationSec * sampleRate;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

export async function generateCloudinaryTestFixtures(dir) {
  await fs.mkdir(dir, { recursive: true });

  const pngPath = path.join(dir, 'sample.png');
  const wavPath = path.join(dir, 'sample.wav');
  const mp3Path = path.join(dir, 'sample.mp3');
  const mp4Path = path.join(dir, 'sample.mp4');
  const badSigPngPath = path.join(dir, 'fake_signature.png');
  const oversizedPngPath = path.join(dir, 'oversized.png');

  const pngBuffer = Buffer.from(TINY_PNG_BASE64, 'base64');
  await fs.writeFile(pngPath, pngBuffer);
  await fs.writeFile(wavPath, createSilentWavBuffer(1, 8000));

  // Real valid MP3 & MP4 generated locally via ffmpeg (< 15 KB each)
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=22050:cl=mono',
      '-t',
      '1',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '32k',
      mp3Path,
    ],
    { stdio: 'pipe' },
  );

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x1e2436:s=160x160:r=10:d=1',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      mp4Path,
    ],
    { stdio: 'pipe' },
  );

  await fs.writeFile(badSigPngPath, Buffer.from('this-is-plain-text-not-a-png', 'utf8'));

  // 11 MB valid PNG signature sparse/zero-padded buffer to trigger >10 MB image cap
  const oversizedBuf = Buffer.concat([pngBuffer, Buffer.alloc(11 * 1024 * 1024, 0)]);
  await fs.writeFile(oversizedPngPath, oversizedBuf);

  return {
    pngPath,
    wavPath,
    mp3Path,
    mp4Path,
    badSigPngPath,
    oversizedPngPath,
  };
}
