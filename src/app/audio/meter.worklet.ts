import { LevelMeter } from '../../core/dsp/meter.ts';

// The AudioWorklet global scope is not in TypeScript's DOM library.
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

export interface MeterRequest {
  type: 'stop';
}

/**
 * Runs the meter on the audio thread. It posts a live reading ten times a
 * second and the full summary when asked to stop. Samples never leave this
 * scope: what is posted is numbers about them.
 */
class MeterProcessor extends AudioWorkletProcessor {
  private readonly meter = new LevelMeter(sampleRate);
  private readonly every = Math.round(sampleRate / 10);
  private since = 0;
  private done = false;

  constructor() {
    super();
    this.port.onmessage = () => {
      // The only message there is means stop.
      if (!this.done) {
        this.done = true;
        this.port.postMessage({ type: 'summary', summary: this.meter.summary() });
      }
    };
  }

  process(inputs: Float32Array[][]): boolean {
    if (this.done) return false;
    const channel = inputs[0]?.[0];
    // No channel means nothing is connected yet, or the source has ended.
    if (channel === undefined) return true;
    this.meter.process(channel);
    this.since += channel.length;
    if (this.since >= this.every) {
      this.since = 0;
      this.port.postMessage({ type: 'live', live: this.meter.live() });
    }
    return true;
  }
}

registerProcessor('noise-log-meter', MeterProcessor);
