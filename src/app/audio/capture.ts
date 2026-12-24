import type { LevelSummary, LiveLevel } from '../../core/dsp/meter.ts';
import type { CaptureInfo, ClockCheck } from '../../core/model.ts';
import workletUrl from './meter.worklet.ts?worker&url';

export class CaptureError extends Error {
  override name = 'CaptureError';
}

export const CLIP_MAX_SECONDS = 30;

/** Constraints asked for. What the browser actually did is read back afterwards. */
export const AUDIO_CONSTRAINTS = {
  echoCancellation: false,
  autoGainControl: false,
  noiseSuppression: false,
  voiceIsolation: false,
  channelCount: 1,
} as const;

/** "Chrome 131 on Android" from a user agent string. Unknown ones come back as "Unknown browser". */
export function describeBrowser(ua: string): string {
  const platform = /iPhone|iPod/.test(ua)
    ? 'iPhone'
    : ua.includes('iPad')
      ? 'iPad'
      : ua.includes('Android')
        ? 'Android'
        : /Macintosh|Mac OS X/.test(ua)
          ? 'macOS'
          : ua.includes('Windows')
            ? 'Windows'
            : /Linux|X11|CrOS/.test(ua)
              ? 'Linux'
              : 'unknown platform';
  const find = (re: RegExp, name: string): string | null => {
    const m = re.exec(ua);
    return m === null ? null : `${name} ${m[1] as string}`;
  };
  const browser =
    find(/(?:Firefox|FxiOS)\/(\d+)/, 'Firefox') ??
    find(/(?:Edg|EdgA|EdgiOS)\/(\d+)/, 'Edge') ??
    find(/SamsungBrowser\/(\d+)/, 'Samsung Internet') ??
    find(/(?:Chrome|CriOS)\/(\d+)/, 'Chrome') ??
    (ua.includes('Safari/') ? find(/Version\/(\d+)/, 'Safari') : null) ??
    'Unknown browser';
  return `${browser} on ${platform}`;
}

function readSettings(track: MediaStreamTrack, sampleRate: number): CaptureInfo {
  const s = track.getSettings() as MediaTrackSettings & { voiceIsolation?: boolean };
  const flag = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
  return {
    sampleRate,
    autoGainControl: flag(s.autoGainControl),
    noiseSuppression: flag(s.noiseSuppression),
    echoCancellation: flag(s.echoCancellation),
    voiceIsolation: flag(s.voiceIsolation),
    channelCount: typeof s.channelCount === 'number' ? s.channelCount : null,
    deviceLabel: track.label.slice(0, 200),
    browser: describeBrowser(navigator.userAgent),
  };
}

function explain(error: unknown): CaptureError {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return new CaptureError(
      "The microphone was not allowed. Allow it for this site in the browser's settings, then try again. You can still add an entry by hand.",
    );
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return new CaptureError(
      'No microphone was found on this device. You can still add an entry by hand.',
    );
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return new CaptureError(
      'The microphone is in use by something else, or the system refused it. Close other apps using it and try again.',
    );
  }
  return new CaptureError(
    `The microphone could not be started${error instanceof Error ? `: ${error.message}` : ''}. You can still add an entry by hand.`,
  );
}

export interface ClipResult {
  data: ArrayBuffer;
  mime: string;
  seconds: number;
  offsetSeconds: number;
}

export interface CaptureResult {
  summary: LevelSummary;
  wallSeconds: number;
  startedAt: Date;
  endedAt: Date;
  clip: ClipResult | null;
  /** Times the page went to the background or the track was muted while capturing. */
  interruptions: number;
}

function clipMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  // MP4/AAC first: it is the one format here that the BC Residential Tenancy
  // Branch lists as accepted for audio evidence (Policy Guideline 42).
  for (const type of [
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/webm',
  ]) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return null;
}

export const clipsSupported = (): boolean => clipMime() !== null;

/**
 * Compare the device clock with the Date header of this site's own server.
 * Same origin, no third party. Returns null offline or if the header is missing.
 */
