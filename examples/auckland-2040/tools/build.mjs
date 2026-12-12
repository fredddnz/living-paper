import { buildSync } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('out', { recursive: true });
const res = buildSync({
  entryPoints: ['src/main.js'],
  bundle: true,
  write: false,
  minify: true,
  format: 'iife',
  legalComments: 'inline',
});
const html = readFileSync('src/index.html', 'utf8').replace('/*APP*/', () =>
  res.outputFiles[0].text.replace(/[ \t]+$/gm, '').replaceAll('</script', '<\\/script'),
);
const license = readFileSync('node_modules/three/LICENSE', 'utf8');
writeFileSync('out/Auckland2040.html', html + '\n<!-- ' + license + ' -->');
