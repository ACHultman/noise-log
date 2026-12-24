// Checks a deployed copy of the site. BASE_URL is the site; EXPECT_COMMIT, if
// set, is the commit it has to be. Run: BASE_URL=https://achultman.github.io/noise-log/ node scripts/check-deployed.mjs
import { setTimeout as sleep } from 'node:timers/promises';

const base = new URL(process.env.BASE_URL ?? 'https://achultman.github.io/noise-log/');
if (!base.pathname.endsWith('/')) base.pathname += '/';
const expectCommit = process.env.EXPECT_COMMIT;
const problems = [];
const say = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) problems.push(what);
};

async function get(path) {
  const url = new URL(path, base);
  const response = await fetch(url, { cache: 'no-store' });
  return { url, response, body: response.ok ? await response.text() : '' };
}

// Pages can take a minute to serve a new deployment. Wait for the commit, then check everything once.
let build = null;
for (let attempt = 0; attempt < 30; attempt++) {
  const { response, body } = await get(`build.json?check=${Date.now()}`);
  if (response.ok) {
    build = JSON.parse(body);
    if (expectCommit === undefined || build.commit === expectCommit) break;
  }
  await sleep(10_000);
}
say(
  build !== null && build.name === 'noise-log',
  `build.json names noise-log (version ${build?.version}, commit ${build?.commit})`,
);
if (expectCommit !== undefined)
  say(build?.commit === expectCommit, `the deployed commit is ${expectCommit}`);

const index = await get('');
say(index.response.ok, `${index.url} answers ${index.response.status}`);
say(/^https:$/.test(base.protocol) || base.hostname === 'localhost', 'served over https');
const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(index.body)?.[1] ?? '';
say(
  csp.includes("default-src 'none'") &&
    csp.includes("script-src 'self'") &&
    csp.includes("connect-src 'self'"),
  'the Content Security Policy is the strict one',
);
say(
  !/unsafe-inline|unsafe-eval|https?:/.test(csp),
  'the policy allows no inline code and no other origin',
);
say(!/<script(?![^>]*\bsrc=)[^>]*>/.test(index.body), 'no inline script');
const external = [...index.body.matchAll(/(?:src|href)="(https?:\/\/[^"]+)"/g)].map((m) => m[1]);
say(
  external.length === 0,
  `no script, style or image from another origin${external.length > 0 ? `: ${external.join(', ')}` : ''}`,
);

const assets = [...index.body.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1]);
say(
  assets.some((a) => a.endsWith('.js')) && assets.some((a) => a.endsWith('.css')),
  `index.html links ${assets.length} local files`,
);
for (const asset of assets) {
  const { response } = await get(asset);
  say(response.ok, `${asset} answers ${response.status}`);
}

const manifest = await get('manifest.webmanifest');
let parsed = null;
try {
  parsed = JSON.parse(manifest.body);
} catch {
  // reported below
}
say(
  parsed?.display === 'standalone' && Array.isArray(parsed?.icons),
  'the manifest parses and asks for standalone display',
);
for (const icon of parsed?.icons ?? []) {
  const { response } = await get(icon.src);
  say(response.ok, `icon ${icon.src} answers ${response.status}`);
}

const sw = await get('sw.js');
say(sw.response.ok && sw.body.includes("const CACHE = 'noise-log-"), 'the service worker is there');
const listed = JSON.parse(/const FILES = (\[[^\]]*\]);/.exec(sw.body)?.[1] ?? '[]');
say(listed.length > 5, `the service worker precaches ${listed.length} files`);
for (const file of listed) {
  const { response } = await get(file);
  say(response.ok, `precached ${file} answers ${response.status}`);
}
const worklet = listed.find((f) => f.includes('meter.worklet'));
say(worklet !== undefined, 'the audio worklet is a separate file, as the policy requires');

if (problems.length > 0) {
  console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'} with ${base}`);
  process.exitCode = 1;
} else {
  console.log(`\n${base} is as built.`);
}