export async function checkClock(): Promise<ClockCheck | null> {
  // Offline there is nothing to compare with. The entry says the clock was not checked.
  if (!navigator.onLine) return null;
  try {
    const before = Date.now();
    const response = await fetch(`./build.json?clock=${before}`, {
      method: 'HEAD',
      cache: 'no-store',
    });
    const after = Date.now();
    const header = response.headers.get('date');
    if (!response.ok || header === null || after - before > 4000) return null;
    const age = Number(response.headers.get('age') ?? '0');
    // The header is cut to the whole second, so on average it is half a second behind.
    const server = Date.parse(header) + (Number.isFinite(age) ? age * 1000 : 0) + 500;
    if (Number.isNaN(server)) return null;
    return {
      skewMs: Math.round((before + after) / 2 - server),
      atUtc: new Date(after).toISOString(),
    };
  } catch {
    return null;
  }
}

export class Capture {
  readonly info: CaptureInfo;
  readonly startedAt: Date;
  onLive: ((live: LiveLevel) => void) | null = null;
  onClipEnd: (() => void) | null = null;
  /** Called when the capture is interrupted or resumes. */
  onInterruption: ((message: string | null) => void) | null = null;

  private readonly startedPerf = performance.now();
  private interruptions = 0;
  private recorder: MediaRecorder | null = null;
  private clipChunks: Blob[] = [];
  private clipStartPerf = 0;
  private clipEndPerf = 0;
  private clipTimer = 0;
  private clipStopped: Promise<void> | null = null;
  private wakeLock: WakeLockSentinel | null = null;
  private stopped = false;
  private readonly cleanup: (() => void)[] = [];

