// Lineage and the comparison of two versions: who changed what in which generation.
import { h, badge, fmtDate, addAll } from './dom.js';
import * as store from '../store.js';
import * as svc from '../services.js';
import { diffSpecs, conditionsText, baselineInputs, outputsText, labelOf, ROLES, VERIFY_STATUS } from '../core/model.js';
import { PROTOCOL, ruleClaim, ruleText } from './football-common.js';

function footballFacts(version) {
  const {spec,football,publisher}=version.body;
  const bound=football.lock?.binding??spec.binding;
  return {
    'Activity':football.stage,
    'Signed by':publisher.name,
    'Bound clip':bound.clip+' · '+bound.split,
    'Source SHA-256':bound.digest,
    'Condition':ruleText(spec.rule),
    'Claim':ruleClaim(spec.rule),
    'Recorded outcome':football.status??football.result?.outcome??'Challenge issued',
    'Eligible gaps / frames':football.result?football.result.summary.gaps+' / '+football.result.summary.frames:'—',
    'Program SHA-256':spec.science.scoringProgramSha256,
  };
}

const KIND = { added: ['added', 'ok'], removed: ['removed', 'bad'], changed: ['changed', 'warn'], same: ['unchanged', ''] };

function diffTable(items) {
  return h('table', { class: 'data', 'data-testid': 'diff-table' },
    h('thead', null, h('tr', null, ['Part', 'Change', 'Details'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', null, items.map((i) => h('tr', { 'data-section': i.section, 'data-kind': i.kind },
      h('td', null, i.section), h('td', null, badge(KIND[i.kind]?.[0] ?? i.kind, KIND[i.kind]?.[1] ?? '')), h('td', null, i.text),
    ))),
  );
}

export async function renderLineage(root, versionId) {
  let chain;
  try { chain = await svc.lineage(versionId); } catch (e) {
    root.append(h('section', { class: 'card' }, h('h1', null, 'This lineage cannot be found'), h('p', null, e.message), h('a', { class: 'btn', href: '#/' }, 'Back to the library')));
    return;
  }
  const { verifications, findings } = await svc.recordsFor(chain.map((v) => v.id));
  const children = await svc.childrenOf(versionId);
  const card = (v, prev) => {
    const s = v.body.spec;
    if(s.protocol===PROTOCOL) {
      const f=footballFacts(v);
      return h('article',{class:'gen'+(v.id===versionId?' current':''),'data-testid':'gen-'+v.body.generation},
        h('h2',null,'Generation '+v.body.generation+' · '+f.Activity),h('p',null,f['Signed by']+' · '+f['Bound clip']),
        h('p',null,f.Condition+' · '+f['Recorded outcome']),
        h('div',{class:'row wrap'},h('a',{class:'btn',href:'#/v/'+v.id},'Open this generation'),
          prev?h('a',{class:'btn',href:'#/diff/'+prev.id+'/'+v.id,'data-testid':'diff-'+v.body.generation},'Compare with generation '+prev.body.generation):null));
    }
    const mine = svc.latestVerification(verifications, v.id);
    return h('article', { class: `gen${v.id === versionId ? ' current' : ''}`, 'data-testid': `gen-${v.body.generation}` },
      h('header', { class: 'row wrap' }, badge(`Generation ${v.body.generation}`, 'q'), h('strong', { 'data-testid': `gen-name-${v.body.generation}` }, v.body.publisher.name), badge(labelOf(ROLES, v.body.role, 'Publisher')),
        h('span', { class: 'hint' }, `${fmtDate(v.body.publishedAt)} ·`), h('code', { 'data-testid': `gen-id-${v.body.generation}` }, v.id)),
      v.body.branch ? h('blockquote', { class: 'statement' }, v.body.branch.statement) : null,
      h('p', null, 'What they did: ', v.body.contribution || (v.body.parentId ? 'Published this generation.' : 'Created and published generation 1.')),
      h('p', null, 'Baseline conditions: ', h('span', { 'data-testid': `gen-baseline-${v.body.generation}` }, conditionsText(s, baselineInputs(s))), ' · Registered result: ', outputsText(s, s.baseline.expected, Object.keys(s.baseline.expected ?? {}))),
      h('p', { class: 'hint' }, mine ? `Independent re-run on this machine: ${labelOf(VERIFY_STATUS, mine.body.status)} (${mine.body.verifier.name}, ${fmtDate(mine.body.verifiedAt)}).` : 'This generation has not been re-run independently on this machine yet.',
        ` Findings or questions made on this generation: ${findings.filter((f) => f.body.versionId === v.id).length}.`),
      h('div', { class: 'row wrap' },
        h('a', { class: 'btn', href: `#/v/${v.id}` }, 'Open this generation'),
        prev ? h('a', { class: 'btn', href: `#/diff/${prev.id}/${v.id}`, 'data-testid': `diff-${v.body.generation}` }, `Compare with generation ${prev.body.generation}`) : null,
      ),
    );
  };
  root.append(
    addAll(h('section', { class: 'card' }),
      h('p', { class: 'eyebrow' }, 'Lineage'),
      h('h1', null, chain[chain.length - 1].body.spec.title),
      h('p', { class: 'hint' }, `${chain.length} generation${chain.length === 1 ? '' : 's'} from the first to the current one. Every generation is a read-only snapshot; a change only ever creates a new generation that points to its parent.`),
      h('div', { class: 'gens', 'data-testid': 'lineage' }, chain.map((v, i) => card(v, i ? chain[i - 1] : null))),
      children.length ? [h('h2', null, 'Next generations known on this machine'), h('ul', { class: 'versions' }, children.map((c) => h('li', null, h('a', { href: `#/v/${c.id}` }, `Generation ${c.body.generation} · ${c.body.publisher.name}`), c.body.branch ? ` "${c.body.branch.statement}"` : '')))] : null,
      h('a', { class: 'btn ghost', href: `#/v/${versionId}` }, 'Back to the work'),
    ),
  );
}

