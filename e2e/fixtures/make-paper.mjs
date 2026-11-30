// Renders e2e/fixtures/mini-paper.html to mini-paper.pdf with the installed Chrome.
// The PDF is checked in, because printing embeds a timestamp and so changes the file digest on every run.
// Regenerate only when the HTML changes, and then update the digest wherever tests refer to it.
// Usage: node e2e/fixtures/make-paper.mjs
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bounce = process.argv.includes('--bounce');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
await page.goto(pathToFileURL(path.join(here, bounce ? 'bounce.html' : 'mini-paper.html')).href);
await page.pdf({ path: path.join(here, bounce ? '../../samples/bounce-note.pdf' : 'mini-paper.pdf'), format: 'A4', preferCSSPageSize: bounce, printBackground: true });
await browser.close();
console.log(bounce ? 'Wrote samples/bounce-note.pdf' : 'Wrote e2e/fixtures/mini-paper.pdf');