  private constructor(
    private readonly stream: MediaStream,
    private readonly context: AudioContext,
    private readonly node: AudioWorkletNode,
    info: CaptureInfo,
  ) {
    this.info = info;
    this.startedAt = new Date();
    node.port.onmessage = (event: MessageEvent<{ type: string; live?: LiveLevel }>) => {
      if (event.data.type === 'live' && event.data.live !== undefined)
        this.onLive?.(event.data.live);
    };
    const track = stream.getAudioTracks()[0];
    const interrupted = (message: string) => () => {
      this.interruptions++;
      this.onInterruption?.(message);
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        interrupted('The app went to the background. The browser may pause the microphone.')();
      } else {
        this.onInterruption?.(null);
        void this.context.resume().catch(() => undefined);
        void this.acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanup.push(() => {
      document.removeEventListener('visibilitychange', onVisibility);
    });
    if (track !== undefined) {
      track.onmute = interrupted('The system muted the microphone.');
      track.onunmute = () => this.onInterruption?.(null);
      track.onended = interrupted('The microphone stopped. Something else may have taken it.');
    }
    void this.acquireWakeLock();
  }

  static async start(): Promise<Capture> {
    // Checked first: an insecure page has no mediaDevices at all.
    if (
      !window.isSecureContext ||
      (navigator.mediaDevices as MediaDevices | undefined) === undefined
    ) {
      throw new CaptureError(
        'This browser does not give web pages a microphone here. The page must be loaded over https.',
      );
    }
    if (typeof AudioWorkletNode === 'undefined') {
      throw new CaptureError(
        'This browser is too old to measure sound (it has no AudioWorklet). You can still add entries by hand.',
      );
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: AUDIO_CONSTRAINTS,
        video: false,
      });
    } catch (error) {
      throw explain(error);
    }
    const track = stream.getAudioTracks()[0];
    let context: AudioContext | null = null;
    try {
      if (track === undefined) throw new CaptureError('The browser returned no audio track.');
      context = new AudioContext({ latencyHint: 'playback' });
      await context.audioWorklet.addModule(workletUrl);
      const source = context.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(context, 'noise-log-meter', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
      });
      // Some browsers only run a node that leads to the output. The gain is
      // zero, so nothing is ever played.
      const silent = context.createGain();
      silent.gain.value = 0;
      source.connect(node).connect(silent).connect(context.destination);
      if (context.state !== 'running') await context.resume();
      return new Capture(stream, context, node, readSettings(track, context.sampleRate));
    } catch (error) {
      stream.getTracks().forEach((t) => {
        t.stop();
      });
      void context?.close().catch(() => undefined);
      throw error instanceof CaptureError ? error : explain(error);
    }
  }

  get elapsedSeconds(): number {
    return (performance.now() - this.startedPerf) / 1000;
  }

  get clipSeconds(): number | null {
    if (this.recorder === null) return null;
    return (performance.now() - this.clipStartPerf) / 1000;
  }

  get hasClip(): boolean {
    return this.clipChunks.length > 0 || this.recorder !== null;
  }

  private async acquireWakeLock(): Promise<void> {
    if (this.stopped || !('wakeLock' in navigator)) return;
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
    } catch {
      // Refused on low battery or in the background. The capture still runs while the screen is on.
    }
  }

  /** Start keeping audio. One clip per incident, at most CLIP_MAX_SECONDS. */
  startClip(): void {
    const mime = clipMime();
    if (mime === null || this.recorder !== null || this.clipChunks.length > 0 || this.stopped)
      return;
    const recorder = new MediaRecorder(this.stream, { mimeType: mime, audioBitsPerSecond: 64_000 });
    this.recorder = recorder;
    this.clipStartPerf = performance.now();
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.clipChunks.push(event.data);
    };
    this.clipStopped = new Promise((resolve) => {
      recorder.onstop = () => {
        this.clipEndPerf = performance.now();
        window.clearTimeout(this.clipTimer);
        this.recorder = null;
        this.onClipEnd?.();
        resolve();
      };
      recorder.onerror = () => {
        resolve();
      };
    });
    recorder.start(1000);
    this.clipTimer = window.setTimeout(() => {
      void this.stopClip();
    }, CLIP_MAX_SECONDS * 1000);
  }

  async stopClip(): Promise<void> {
    if (this.recorder !== null && this.recorder.state !== 'inactive') this.recorder.stop();
    await this.clipStopped;
  }

  /** Throw away the clip recorded so far. */
  async discardClip(): Promise<void> {
    await this.stopClip();
    this.clipChunks = [];
  }

  private release(): void {
    this.stopped = true;
    window.clearTimeout(this.clipTimer);
    this.cleanup.forEach((fn) => {
      fn();
    });
    this.stream.getTracks().forEach((t) => {
      t.onmute = null;
      t.onunmute = null;
      t.onended = null;
      t.stop();
    });
    void this.wakeLock?.release().catch(() => undefined);
    void this.context.close().catch(() => undefined);
  }

  async stop(): Promise<CaptureResult> {
    if (this.stopped) throw new CaptureError('This capture has already stopped.');
    const endedAt = new Date();
    const wallSeconds = this.elapsedSeconds;
    await this.stopClip();
    const summary = await new Promise<LevelSummary>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        reject(
          new CaptureError('The measurement did not finish. The browser may have paused audio.'),
        );
      }, 3000);
      this.node.port.onmessage = (
        event: MessageEvent<{ type: string; summary?: LevelSummary }>,
      ) => {
        if (event.data.type === 'summary' && event.data.summary !== undefined) {
          window.clearTimeout(timer);
          resolve(event.data.summary);
        }
      };
      this.node.port.postMessage({ type: 'stop' });
    }).finally(() => {
      this.release();
    });
    let clip: ClipResult | null = null;
    if (this.clipChunks.length > 0) {
      const blob = new Blob(this.clipChunks, { type: this.clipChunks[0]?.type ?? 'audio/webm' });
      clip = {
        data: await blob.arrayBuffer(),
        mime: blob.type.split(';')[0] ?? 'audio/webm',
        seconds: Math.round(((this.clipEndPerf - this.clipStartPerf) / 1000) * 10) / 10,
        offsetSeconds: Math.round(((this.clipStartPerf - this.startedPerf) / 1000) * 10) / 10,
      };
    }
    return {
      summary,
      wallSeconds,
      startedAt: this.startedAt,
      endedAt,
      clip,
      interruptions: this.interruptions,
    };
  }

  /** Stop without a result. Nothing is kept. */
  cancel(): void {
    if (this.stopped) return;
    if (this.recorder !== null && this.recorder.state !== 'inactive') this.recorder.stop();
    this.clipChunks = [];
    this.release();
  }
}
