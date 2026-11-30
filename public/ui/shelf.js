// A shelf: the papers a reader opened together (up to ten), and the paper machines that join them.
// The address lists the start of each paper's SHA-256, so a shelf is just a set of PDFs in this browser.
import { h } from './dom.js';
import * as store from '../store.js';
import { machineURL } from '../hosting.js';
import { machinesFor, MAX_PAPERS } from '../core/machine.js';

const NOTE_KEY = 'lp-shelf-note';
export const shelfHash = (sha256s) => '#/shelf/' + sha256s.map((s) => s.slice(0, 16)).join(',');

// What the intake noticed (files that were the same paper, two papers with one name, files that are not
// PDFs), shown once on the shelf it made.
export function rememberIntake(note) {
  try { sessionStorage.setItem(NOTE_KEY, JSON.stringify(note)); } catch { /* the shelf works without it */ }
}
function takeIntake(hash) {
  try {
    const note = JSON.parse(sessionStorage.getItem(NOTE_KEY) ?? 'null');
    if (note?.hash !== hash) return null;
    sessionStorage.removeItem(NOTE_KEY);
    return note;
  } catch { return null; }
}

export async function renderShelf(root, list, ctx) {
  const prefixes = list.split(',').filter((x) => /^[0-9a-f]{12,64}$/.test(x)).slice(0, MAX_PAPERS);
  const papers = await store.all('papers');
  const chosen = [];
  const unknown = [];
  for (const pre of prefixes) {
    const p = papers.find((x) => x.id.startsWith(pre));
    if (p && !chosen.includes(p)) chosen.push(p); else if (!p) unknown.push(pre);
  }
  const note = takeIntake(location.hash);
  let machines = [];
  try {
    const r = await fetch(machineURL(), { cache: 'no-store' });
    if (r.ok) machines = await r.json();
  } catch { /* without the server's machines the shelf still lists the papers */ }
  const matches = machinesFor(machines, chosen.map((p) => p.id));
  const inMachine = new Set(matches.flatMap((m) => m.machine.parts.filter((p) => m.here.includes(p.key)).map((p) => p.sha256)));
  const name = (p) => p.fileName.replace(/\.pdf$/i, '').replace(/_+/g, ' ');

  root.classList.add('shelf');
  root.dataset.testid = 'shelf';
  root.append(
    h('header', { class: 'shelf-top' },
      h('p', { class: 'mx-kicker' }, 'Your shelf'),
      h('h1', null, `${chosen.length} papers, read on this computer`),
      h('p', { class: 'hint' }, 'Living Paper looks for a paper machine that joins some of them: a chain that answers a question none of them answers alone.'),
      note?.duplicates ? h('p', { class: 'alert stop', 'data-testid': 'shelf-dupes' }, `${note.duplicates} of the files you chose were the same paper as another one, so each counts once.`) : null,
      note?.sameName?.length ? h('p', { class: 'alert stop', 'data-testid': 'shelf-same-name' }, `Different files share a name (${note.sameName.join(', ')}). Each is kept as its own paper, told apart by its fingerprint.`) : null,
      note?.failed?.length ? h('p', { class: 'alert bad', 'data-testid': 'shelf-failed' }, `Could not open: ${note.failed.join(', ')}.`) : null,
      unknown.length ? h('p', { class: 'alert bad' }, `${unknown.length} paper(s) of this shelf are no longer in this browser.`) : null),
    h('section', { class: 'shelf-machines', 'data-testid': 'shelf-machines' },
      h('h2', null, 'Machines that join these papers'),
      matches.length ? matches.map((m) => {
        const missing = m.machine.parts.filter((p) => !m.here.includes(p.key));
        return h('article', { class: 'shelf-machine', 'data-testid': `shelf-machine-${m.machine.id}`, 'data-here': String(m.here.length), 'data-total': String(m.total) },
          h('div', null,
            h('h3', null, m.machine.title),
            h('p', null, m.machine.question),
            h('p', null, `${m.here.length} of its ${m.total} papers are on this shelf${missing.length ? `; not here: ${missing.map((p) => p.cite).join(', ')} (the machine still runs, from the living versions kept with it)` : ''}.`)),
          h('a', { class: 'tour-big', href: `#/machine/${m.machine.id}`, 'data-testid': `shelf-play-${m.machine.id}` }, h('span', { class: 'tour-big-icon', 'aria-hidden': 'true' }, '▶'), 'Play the machine'));
      }) : h('p', { class: 'hint', 'data-testid': 'shelf-none' }, 'No machine joins these papers yet. Each paper still opens on its own below.')),
    h('section', { class: 'shelf-papers', 'data-testid': 'shelf-papers' },
      h('h2', null, 'The papers'),
      h('ul', { class: 'shelf-list' }, chosen.map((p) => h('li', { class: inMachine.has(p.id) ? 'in-machine' : '', 'data-testid': `shelf-paper-${p.id.slice(0, 12)}`, 'data-machine': inMachine.has(p.id) ? 'yes' : 'no' },
        h('strong', null, name(p)),
        h('span', { class: 'hint' }, `${p.pages} pages · fingerprint ${p.id.slice(0, 8)}…`),
        h('a', { class: 'link', href: `#/paper/${p.id}` }, inMachine.has(p.id) ? 'Part of a machine · read it alone' : 'Read it alone'))))),
  );
}
