import { type Settings, type Theme } from './db.ts';
import { announce, h } from './dom.ts';

declare const __APP_VERSION__: string;
declare const __COMMIT__: string;
export const APP_VERSION: string = __APP_VERSION__;
export const COMMIT: string = __COMMIT__;

export function uuid(): string {
  return crypto.randomUUID();
}

/** Minutes east of UTC for a moment, on this device. */
export function offsetMinutesAt(date: Date): number {
  return -date.getTimezoneOffset();
}

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Dark at night whatever the system says: this gets opened in bed. */
export function resolveTheme(theme: Theme, now = new Date()): 'dark' | 'light' {
  if (theme !== 'auto') return theme;
  const hour = now.getHours();
  if (hour >= 20 || hour < 8) return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function applyTheme(settings: Pick<Settings, 'theme'>): void {
  const theme = resolveTheme(settings.theme);
  document.documentElement.dataset['theme'] = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#0f1217' : '#f6f5f1');
}

let capturing = false;

export const isCapturing = (): boolean => capturing;

/**
 * The one place the microphone indicator is switched. Whenever the mic is
 * live there is a banner pinned to the top of the screen saying so, and what
 * is being done with the sound.
 */
export function setMicLive(message: string | null): void {
  const banner = document.getElementById('mic-banner');
  const state = document.getElementById('mic-state');
  const was = capturing;
  capturing = message !== null;
  document.body.classList.toggle('capturing', capturing);
  if (banner !== null) {
    banner.hidden = !capturing;
    if (banner.textContent !== (message ?? '')) banner.textContent = message ?? '';
  }
  if (state !== null) state.textContent = capturing ? 'Microphone ON' : 'Microphone off';
  if (was && !capturing) announce('Microphone off.');
}

export function confirmDialog(
  title: string,
  body: string,
  confirmLabel: string,
  danger = true,
): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = h(
      'dialog',
      { 'aria-labelledby': 'confirm-title' },
      h('h2', { id: 'confirm-title' }, title),
      h('p', {}, body),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            type: 'button',
            value: 'cancel',
            onclick: () => {
              dialog.close('cancel');
            },
          },
          'Cancel',
        ),
        h(
          'button',
          {
            type: 'button',
            class: danger ? 'danger' : 'primary',
            onclick: () => {
              dialog.close('ok');
            },
          },
          confirmLabel,
        ),
      ),
    );
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'ok');
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

let chipGroup = 0;

/** A set of large radio buttons or checkboxes that look like chips. */
export function chips<T extends string>(options: {
  legend: string;
  hint?: string;
  choices: readonly (readonly [T, string])[];
  selected: readonly T[];
  multiple?: boolean;
  onChange: (selected: T[]) => void;
}): HTMLFieldSetElement {
  const name = `chips-${++chipGroup}`;
  const inputs: HTMLInputElement[] = [];
  const set = h('div', { class: 'chips' });
  for (const [value, label] of options.choices) {
    const input = h('input', {
      type: options.multiple === true ? 'checkbox' : 'radio',
      name,
      value,
      checked: options.selected.includes(value),
      onchange: () => {
        options.onChange(inputs.filter((i) => i.checked).map((i) => i.value as T));
      },
    });
    inputs.push(input);
    set.append(h('label', {}, input, label));
  }
  return h(
    'fieldset',
    {},
    h(
      'legend',
      {},
      options.legend,
      options.hint === undefined ? null : h('span', { class: 'hint' }, options.hint),
    ),
    set,
  );
}

export function field(label: string, control: HTMLElement, hint?: string): HTMLLabelElement {
  return h(
    'label',
    { class: 'field' },
    h('span', {}, label, hint === undefined ? null : h('span', { class: 'hint' }, hint)),
    control,
  );
}

export function bytes(n: number | null): string {
  if (n === null) return 'unknown';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

export const signed = (n: number): string =>
  n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : '0';

export function errorCard(error: unknown): HTMLElement {
  const message = error instanceof Error ? error.message : String(error);
  return h('div', { class: 'card notice bad', role: 'alert' }, h('p', { class: 'error' }, message));
}

/** mm:ss or h:mm:ss */
export function stopwatch(seconds: number): string {
  const s = Math.floor(seconds);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const h_ = Math.floor(s / 3600);
  return h_ > 0
    ? `${h_}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
    : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}
