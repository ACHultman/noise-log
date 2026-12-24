import { mkdirSync, writeFileSync } from 'node:fs';

/** Writes the WAV file Chromium's fake microphone plays: 1 kHz, amplitude 0.1, 48 kHz mono, 10 s. */
export default function globalSetup(): void {
  const rate = 48000;
  const seconds = 10;
  const n = rate * seconds;
  const buffer = Buffer.alloc(44 + n * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + n * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    buffer.writeInt16LE(
      Math.round(0.1 * 32767 * Math.sin((2 * Math.PI * 1000 * i) / rate)),
      44 + i * 2,
    );
  }
  mkdirSync(new URL('../../test-results/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../../test-results/tone-1k.wav', import.meta.url), buffer);
}
