// Studio: the animated pictures of a work. Each picture is a kind of drawing plus formulas over the
// parameters and outputs; a live preview under each one shows it at the baseline as the author types.
import { h, clear } from './dom.js';
import { nextId, finalizeSpec, execute, baselineInputs } from '../core/model.js';
import { VISUAL_KINDS, RACE_BETTER, ITEM_LIMITS, MAX_VISUALS } from '../core/visuals.js';
import { mountVisual } from './visuals.js';

const blankVisual = (spec, kind = 'bars') => {
  const first = spec.outputs.find((o) => String(o.name ?? '').trim())?.name ?? '';
  const v = { id: nextId(spec.visuals, 'V'), kind, title: '', unit: '' };
  if (kind === 'steps') v.items = [{ label: 'First', note: '' }, { label: 'Then', note: '' }];
  else if (ITEM_LIMITS[kind]) v.items = Array.from({ length: Math.max(2, ITEM_LIMITS[kind][0]) }, (_, i) => ({ label: `Item ${i + 1}`, value: i === 0 ? first : '' }));
  if (kind === 'race') v.better = 'lower';
  if (kind === 'dots') Object.assign(v, { value: first, total: 100, filledLabel: '', emptyLabel: '' });
  if (kind === 'gauge') Object.assign(v, { value: first, min: '0', max: '' });
  return v;
};

// Keeps the fields a picture of the new kind uses, so changing the kind never leaves stray keys.
function reshape(spec, v) {
  const fresh = blankVisual(spec, v.kind);
  const keep = { id: v.id, kind: v.kind, title: v.title, unit: v.unit };
  if (fresh.items) keep.items = (v.items?.length ? v.items : fresh.items).map((it) => (v.kind === 'steps' ? { label: it.label ?? '', note: it.note ?? '', ...(it.icon ? { icon: it.icon } : {}) } : { label: it.label ?? '', value: it.value ?? '', ...(it.icon ? { icon: it.icon } : {}) }));
  for (const k of ['better', 'value', 'total', 'filledLabel', 'emptyLabel', 'min', 'max', 'highlight']) if (k in fresh) keep[k] = v[k] ?? fresh[k];
  for (const k of Object.keys(v)) delete v[k];
  Object.assign(v, keep);
}

