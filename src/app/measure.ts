import type { LevelSummary } from '../core/dsp/meter.ts';
import type { CaptureInfo } from '../core/model.ts';
import { Capture } from './audio/capture.ts';
import { announce, h } from './dom.ts';
import { setMicLive } from './ui.ts';

export interface Timed {
  summary: LevelSummary;
  info: CaptureInfo;
  startedAt: Date;
}

/**
 * Measure for a fixed number of seconds, showing a countdown in `slot`.
 * Resolves with null if the user cancels. The microphone banner is up for
 * exactly as long as the microphone is.
 */
export async function timedMeasurement(
  slot: HTMLElement,
  seconds: number,
  what: string,
  signal: { cancelled: boolean; cancel?: () => void },
): Promise<Timed | null> {
  const capture = await Capture.start();
  setMicLive(`Microphone on. ${what} No audio is being kept.`);
  announce(`Microphone on. Measuring for ${seconds} seconds.`);
  const remaining = h('p', { class: 'timer', role: 'timer' }, String(seconds));
  let cancelled = false;
  const cancel = h('button', { type: 'button' }, 'Cancel');
  slot.replaceChildren(h('p', {}, what), remaining, cancel);
  return new Promise<Timed | null>((resolve, reject) => {
    const stop = (): void => {
      window.clearInterval(timer);
      setMicLive(null);
    };
    const abort = (): void => {
      if (cancelled) return;
      cancelled = true;
      capture.cancel();
      stop();
      slot.replaceChildren();
      resolve(null);
    };
    signal.cancel = abort;
    cancel.addEventListener('click', abort);
    const timer = window.setInterval(() => {
      if (signal.cancelled) {
        abort();
        return;
      }
      const left = Math.ceil(seconds - capture.elapsedSeconds);
      remaining.textContent = String(Math.max(0, left));
      if (left <= 0 && !cancelled) {
        cancelled = true;
        window.clearInterval(timer);
        capture
          .stop()
          .then((result) => {
            stop();
            slot.replaceChildren();
            resolve({ summary: result.summary, info: capture.info, startedAt: result.startedAt });
          })
          .catch((error: unknown) => {
            capture.cancel();
            stop();
            slot.replaceChildren();
            reject(error instanceof Error ? error : new Error(String(error)));
          });
      }
    }, 200);
  });
}
