import { h } from './dom.js';

// A paper supplies the choices, outcome and wording. These controls know nothing about its units or formulas.
export function scenarioChoices({ prefix = 'scenario', question, options, selected, commitLabel, hint, onPick, onConfirm }) {
  let picked = options.find(option => option.value === selected);
  const commit = h('button', { type: 'submit', class: 'round-primary', 'data-testid': prefix + '-settle', disabled: !picked }, commitLabel);
  const labels = options.map(option => h('label', { class: 'round-option' },
    h('input', { type: 'radio', name: prefix + '-choice', value: option.value, checked: option === picked,
      'data-testid': prefix + '-' + option.key, onchange: () => { picked = option; commit.disabled = false; onPick?.(option); } }),
    h('span', { class: 'round-option-name' }, option.label),
    option.detail ? h('span', { class: 'round-option-detail' }, option.detail) : null));
  return h('form', { class: 'scenario-round round-pick', onsubmit: event => {
    event.preventDefault();
    if (picked) onConfirm(picked);
  } }, h('fieldset', null, h('legend', { tabindex: '-1', 'data-step-heading': true }, question), labels),
  commit, hint ? h('p', { class: 'round-hint' }, hint) : null);
}

export function scenarioByline({ prefix = 'scenario', name, statement, shareNote, onPublish }) {
  const by = h('input', { type: 'text', required: true, maxlength: 96, value: name, autocomplete: 'off', 'data-testid': prefix + '-byline' });
  const finding = h('textarea', { required: true, rows: 2, maxlength: 1000, value: statement, 'data-testid': prefix + '-statement' });
  return h('form', { class: 'scenario-round round-sign', onsubmit: event => {
    event.preventDefault();
    onPublish({ name: by.value.trim(), statement: finding.value.trim() });
  } }, h('h3', null, 'Sign your challenge'), h('label', null, 'Your display name', by),
  h('label', null, 'Your finding', finding), shareNote ? h('p', { class: 'round-hint' }, shareNote) : null,
  h('button', { type: 'submit', class: 'round-primary', 'data-testid': prefix + '-publish' }, 'Publish challenge'));
}

export function scenarioReceipt({ prefix = 'scenario', record, output, recordedLabel, format }) {
  const body = record?.body;
  const attrs = { 'data-testid': prefix + '-check', 'data-status': body?.status ?? 'unverified' };
  if (!body) return h('p', { class: 'round-hint', ...attrs }, 'Awaiting a re-run in this browser.');
  const baseline = body.items.find(item => item.target.type === 'baseline');
  const figure = (key, label) => {
    const value = baseline?.[key]?.[output];
    return h('div', null, h('dt', null, label), h('dd', { 'data-testid': prefix + '-' + key, 'data-value': value },
      typeof value === 'number' ? format(value) : 'Unavailable'));
  };
  return h('section', { class: 'scenario-round round-check', role: 'status', ...attrs },
    h('h3', null, body.status === 'consistent' ? 'Re-run matched' : 'Re-run needs review'),
    h('p', null, 'Verified by ', h('strong', null, body.verifier.name), ' in this browser.'),
    h('dl', { class: 'round-figures' }, figure('recorded', recordedLabel), figure('recomputed', 'Recomputed here')),
    body.status === 'consistent' ? null : h('p', null, body.message || baseline?.message || 'See the full evidence for each comparison.'));
}