export async function renderDiff(root, aId, bId) {
  const [a, b] = await Promise.all([store.get('versions', aId), store.get('versions', bId)]);
  if (!a || !b) {
    root.append(h('section', { class: 'card' }, h('h1', null, 'Cannot compare'), h('p', null, 'One of the two versions is not on this machine.'), h('a', { class: 'btn', href: '#/' }, 'Back to the library')));
    return;
  }
  const head = (v) => `Generation ${v.body.generation} · ${v.body.publisher.name} · ${v.id}`;
  if(a.body.spec.protocol===PROTOCOL || b.body.spec.protocol===PROTOCOL) {
    if(a.body.workId!==b.body.workId || a.body.spec.protocol!==PROTOCOL || b.body.spec.protocol!==PROTOCOL) {
      root.append(h('section',{class:'card'},h('h1',null,'Select two generations of the same football work.')));
      return;
    }
    const first=footballFacts(a),second=footballFacts(b);
    root.append(h('section',{class:'card wx-page'},h('h1',null,'Compare two generations'),h('h2',null,b.body.spec.title),
      h('div',{class:'scroll'},h('table',{class:'data wx-diff','data-testid':'diff-table'},
        h('thead',null,h('tr',null,['Record','Generation '+a.body.generation,'Generation '+b.body.generation].map(t=>h('th',{scope:'col'},t)))),
        h('tbody',null,Object.keys(first).map(key=>h('tr',{'data-kind':first[key]===second[key]?'same':'changed'},
          h('th',{scope:'row'},key),h('td',null,first[key]),h('td',null,second[key])))))),
      h('a',{class:'btn',href:'#/v/'+b.id},'Open the later generation')));
    return;
  }
  root.append(h('section', { class: 'card' },
    h('p', { class: 'eyebrow' }, 'Compare two versions'),
    h('h1', null, b.body.spec.title),
    h('dl', { class: 'facts' },
      h('dt', null, 'Earlier version'), h('dd', null, h('a', { href: `#/v/${a.id}` }, head(a)), ` · baseline ${conditionsText(a.body.spec, baselineInputs(a.body.spec))}`),
      h('dt', null, 'Later version'), h('dd', null, h('a', { href: `#/v/${b.id}` }, head(b)), ` · baseline ${conditionsText(b.body.spec, baselineInputs(b.body.spec))}`),
      b.body.change?.note ? h('dt', null, "Publisher's note") : null, b.body.change?.note ? h('dd', null, b.body.change.note) : null,
    ),
    h('p', { class: 'hint' }, 'This table comes from comparing the two snapshots item by item on this machine: what changed in the parameters and baseline, in the reach of the claims, in the assumptions, and in the formulas and program. What did not change is stated too.'),
    h('div', { class: 'scroll' }, diffTable(diffSpecs(a.body.spec, b.body.spec))),
    h('a', { class: 'btn ghost', href: `#/v/${b.id}` }, 'Back to the later version'),
  ));
}
