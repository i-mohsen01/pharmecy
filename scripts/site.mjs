import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));

export function getSchema(html, id) {
  const block = html.match(new RegExp(`(<script type="application/ld\\+json" id="${id}">)([\\s\\S]*?)(</script>)`));
  if (!block) throw new Error(`Missing schema block: ${id}`);
  return block;
}

function plainText(markup) {
  return markup.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

export function syncMetadata(html) {
  const faq = [...html.matchAll(/<details\b[^>]*class="faq-item[^"]*"[^>]*>([\s\S]*?)<\/details>/g)].map(([, item]) => ({
    '@type': 'Question',
    name: plainText(item.match(/<summary[^>]*>([\s\S]*?)<\/summary>/)[1]),
    acceptedAnswer: {
      '@type': 'Answer',
      text: plainText(item.match(/class="faq-answer-inner">([\s\S]*?)<\/div>/)[1])
    }
  }));
  const hours = [...html.matchAll(/data-days="([^"]+)"[^>]*>([\s\S]*?)<\/div>/g)].map(([, days, row]) => {
    const [opens, closes] = [...row.matchAll(/<time datetime="([^"]+)"/g)].map(match => match[1]);
    if (!opens || !closes) throw new Error(`Missing times for ${days}`);
    return { '@type': 'OpeningHoursSpecification', dayOfWeek: days.split(' '), opens, closes };
  });
  if (faq.length === 0 || hours.length === 0) throw new Error('Missing visible FAQ or business hours');

  const business = JSON.parse(getSchema(html, 'business-schema')[2]);
  const url = html.match(/<link rel="canonical" href="([^"]+)">/)[1];
  const tel = html.match(/href="tel:(\d+)"/)[1];
  business.url = url;
  business.telephone = '+98' + tel.slice(1);
  business.openingHoursSpecification = hours;

  function withSchema(source, id, object) {
    const [block, start, , end] = getSchema(source, id);
    const encoded = JSON.stringify(object, null, 2).replaceAll('<', '\\u003c');
    return source.replace(block, () => start + '\n' +
      encoded.split('\n').map(line => '  ' + line).join('\n') + '\n  ' + end);
  }
  const updated = withSchema(html, 'business-schema', business);
  return withSchema(updated, 'faq-schema', {
    '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq
  });
}

export async function publishFiles() {
  const assets = await readdir(resolve(root, 'assets'));
  return ['index.html', 'style.css', 'app.js', '_headers', 'licenses/Vazirmatn-OFL.txt',
    ...assets.map(name => 'assets/' + name)];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = resolve(root, 'index.html');
  const current = await readFile(path, 'utf8');
  const synced = syncMetadata(current);
  if (process.argv.includes('--write')) {
    await writeFile(path, synced);
  } else if (process.argv.includes('--build')) {
    await mkdir(resolve(root, 'dist/assets'), { recursive: true });
    for (const file of await publishFiles()) {
      if (file === 'index.html') await writeFile(resolve(root, 'dist', file), synced);
      else await cp(resolve(root, file), resolve(root, 'dist', file));
    }
    console.log('Site ready in dist/');
  }
}
