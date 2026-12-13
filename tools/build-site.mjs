// Build the public app from redistributable files. PDFs opened by readers stay in their browsers.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listMachines, loadMachine } from '../server/machine-route.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(process.argv[2] || path.join(root, 'dist'));
const copy = (source, target) => cp(path.join(root, source), path.join(out, target), { recursive: true });
const json = (name, value) => writeFile(path.join(out, name), JSON.stringify(value) + '\n');
await mkdir(out, { recursive: true });
await copy('public', '.');
const shell = await readFile(path.join(root, 'public/index.html'), 'utf8');
await writeFile(path.join(out, 'app.html'), shell.replace('<head>', '<head>\n  <meta name="living-paper-host" content="static">'));
await copy('site', '.');
await copy('examples/auckland-2040/src/model.mjs', 'harbour-model.mjs');
await copy('examples/auckland-2040/Auckland2040.html', 'auckland.html');
await mkdir(path.join(out, 'samples'), { recursive: true });
const samples = JSON.parse(await readFile(path.join(root, 'samples/index.json'), 'utf8'));
for (const name of ['index.json', 'bounce-note.pdf', ...samples.map(sample => sample.file)]) {
  if (path.basename(name) !== name) throw new Error('Invalid sample filename.');
  await copy('samples/' + name, 'samples/' + name);
}
await copy('acceptance/trader-chrome/late-rally-challenge.lpaper.json', 'samples/late-rally-challenge.lpaper.json');
await mkdir(path.join(out, 'site-data/machines'), { recursive: true });
const machines = await listMachines();
await json('site-data/machines/index.json', machines);
for (const machine of machines) await json('site-data/machines/' + machine.id + '.json', await loadMachine(machine.id));
const library = JSON.parse(await readFile(path.join(root, 'papers/living/index.json'), 'utf8'));
await mkdir(path.join(out, 'site-data/living'), { recursive: true });
await json('site-data/living/index.json', library);
for (const paper of library) {
  if (!/^[\w-]+\.draft\.json$/.test(paper.draft)) throw new Error('Invalid draft filename.');
  await copy('papers/living/' + paper.draft, 'site-data/living/' + paper.draft);
}
console.log('Built the public site with ' + samples.length + ' library works and ' + machines.length + ' paper machine(s).');
