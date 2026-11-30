// Copies the PDF renderer (pdf.js, Apache-2.0) from node_modules into public/vendor/pdfjs,
// so the running application needs no node_modules and makes no network request for it.
// Usage: npm install, then: node tools/vendor-pdfjs.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SRC = path.join(ROOT, 'node_modules', 'pdfjs-dist');
const OUT = path.join(ROOT, 'public', 'vendor', 'pdfjs');

const version = JSON.parse(await fs.readFile(path.join(SRC, 'package.json'), 'utf8')).version;
await fs.rm(OUT, { recursive: true, force: true });
await fs.mkdir(OUT, { recursive: true });
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) await fs.copyFile(path.join(SRC, 'build', file), path.join(OUT, file));
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) await fs.cp(path.join(SRC, dir), path.join(OUT, dir), { recursive: true });
await fs.copyFile(path.join(SRC, 'LICENSE'), path.join(OUT, 'LICENSE'));
await fs.writeFile(path.join(OUT, 'VERSION.txt'), `pdfjs-dist ${version}\nCopied by tools/vendor-pdfjs.mjs. Licence: Apache-2.0 (see LICENSE).\n`);
console.log(`pdf.js ${version} copied to public/vendor/pdfjs`);
