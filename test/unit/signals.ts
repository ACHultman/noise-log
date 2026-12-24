/** Test signals. Everything is generated; there are no audio fixtures in the repo. */

export function sine(freq: number, amplitude: number, seconds: number, rate: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++)
    out[i] = amplitude * Math.sin((2 * Math.PI * freq * i) / rate);
  return out;
}

/** A small deterministic generator, so "noise" is the same on every run. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gaussian white noise with the given RMS. */
export function white(rms: number, seconds: number, rate: number, seed = 1): Float32Array {
  const r = rng(seed);
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i += 2) {
    const u = Math.max(r(), 1e-12);
    const v = r();
    const m = Math.sqrt(-2 * Math.log(u));
    out[i] = rms * m * Math.cos(2 * Math.PI * v);
    if (i + 1 < out.length) out[i + 1] = rms * m * Math.sin(2 * Math.PI * v);
  }
  return out;
}

/** Pink noise: white noise shaped by Paul Kellet's filter, then scaled to the RMS asked for. */
export function pink(rms: number, seconds: number, rate: number, seed = 2): Float32Array {
  const w = white(1, seconds, rate, seed);
  const out = new Float32Array(w.length);
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
  let sum = 0;
  for (let i = 0; i < w.length; i++) {
    const x = w[i] as number;
    b0 = 0.99886 * b0 + x * 0.0555179;
    b1 = 0.99332 * b1 + x * 0.0750759;
    b2 = 0.969 * b2 + x * 0.153852;
    b3 = 0.8665 * b3 + x * 0.3104856;
    b4 = 0.55 * b4 + x * 0.5329522;
    b5 = -0.7616 * b5 - x * 0.016898;
    const y = b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362;
    b6 = x * 0.115926;
    out[i] = y;
    sum += y * y;
  }
  const g = rms / Math.sqrt(sum / w.length);
  for (let i = 0; i < out.length; i++) out[i] = (out[i] as number) * g;
  return out;
}

export function concat(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Feed a signal the way an AudioWorklet does: 128 samples at a time. */
export function feed(meter: { process(b: Float32Array): void }, signal: Float32Array, block = 128) {
  for (let i = 0; i < signal.length; i += block) meter.process(signal.subarray(i, i + block));
}
