import './styles.css';
import './report.css';

import { getSettings } from './db.ts';
import { clear } from './dom.ts';
import { applyTheme, errorCard, isCapturing } from './ui.ts';
import { entriesView } from './views/entries.ts';
import { entryView } from './views/entry.ts';
import { logView } from './views/log.ts';
import { manualView } from './views/manual.ts';
import { mapView } from './views/map.ts';
import { reportView } from './views/report.ts';
import { rulesView } from './views/rules.ts';
import { setupView } from './views/setup.ts';
import { shareView } from './views/share.ts';

// Set when the app is built (vite.config.ts). The released build has the literal `false` here,
// so the bundler drops the other branch and the code it would have loaded.
declare const __CROWD_ON__: boolean;

export type Cleanup = () => void;
export type View = (main: HTMLElement, arg: string) => Promise<Cleanup | undefined>;

const ROUTES: { pattern: RegExp; tab: string; title: string; view: View }[] = [
  { pattern: /^\/?$/, tab: 'log', title: 'Log', view: logView },
  { pattern: /^\/entries$/, tab: 'entries', title: 'Entries', view: entriesView },
  { pattern: /^\/entry\/([A-Za-z0-9_-]+)$/, tab: 'entries', title: 'Entry', view: entryView },
  { pattern: /^\/new$/, tab: 'entries', title: 'Add an entry from memory', view: manualView },
  { pattern: /^\/report$/, tab: 'report', title: 'Report', view: reportView },
  // Only a build made with a backend has the sharing screen; the released build keeps the preview.
  __CROWD_ON__
    ? {
        pattern: /^\/share$/,
        tab: 'report',
        title: 'Share entries to the map',
        view: async (main) => (await import('./views/crowd.ts')).crowdView(main),
      }
    : {
        pattern: /^\/share$/,
        tab: 'report',
        title: 'What a shared record would contain',
        view: shareView,
      },
  { pattern: /^\/map$/, tab: 'report', title: 'Shared map', view: mapView },
  { pattern: /^\/rules$/, tab: 'rules', title: 'Rules', view: rulesView },
  { pattern: /^\/setup$/, tab: 'setup', title: 'Setup', view: setupView },
];

let cleanup: Cleanup | undefined;
let current = '';
let generation = 0;

async function route(): Promise<void> {
  const main = document.getElementById('main');
  if (main === null) return;
  const path = location.hash.replace(/^#/, '') || '/';
  if (isCapturing() && path !== current) {
    // The microphone is on. Leaving the screen that shows it would hide what it is doing.
    history.replaceState(null, '', `#${current}`);
    return;
  }
  const match = ROUTES.map((r) => ({ r, m: r.pattern.exec(path) })).find((x) => x.m !== null);
  if (match === undefined) {
    location.hash = '#/';
    return;
  }
  const mine = ++generation;
  cleanup?.();
  cleanup = undefined;
  current = path;
  clear(main);
  document.title = `${match.r.title} · noise-log`;
  document.querySelectorAll<HTMLAnchorElement>('.tabs a').forEach((a) => {
    if (a.dataset['tab'] === match.r.tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  try {
    const result = await match.r.view(main, match.m?.[1] ?? '');
    if (mine === generation) cleanup = result;
    else result?.();
  } catch (error) {
    if (mine === generation) main.append(errorCard(error));
  }
  if (mine === generation) {
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

async function start(): Promise<void> {
  try {
    applyTheme(await getSettings());
  } catch {
    applyTheme({ theme: 'auto' });
  }
  window.addEventListener('hashchange', () => void route());
  await route();
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    try {
      await navigator.serviceWorker.register('./sw.js');
    } catch {
      // Offline use needs the service worker; everything else works without it.
    }
  }
}

void start();
