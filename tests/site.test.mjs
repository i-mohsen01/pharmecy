import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { getSchema, publishFiles, root, syncMetadata } from '../scripts/site.mjs';
import { serve } from '../scripts/serve.mjs';

const html = await readFile(resolve(root, 'index.html'), 'utf8');

test('visible hours and FAQ match the published structured data', () => {
  assert.equal(syncMetadata(html), html);
  const business = JSON.parse(getSchema(html, 'business-schema')[2]);
  assert.equal(business.openingHoursSpecification.flatMap(row => row.dayOfWeek).length, 7);
  assert.equal(new Set(business.openingHoursSpecification.flatMap(row => row.dayOfWeek)).size, 7);
  assert.equal(JSON.parse(getSchema(html, 'faq-schema')[2]).mainEntity.length, 5);
});

test('local references are valid and production assets are all used', async () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id);
  assert.equal(ids.length, new Set(ids).size);
  for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(target), target);
  const files = await publishFiles();
  for (const file of files) {
    assert.ok((await stat(resolve(root, file))).isFile());
    if (file.startsWith('assets/')) assert.ok(html.includes(file), file);
  }
  for (const [file] of html.matchAll(/assets\/[\w.-]+/g)) {
    assert.ok(files.includes(file), file);
  }
});

test('public URLs and contact numbers are consistent', () => {
  const business = JSON.parse(getSchema(html, 'business-schema')[2]);
  const phone = business.telephone.slice(1);
  for (const [, number] of html.matchAll(/href="tel:(\d+)"/g)) assert.equal('98' + number.slice(1), phone);
  for (const [, url] of html.matchAll(/href="(https:\/\/wa\.me\/[^"]+)"/g)) {
    assert.equal(url, 'https://wa.me/' + phone);
  }
  for (const [, url] of html.matchAll(/(?:og|twitter):image" content="([^"]+)"/g)) {
    assert.equal(new URL(url).origin, new URL(business.url).origin);
  }
  assert.doesNotMatch(html, /\bon[a-z]+="|\sstyle="/i);
  assert.match(html, /integrity="sha512-[^"]+" crossorigin="anonymous"/);
});

test('preview host serves security headers and only public files', async t => {
  const server = await serve();
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const page = await fetch(origin);
  assert.equal(page.status, 200);
  const policy = page.headers.get('content-security-policy');
  assert.match(policy, /form-action 'none'/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /font-src 'self'/);
  assert.doesNotMatch(policy, /unsafe-inline/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(await page.text(), html);
  const font = await fetch(origin + '/assets/Vazirmatn-Variable.woff2');
  assert.equal(font.status, 200);
  assert.equal(font.headers.get('content-type'), 'font/woff2');
  assert.equal(Buffer.from(await font.arrayBuffer()).toString('ascii', 0, 4), 'wOF2');
  for (const path of ['/source-assets/logo.png', '/.git/config', '/package.json']) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 404);
    await response.body.cancel();
  }
});
