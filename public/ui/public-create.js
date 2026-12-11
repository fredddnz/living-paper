import { h } from './dom.js';
import { inspectPaper, submission, api, newReceipt } from './public-client.js';
import { showComparison } from './comparison-reader.js';
import { rememberComparison } from './comparison-entry.js';
const Q_DEFAULT = 'Which findings can be compared?';
const poll = async (id, ctx, alive)=>{
    if (!alive() || id !== ctx.jobId) return;
    try {
        const job = await api('/api/draft-jobs/' + id, {
            receipt: ctx.receipt
        });
        if (!alive() || id !== ctx.jobId) return;
        renderStatus(ctx, job);
        if (job.status === 'ready') {
            ctx.busy = false;
            ctx.submit.disabled = !ctx.online || !ctx.papers.length;
            const receipt = ctx.receipt;
            await showComparison(ctx.draftEl, job.draft, {
                onPublish: async ()=>{
                    const ed = await api('/api/draft-jobs/' + id + '/publish', {
                        method: 'POST',
                        receipt
                    });
                    ctx.draftEl.append(h('a', {
                        href: '#/edition/' + ed.id,
                        'data-testid': 'edition-link'
                    }, 'Open published edition'));
                }
            });
            ctx.draftEl.scrollIntoView({
                block: 'start',
                behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
            });
        } else if (job.status === 'failed') {
            ctx.busy = false;
            ctx.submit.disabled = !ctx.online || !ctx.papers.length;
        } else ctx.timer = setTimeout(()=>poll(id, ctx, alive), 550);
    } catch (e) {
        if (alive() && id === ctx.jobId) {
            ctx.statusEl.textContent = e.message;
            ctx.busy = false;
            ctx.submit.disabled = !ctx.online || !ctx.papers.length;
        }
    }
};
const renderStatus = (ctx, job)=>{
    ctx.statusEl.textContent = job.status === 'ready' ? 'Private draft ready.' : job.status === 'failed' ? job.error || 'Draft failed.' : job.status === 'cancelled' ? 'Draft cancelled and deleted.' : job.status + ' · ' + (job.done || 0) + ' of ' + (job.total || '?') + ' papers';
    if ([
        'queued',
        'processing'
    ].includes(job.status)) {
        ctx.statusEl.append(' ', h('button', {
            'data-testid': 'public-cancel',
            onclick: async ()=>{
                try {
                    await api('/api/draft-jobs/' + ctx.jobId, {
                        method: 'DELETE',
                        receipt: ctx.receipt
                    });
                    clearTimeout(ctx.timer);
                    ctx.jobId = null;
                    ctx.busy = false;
                    ctx.receipt = null;
                    sessionStorage.removeItem('lp-job');
                    ctx.submit.disabled = !ctx.online || !ctx.papers.length;
                    renderStatus(ctx, {
                        status: 'cancelled'
                    });
                } catch (e) {
                    ctx.statusEl.textContent = e.message;
                }
            }
        }, 'Cancel draft'));
    }
};
export async function renderCreate(root, context) {
    let alive = true;
    const ctx = {
        root,
        alive: ()=>alive,
        revision: 0,
        papers: [],
        online: false,
        busy: false
    };
    context.onDispose(()=>{
        alive = false;
        clearTimeout(ctx.timer);
    });
    ctx.statusEl = h('p', {
        class: 'lp-status',
        role: 'status',
        'data-testid': 'public-status'
    });
    ctx.list = h('div', {
        class: 'lp-pdfs'
    });
    ctx.submit = h('button', {
        type: 'button',
        class: 'primary',
        'data-testid': 'public-submit',
        disabled: true,
        onclick: ()=>doSubmit(ctx)
    }, 'Create private draft');
    const playExample = (file, label, testid)=>h('button', {
            type: 'button',
            'data-testid': testid,
            onclick: async ()=>{
                try {
                    const response = await fetch('./examples/' + file);
                    if (!response.ok) throw new Error('Example unavailable.');
                    await showComparison(ctx.draftEl, await response.json());
                    ctx.draftEl.scrollIntoView({
                        block: 'start',
                        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
                    });
                } catch (e) {
                    ctx.statusEl.textContent = e.message;
                }
            }
        }, label);
    const works = h('input', {
        type: 'file',
        accept: '.lpaper.json,.json',
        'data-testid': 'public-import-file',
        onchange: (e)=>importPaper(root, ctx, e.target.files[0])
    });
    ctx.draftEl = h('section', {
        'data-testid': 'public-draft'
    });
    root.append(h('section', {
        class: 'lp-desk',
        'data-testid': 'public-desk'
    }, h('h1', null, 'Create from papers'), h('p', null, 'Choose up to 10 English papers. Predict what they can show together, then check the result.'), h('label', null, 'Your question', h('input', {
        type: 'text',
        maxlength: 400,
        'data-testid': 'public-question',
        value: Q_DEFAULT
    })), h('label', null, 'Choose PDFs', h('input', {
        type: 'file',
        accept: '.pdf',
        multiple: true,
        'data-testid': 'public-pdfs',
        onchange: (e)=>renderPapers(root, ctx, [
                ...e.target.files
            ])
    })), ctx.list, h('p', null, 'Send excerpts by default. You can opt in to sending each full PDF. The service deletes it after processing, cancellation, or within 24 hours.'), ctx.submit, ctx.statusEl, h('details', null, h('summary', null, 'Open a saved work'), h('label', null, 'Choose a comparison work file', works)), h('p', null, playExample('device-comparison.lpaper.json', 'Try the device comparison', 'public-device-example'), ' ', playExample('translation-metrics.lpaper.json', 'Explore three translation papers', 'public-example'), ' ', h('a', {
        href: '#/trader'
    }, 'Play the battery trader')), ctx.draftEl));
    const restored = (()=>{
        try {
            return JSON.parse(sessionStorage.getItem('lp-job'));
        } catch  {
            return null;
        }
    })();
    const status = await api('/api/draft-status').catch(()=>({
            online: false
        }));
    if (!alive) return;
    ctx.online = status.publicAuthor === true && status.online === true;
    ctx.submit.disabled = !ctx.online || !ctx.papers.length;
    ctx.statusEl.textContent = ctx.online ? 'Papers stay in this browser until you send.' : 'Drafting is offline. Play an example or open a saved work.';
    if (restored?.id && restored.receipt) {
        ctx.jobId = restored.id;
        ctx.receipt = restored.receipt;
        ctx.busy = true;
        poll(ctx.jobId, ctx, ctx.alive);
    }
}
async function renderPapers(root, ctx, files) {
    const revision = ++ctx.revision;
    ctx.papers = [];
    ctx.submit.disabled = true;
    ctx.list.replaceChildren();
    if (files.length > 10) {
        ctx.statusEl.textContent = 'Choose at most 10 different papers.';
        return;
    }
    try {
        const papers = [];
        for (const file of files){
            const paper = await inspectPaper(file);
            if (revision !== ctx.revision || !ctx.alive()) return;
            if (papers.some((p)=>p.id === paper.id)) throw new Error('Choose each paper only once.');
            papers.push(paper);
        }
        ctx.papers = papers;
        for (const [i, p] of papers.entries()){
            const label = h('label', null, h('input', {
                type: 'checkbox',
                'data-testid': 'public-full-' + i,
                onchange: (e)=>{
                    p.mode = e.target.checked ? 'full' : 'excerpts';
                }
            }), ' Send full PDF temporarily');
            ctx.list.append(h('details', {
                class: 'lp-paper'
            }, h('summary', null, p.title + ' · ' + p.pageCount + ' pages'), h('p', null, p.pages.length + ' pages with excerpts selected. ' + p.omitted + ' pages outside the sample.'), label, p.pages.length ? p.pages.map((page)=>h('p', null, 'Page ' + page.page + ' · ' + page.text)) : h('p', null, 'No selectable text. Full PDF mode can try OCR.')));
        }
        ctx.submit.disabled = !ctx.online || ctx.busy || !papers.length;
        ctx.statusEl.textContent = ctx.online ? 'Review the excerpts, then send.' : 'Drafting is offline. Selection stays in this browser.';
    } catch (e) {
        ctx.statusEl.textContent = e.message;
    }
}
async function doSubmit(ctx) {
    if (!ctx.online || ctx.busy || !ctx.papers?.length) return;
    ctx.busy = true;
    ctx.submit.disabled = true;
    try {
        const question = ctx.root.querySelector('[data-testid=public-question]').value.trim() || Q_DEFAULT;
        const body = await submission(ctx.papers, question);
        const signature = JSON.stringify([
            question,
            ...ctx.papers.map((p)=>[
                    p.id,
                    p.mode
                ])
        ]);
        if (ctx.signature !== signature || !ctx.receipt) ctx.receipt = newReceipt();
        ctx.signature = signature;
        const job = await api('/api/draft-jobs', {
            method: 'POST',
            receipt: ctx.receipt,
            body
        });
        ctx.jobId = job.id;
        sessionStorage.setItem('lp-job', JSON.stringify({
            id: job.id,
            receipt: ctx.receipt
        }));
        if (ctx.alive()) poll(job.id, ctx, ctx.alive);
    } catch (e) {
        ctx.busy = false;
        if (ctx.alive()) {
            ctx.statusEl.textContent = e.message;
            ctx.submit.disabled = false;
        }
    }
}
async function importPaper(root, ctx, file) {
    try {
        if (!file) return;
        const bundle = JSON.parse(await file.text());
        const suffix = await rememberComparison(bundle);
        if (ctx.alive()) location.hash = '#/comparison/' + suffix;
    } catch (e) {
        if (ctx.alive()) ctx.statusEl.textContent = e.message;
    }
}
