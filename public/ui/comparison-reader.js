import { h } from './dom.js';
import { verifyComparison, sealComparison, comparePapers } from '../core/paper-comparison.js';
import { checkOriginal } from './public-client.js';
import { comparisonBars } from './comparison-bars.js';
const STATUS_LABELS = {
    numeric: 'Numerical comparison',
    comparison: 'Side-by-side comparison',
    'no-link': 'No verified link'
};
function verdictText(v) {
    if (!v) return '';
    if (v.kind === 'numeric') return `${v.value > 0 ? '+' : ''}${v.value} ${v.unit}`;
    return STATUS_LABELS[v.kind] || 'Unavailable';
}
function makeDownload(filename, data) {
    const blob = new Blob([
        JSON.stringify(data, null, 2)
    ], {
        type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = h('a', {
        href: url,
        download: filename,
        style: 'display:none'
    }, '');
    document.body.appendChild(a);
    a.click();
    setTimeout(()=>{
        URL.revokeObjectURL(url);
        a.remove();
    }, 2000);
}
async function handleOriginalCheck(source, container) {
    const srcId = source.id;
    const input = container.querySelector(`input[data-src="${srcId}"]`);
    if (!input || !input.files[0]) {
        return;
    }
    const file = input.files[0];
    try {
        const r = await checkOriginal(source, file);
        const badge = container.querySelector(`[data-badge="${srcId}"]`);
        if (!badge || input.files[0] !== file) return;
        badge.dataset.status = r.status;
        badge.textContent = r.status === 'verified' ? 'Original checked on page ' + source.observation.page : r.reason;
        const observation = source.observation;
        if (r.status !== 'unverified' && observation?.page) {
            const inspect = h('button', {
                type: 'button',
                'data-testid': 'inspect-original',
                onclick: async ()=>{
                    inspect.disabled = true;
                    let session;
                    try {
                        const { openPaper, pageView } = await import('./paper.js');
                        session = await openPaper(await file.arrayBuffer(), file.name);
                        if (input.files[0] !== file || !badge.isConnected) return;
                        const view = pageView(session, observation.page, {
                            quote: r.status === 'verified' ? observation.quote : '',
                            width: Math.min(560, Math.max(220, container.clientWidth - 36)),
                            height: 330,
                            animate: false,
                            minLength: 4
                        });
                        badge.append(view.el);
                        await view.ready;
                    } catch  {
                        badge.append(' Could not draw this page.');
                    } finally{
                        if (session) await session.pdf.close();
                    }
                }
            }, 'Inspect original page');
            badge.append(' ', inspect);
        }
    } catch (e) {
        const badge = container.querySelector(`[data-badge="${srcId}"]`);
        if (badge && input.files[0] === file) {
            badge.dataset.status = 'unverified';
            badge.textContent = 'Could not read this PDF.';
        }
    }
}
function renderSources(bundle, activeSet, onToggle, srcContainer) {
    srcContainer.innerHTML = '';
    const sources = bundle.body.sources || [];
    sources.forEach((s, i)=>{
        const active = activeSet.has(s.id);
        const cb = h('input', {
            type: 'checkbox',
            checked: active,
            'aria-label': `Include ${s.title}`,
            onchange: ()=>onToggle(s.id, active)
        });
        const label = h('label', {}, cb, h('span', {}, ` ${i + 1}. ${s.title}`));
        const sourceCard = h('article', {
            class: 'comparison-source'
        }, label);
        srcContainer.append(sourceCard);
        if (active) {
            const q = h('blockquote', {
                class: 'quote'
            }, s.observation ? `${s.observation.quote} (page ${s.observation.page}, ${s.observation.method})` : 'No anchored observation.');
            sourceCard.append(q);
        }
        const fi = h('input', {
            type: 'file',
            'data-src': s.id,
            accept: '.pdf',
            'aria-label': `Check original for ${s.title}`,
            onchange: ()=>handleOriginalCheck(s, srcContainer)
        });
        const badge = h('span', {
            'data-badge': s.id,
            class: 'badge'
        }, '');
        sourceCard.append(h('details', {
            class: 'comparison-original'
        }, h('summary', null, 'Check original PDF'), fi, badge));
    });
}
export async function showComparison(root, bundle, { onPublish = null } = {}) {
    root.innerHTML = '';
    const v = await verifyComparison(bundle);
    if (!v.ok) {
        root.appendChild(h('h1', {
            class: 'err',
            role: 'alert'
        }, 'Envelope verification failed: ' + (v.reason || 'unknown')));
        return;
    }
    const record = bundle.body;
    root.classList.add('comparison-reader');
    root.appendChild(h('h1', {
        class: 'main',
        'data-testid': 'main'
    }, 'Play the comparison'));
    root.appendChild(h('p', {
        'data-testid': 'independent-check'
    }, v.match ? 'Recorded result matches an independent calculation in this browser.' : 'Recorded: ' + verdictText(record.recorded) + ' · Recomputed: ' + verdictText(v.computed)));
    if (v.match === false) {
        root.appendChild(h('p', {
            role: 'alert',
            class: 'mismatch',
            style: 'color:red;font-weight:bold'
        }, '⚠ MISMATCH — do not treat as verified. ' + v.reason));
    }
    root.appendChild(h('h2', {
        class: 'comparison-question'
    }, record.question));
    if (record.byline) root.append(h('p', null, `Challenge by ${record.byline} · self-declared`));
    root.appendChild(h('p', {}, record.prediction ? `Recorded prediction: ${record.prediction}` : 'Choose what you expect the papers to support.'));
    const predContainer = h('div', {
        class: 'pred-buttons',
        role: 'group',
        'aria-label': 'Predict before reveal'
    });
    const resultDiv = h('div', {
        'data-testid': 'result',
        role: 'status',
        'aria-live': 'polite',
        class: 'result'
    });
    let selected = '';
    const baseOrder = [
        ...record.activeIds,
        ...record.sources.map((s)=>s.id).filter((id)=>!record.activeIds.includes(id))
    ];
    const orderedIds = ()=>baseOrder.filter((id)=>activeSet.has(id));
    function reveal() {
        const computed = comparePapers(record.sources, orderedIds());
        resultDiv.replaceChildren(h('strong', {
            class: 'comparison-value'
        }, verdictText(computed)), h('span', {
            class: 'comparison-reason'
        }, computed.kind === 'numeric' ? 'Difference between the two observed proportions.' : computed.reason));
        const bars = comparisonBars(computed, record.sources);
        if (bars) resultDiv.append(bars);
        resultDiv.dataset.kind = computed.kind;
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) resultDiv.animate([
            {
                opacity: .4,
                transform: 'translateY(5px)'
            },
            {
                opacity: 1,
                transform: 'none'
            }
        ], {
            duration: 280
        });
    }
    const btnLabels = [
        'Calculate',
        'Compare only',
        'No link'
    ];
    btnLabels.forEach((lbl)=>{
        predContainer.appendChild(h('button', {
            onclick: ()=>{
                selected = lbl;
                reveal();
                predContainer.querySelectorAll('button').forEach((b)=>b.disabled = true);
            }
        }, lbl));
    });
    root.appendChild(predContainer);
    root.appendChild(resultDiv);
    root.appendChild(h('h2', {}, 'Change the sources'));
    const srcContainer = h('div', {
        'data-testid': 'replay',
        class: 'sources'
    });
    const activeSet = new Set(record.activeIds || []);
    root.appendChild(srcContainer);
    function onToggle(id, wasActive) {
        if (wasActive) activeSet.delete(id);
        else activeSet.add(id);
        renderSources(bundle, activeSet, onToggle, srcContainer);
        predContainer.querySelectorAll('button').forEach((b)=>b.disabled = false);
        if (selected) reveal();
    }
    renderSources(bundle, activeSet, onToggle, srcContainer);
    root.appendChild(h('h2', {}, 'Pass it on'));
    const bylineInput = h('input', {
        type: 'text',
        'data-testid': 'byline',
        placeholder: 'Your display name',
        maxlength: 180,
        'aria-label': 'Self-declared byline',
        oninput: (e)=>e.target.setCustomValidity('')
    });
    root.appendChild(bylineInput);
    root.appendChild(h('button', {
        'data-testid': 'challenge',
        disabled: !v.match,
        onclick: async ()=>{
            const by = bylineInput.value.trim();
            bylineInput.setCustomValidity('');
            if (!selected) {
                resultDiv.textContent = 'Choose a prediction before saving a challenge.';
                return;
            }
            if (!by) {
                bylineInput.setCustomValidity('Required');
                bylineInput.reportValidity();
                return;
            }
            const child = await sealComparison({
                sources: record.sources,
                activeIds: orderedIds(),
                question: record.question,
                byline: by,
                prediction: selected,
                parent: bundle.digest
            });
            makeDownload('challenge.lpaper.json', child);
        }
    }, 'Save signed challenge'));
    root.appendChild(h('button', {
        onclick: ()=>makeDownload('sealed.lpaper.json', bundle)
    }, 'Download work'));
    if (onPublish && v.match) {
        const pubBtn = h('button', {
            'data-testid': 'publish',
            onclick: async ()=>{
                pubBtn.disabled = true;
                pubBtn.textContent = 'Publishing…';
                try {
                    await onPublish(bundle);
                    pubBtn.textContent = 'Published ✓';
                } catch (e) {
                    pubBtn.textContent = 'Failed: ' + e.message;
                    pubBtn.disabled = false;
                }
            }
        }, 'Publish work');
        root.appendChild(pubBtn);
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        root.classList.add('reduced-motion');
    }
}
