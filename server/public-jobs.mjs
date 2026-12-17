import { createHash, randomBytes } from 'node:crypto';
import { jobFiles } from './job-files.mjs';
const sha256 = (d)=>createHash('sha256').update(d).digest('hex');
const randHex = ()=>randomBytes(16).toString('hex');
export async function openJobs({ directory, processPaper, assemble, now = Date.now, ttlMs = 86400000, maxQueue = 24 }) {
    const store = jobFiles(directory);
    const jobs = new Map();
    const controllers = new Map();
    const queue = [];
    let stopped = false;
    let pump = null;
    let timer = null;
    for (const id of store.ids()){
        const j = store.load(id);
        if (!j || now() - j.createdAt >= ttlMs) {
            store.remove(id);
            continue;
        }
        if (j.status === 'processing' || j.status === 'queued') {
            j.status = 'queued';
            j.sources.forEach((_, k)=>store.dropPdf(id, k));
            store.save(j);
            queue.push(id);
        }
        jobs.set(id, j);
    }
    function sweep() {
        const cutoff = now() - ttlMs;
        for (const [id, j] of jobs){
            if (j.createdAt <= cutoff) {
                abortJob(id);
                jobs.delete(id);
                const qi = queue.indexOf(id);
                if (qi >= 0) queue.splice(qi, 1);
                store.remove(id);
            }
        }
    }
    function abortJob(id) {
        const ctrl = controllers.get(id);
        if (ctrl) {
            ctrl.abort();
            controllers.delete(id);
        }
    }
    function schedule() {
        if (!stopped && !pump) pump = Promise.resolve().then(runPump).finally(()=>{
            pump = null;
            if (queue.length && !stopped) schedule();
        });
    }
    async function runPump() {
        while(!stopped && queue.length){
            sweep();
            const id = queue.shift(), j = jobs.get(id);
            if (!j || ![
                'queued',
                'processing'
            ].includes(j.status)) continue;
            const ctrl = new AbortController();
            controllers.set(id, ctrl);
            const current = ()=>!stopped && !ctrl.signal.aborted && jobs.get(id) === j && now() - j.createdAt < ttlMs;
            try {
                j.status = 'processing';
                store.save(j);
                const k = j.sources.length;
                if (k < j.papers.length) {
                    const p = j.papers[k];
                    const input = p.mode === 'full' ? {
                        ...p,
                        pdfBase64: store.getPdf(id, k)
                    } : p;
                    const source = await processPaper(input, {
                        signal: ctrl.signal,
                        question: j.question
                    });
                    if (!current()) continue;
                    j.sources.push(source);
                    j.papers[k] = {
                        id: p.id,
                        title: p.title,
                        mode: p.mode
                    };
                    store.save(j);
                    store.dropPdf(id, k);
                }
                if (j.sources.length === j.papers.length) {
                    const draft = await assemble({
                        sources: j.sources,
                        question: j.question
                    });
                    if (!current()) continue;
                    j.draft = draft;
                    j.status = 'ready';
                    store.save(j);
                } else queue.push(id);
            } catch  {
                if (current()) {
                    j.status = 'failed';
                    j.error = 'Could not complete this draft.';
                    j.papers = j.papers.map(({ id, title, mode })=>({
                            id,
                            title,
                            mode
                        }));
                    store.save(j);
                    j.papers.forEach((_, k)=>store.dropPdf(id, k));
                }
            } finally{
                controllers.delete(id);
            }
            await new Promise((resolve)=>setImmediate(resolve));
        }
    }
    async function submit(visitor, receipt, submission) {
        sweep();
        if (!visitor || typeof receipt !== 'string' || !/^[0-9a-f]{64}$/.test(receipt)) return null;
        if (!submission || typeof submission !== 'object') return null;
        const { question, papers } = submission;
        if (!question || !Array.isArray(papers) || papers.length === 0) return null;
        const receiptHash = sha256(receipt);
        const requestHash = sha256(JSON.stringify({
            question,
            papers
        }));
        for (const [, j] of jobs){
            if (j.receiptHash === receiptHash && j.requestHash === requestHash) return {
                id: j.id,
                status: j.status
            };
        }
        for (const [, j] of jobs){
            if (j.receiptHash === receiptHash && j.requestHash !== requestHash) return {
                error: 409
            };
        }
        const activeVisitor = [
            ...jobs.values()
        ].some((j)=>j.owner === visitor && (j.status === 'queued' || j.status === 'processing'));
        if (activeVisitor) return {
            error: 429
        };
        if ([
            ...jobs.values()
        ].filter((j)=>[
                'queued',
                'processing'
            ].includes(j.status)).length >= maxQueue) return {
            error: 503
        };
        const id = randHex();
        const metadata = papers.map(({ pdfBase64, ...rest })=>rest);
        const j = {
            id,
            owner: visitor,
            receiptHash,
            requestHash,
            question,
            papers: metadata,
            sources: [],
            status: 'queued',
            createdAt: now(),
            error: null,
            draft: null
        };
        try {
            store.save(j);
            papers.forEach((p, k)=>{
                if (p.mode === 'full') store.putPdf(id, k, p.pdfBase64);
            });
        } catch (e) {
            store.remove(id);
            throw e;
        }
        jobs.set(id, j);
        queue.push(id);
        schedule();
        return {
            id,
            status: 'queued'
        };
    }
    async function poll(receipt, id) {
        sweep();
        if (typeof receipt !== 'string' || !/^[0-9a-f]{64}$/.test(receipt)) return null;
        if (!id || !/^[0-9a-f]{32}$/.test(id)) return null;
        const j = jobs.get(id);
        if (!j) return null;
        const receiptHash = sha256(receipt);
        if (j.receiptHash !== receiptHash) return null;
        return {
            id,
            status: j.status,
            done: j.sources.length,
            total: j.papers.length,
            ...j.status === 'ready' ? {
                draft: j.draft
            } : {},
            ...j.error ? {
                error: j.error
            } : {}
        };
    }
    async function cancel(receipt, id) {
        sweep();
        if (typeof receipt !== 'string' || !/^[0-9a-f]{64}$/.test(receipt)) return null;
        if (!id || !/^[0-9a-f]{32}$/.test(id)) return null;
        const j = jobs.get(id);
        if (!j) return null;
        const receiptHash = sha256(receipt);
        if (j.receiptHash !== receiptHash) return null;
        abortJob(id);
        jobs.delete(id);
        const qi = queue.indexOf(id);
        if (qi >= 0) queue.splice(qi, 1);
        store.remove(id);
        return {
            ok: true
        };
    }
    async function publish(receipt, id) {
        sweep();
        if (typeof receipt !== 'string' || !/^[0-9a-f]{64}$/.test(receipt)) return null;
        if (!id || !/^[0-9a-f]{32}$/.test(id)) return null;
        const j = jobs.get(id);
        if (!j || j.status !== 'ready' || !j.draft) return null;
        const receiptHash = sha256(receipt);
        if (j.receiptHash !== receiptHash) return null;
        if (j.editionId) return {
            id: j.editionId
        };
        const publicId = randHex();
        store.putEdition(publicId, j.draft);
        j.editionId = publicId;
        store.save(j);
        return {
            id: publicId
        };
    }
    timer = setInterval(sweep, Math.max(10, Math.min(60000, ttlMs / 2)));
    timer.unref();
    schedule();
    return {
        submit,
        get: (id, receipt)=>poll(receipt, id),
        cancel: (id, receipt)=>cancel(receipt, id),
        publish: (id, receipt)=>publish(receipt, id),
        edition: (id)=>store.edition(id),
        async close () {
            stopped = true;
            clearInterval(timer);
            for (const ctrl of controllers.values())ctrl.abort();
            await pump;
        }
    };
}
