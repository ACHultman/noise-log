// A static file server for the browser tests of the build that has a backend
// origin (dist-crowd). `vite preview` cannot be used for it, because Vite allows
// one preview per project and the ordinary build already has it.
// Run: node scripts/serve-static.mjs <directory> <port>
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const [directory, port] = process.argv.slice(2);
if (directory === undefined || port === undefined) {
  console.error('usage: node scripts/serve-static.mjs <directory> <port>');
  process.exit(2);
}
const root = resolve(directory);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  const file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path));
  if (file !== root && !file.startsWith(root + sep)) {
    response.writeHead(403).end();
    return;
  }
  readFile(file).then(
    (body) => {
      response.writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    },
    () => {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    },
  );
}).listen(Number(port), 'localhost', () => {
  console.log(`serving ${root} at http://localhost:${port}/`);
});
