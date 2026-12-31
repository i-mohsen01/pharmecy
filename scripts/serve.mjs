import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishFiles, root } from './site.mjs';

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

export async function serve(port = 0) {
  const files = new Set((await publishFiles()).filter(file => file !== '_headers'));
  const headerLines = (await readFile(resolve(root, '_headers'), 'utf8')).split(/\r?\n/).slice(1);
  const headers = Object.fromEntries(headerLines.filter(line => line.includes(':')).map(line => {
    const separator = line.indexOf(':');
    return [line.slice(0, separator).trim(), line.slice(separator + 1).trim()];
  }));
  const server = createServer(async (request, response) => {
    const route = request.url.split('?')[0];
    const file = route === '/' ? 'index.html' : route.slice(1);
    if (!files.has(file)) {
      response.writeHead(404, headers).end();
      return;
    }
    try {
      const body = await readFile(resolve(root, file));
      response.writeHead(200, { ...headers, 'Content-Type': mime[extname(file)] });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch {
      response.writeHead(500, headers).end();
    }
  });
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', done);
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await serve(Number(process.env.PORT ?? 8000));
  console.log(`http://127.0.0.1:${server.address().port}/`);
}