export function createVisualsStudio({ spec, changed, rebuild, field, errorSlot }) {
  let previews = [];
  let timer = 0;

  function drawPreviews() {
    for (const p of previews) p.picture?.destroy();
    const { spec: final, errors } = finalizeSpec(spec);
    const result = execute(final, baselineInputs(final), { trace: false });
    for (const p of previews) {
      clear(p.box);
      const own = errors.filter((e) => e.path.startsWith(`visuals.${p.index}`) || e.path.startsWith('parameters') || e.path.startsWith('outputs'));
      if (own.length || !final.visuals?.[p.index]) { p.box.append(h('p', { class: 'hint' }, 'The preview appears when this picture and the formulas it uses have no errors.')); continue; }
      p.picture = mountVisual(p.box, final, final.visuals[p.index].id, { compact: true });
      p.picture.update(result, { animate: false });
    }
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(drawPreviews, 350); };

  function section() {
    spec.visuals ??= [];
    previews = [];
    const visuals = spec.visuals;
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= visuals.length) return; [visuals[i], visuals[j]] = [visuals[j], visuals[i]]; changed(); rebuild(); };
    const el = h('section', { class: 'card', id: 'sec-visuals', 'data-testid': 'studio-visuals' },
      h('h2', null, 'Animated pictures'),
      h('p', { class: 'hint' }, 'A picture makes the result visible: a race, bars, a hundred dots, a gauge, a balance, parts of a whole, or the steps of the method. Every number in it is a formula over the parameters and outputs, so it moves with the sliders and can be re-run like everything else. A tour scene shows a picture when its "Picture" is set to the picture\'s id.'),
      errorSlot('visuals'),
      visuals.map((v, i) => {
        const at = `visuals.${i}`;
        const box = h('div', { class: 'studio-visual-preview', 'data-testid': `studio-visual-preview-${i}` });
        previews.push({ index: i, box, picture: null });
        const items = v.items ?? [];
        const [fewest, most] = ITEM_LIMITS[v.kind] ?? [0, 0];
        const fs = h('fieldset', { class: 'item studio-visual', 'data-item': at, oninput: soon, onchange: soon },
          h('legend', null, `Picture ${v.id || i + 1}`),
          h('div', { class: 'grid' },
            field(`${at}.kind`, 'Kind', { options: Object.entries(VISUAL_KINDS), rebuildOnChange: true }),
            field(`${at}.title`, 'Title (a short question or statement)', { wide: true }),
            v.kind !== 'steps' ? field(`${at}.unit`, 'Unit (optional)') : null,
            v.kind === 'bars' ? field(`${at}.highlight`, 'Highlight (optional)', { hint: 'A formula giving the number of the bar to light up, for example the group parameter' }) : null,
            v.kind === 'race' ? field(`${at}.better`, 'Who wins', { options: Object.entries(RACE_BETTER) }) : null,
            v.kind === 'dots' || v.kind === 'gauge' ? field(`${at}.value`, 'Value (a formula)') : null,
            v.kind === 'dots' ? field(`${at}.total`, 'Number of dots', { placeholder: '100' }) : null,
            v.kind === 'dots' ? field(`${at}.filledLabel`, 'A filled dot means') : null,
            v.kind === 'dots' ? field(`${at}.emptyLabel`, 'An empty dot means') : null,
            v.kind === 'dots' ? field(`${at}.icon`, 'Icon instead of dots (optional, one emoji)') : null,
            v.kind === 'gauge' ? field(`${at}.min`, 'Lowest end of the scale (a formula)') : null,
            v.kind === 'gauge' ? field(`${at}.max`, 'Highest end of the scale (a formula)') : null),
          ITEM_LIMITS[v.kind] ? h('div', { class: 'studio-visual-items' },
            errorSlot(`${at}.items`),
            items.map((it, k) => h('div', { class: 'grid studio-visual-item' },
              field(`${at}.items.${k}.label`, `Item ${k + 1}: label`),
              v.kind === 'steps' ? field(`${at}.items.${k}.note`, 'Note', { wide: true }) : field(`${at}.items.${k}.value`, 'Value (a formula)'),
              field(`${at}.items.${k}.icon`, 'Icon (optional)'),
              h('button', { type: 'button', class: 'link danger', disabled: items.length <= fewest, onclick: () => { items.splice(k, 1); changed(); rebuild(); } }, 'Remove'))),
            items.length < most ? h('button', { type: 'button', class: 'btn tiny', onclick: () => { items.push(v.kind === 'steps' ? { label: '', note: '' } : { label: '', value: '' }); changed(); rebuild(); } }, '+ Add an item') : null) : null,
          box,
          h('div', { class: 'row wrap' },
            h('button', { type: 'button', class: 'link', disabled: i === 0, onclick: () => move(i, -1) }, 'Move up'),
            h('button', { type: 'button', class: 'link', disabled: i === visuals.length - 1, onclick: () => move(i, 1) }, 'Move down'),
            h('button', { type: 'button', class: 'link danger', 'data-remove': at, onclick: () => { visuals.splice(i, 1); if (!visuals.length) delete spec.visuals; changed(); rebuild(); } }, 'Remove this picture')));
        // a new kind keeps the title and the items, and drops the fields the old kind used
        fs.querySelector(`[data-field="${at}.kind"]`)?.addEventListener('change', () => reshape(spec, v), { capture: true });
        return fs;
      }),
      visuals.length < MAX_VISUALS ? h('button', { type: 'button', class: 'btn', 'data-add': 'visuals', onclick: () => { spec.visuals ??= []; spec.visuals.push(blankVisual(spec)); changed(); rebuild(); } }, '+ Add a picture') : null);
    queueMicrotask(drawPreviews);
    return el;
  }

  // the views a tour scene can show: the built-in ones and the pictures of this work
  const viewOptions = (builtIn) => [...builtIn, ...(spec.visuals ?? []).filter((v) => v.id).map((v) => [v.id, `${v.id} · ${v.title || v.kind}`])];

  return { section, viewOptions, destroy() { clearTimeout(timer); for (const p of previews) p.picture?.destroy(); } };
}
