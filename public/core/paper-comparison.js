import { digestOf, canonicalize } from './canonical.js';
import { validateSource, comparePapers } from './paper-observations.js';
export { validateSource, comparePapers };
const PARENT_RE = /^sha256-[a-f0-9]{64}$/;
const ALLOWED = [
    'rule',
    'sources',
    'activeIds',
    'question',
    'byline',
    'prediction',
    'parent',
    'recorded'
];
const REC_ALLOWED = [
    'kind',
    'sourceIds',
    'reason',
    'value',
    'unit'
];
function assertBody(b) {
    if (!b || typeof b !== 'object') throw new Error('body required');
    if (b.rule !== 'absolute-proportion-difference/v1') throw new Error('unsupported comparison rule');
    const keys = Object.keys(b);
    for (const k of keys){
        if (!ALLOWED.includes(k)) throw new Error(`extra key ${k}`);
    }
    if (!Array.isArray(b.sources) || b.sources.length < 1 || b.sources.length > 10) throw new Error('sources count');
    for (const s of b.sources){
        if (!validateSource(s).ok) throw new Error('invalid source');
    }
    const ids = b.sources.map((s)=>s.id);
    if (new Set(ids).size !== ids.length) throw new Error('duplicate ids');
    if (!Array.isArray(b.activeIds)) throw new Error('activeIds required');
    const aSet = new Set(b.activeIds);
    if (aSet.size !== b.activeIds.length) throw new Error('activeIds not distinct');
    for (const id of aSet){
        if (!ids.includes(id)) throw new Error('activeId not in sources');
    }
    if (typeof b.question !== 'string' || !b.question.trim() || b.question.length > 400) throw new Error('question');
    if (typeof b.byline !== 'string' || b.byline.length > 180) throw new Error('byline');
    if (typeof b.prediction !== 'string' || b.prediction.length > 180) throw new Error('prediction');
    if (!(b.parent === null || typeof b.parent === 'string' && PARENT_RE.test(b.parent))) throw new Error('parent');
    if (b.parent && (typeof b.byline !== 'string' || b.byline.trim() === '')) throw new Error('challenge needs a byline');
    const choices = [
        'Calculate',
        'Compare only',
        'No link'
    ];
    if (b.parent && !choices.includes(b.prediction)) throw new Error('challenge needs a prediction');
    if (b.prediction && !choices.includes(b.prediction)) throw new Error('unsupported prediction');
    const r = b.recorded;
    if (!r || typeof r !== 'object') throw new Error('recorded required');
    if (![
        'numeric',
        'comparison',
        'no-link'
    ].includes(r.kind)) throw new Error('unknown result kind');
    const rk = Object.keys(r);
    for (const k of rk){
        if (!REC_ALLOWED.includes(k)) throw new Error(`extra recorded key ${k}`);
    }
    if (typeof r.reason !== 'string' || !r.reason.trim()) throw new Error('reason');
    if (!Array.isArray(r.sourceIds)) throw new Error('recorded sourceIds');
    for (const sid of r.sourceIds){
        if (!aSet.has(sid)) throw new Error('recorded id not active');
    }
    if (r.kind === 'numeric') {
        if (typeof r.value !== 'number' || !Number.isFinite(r.value)) throw new Error('finite value');
        if (r.unit !== 'percentage points') throw new Error('unit');
    } else {
        if ('value' in r || 'unit' in r) throw new Error('forbid value/unit');
    }
}
export async function sealComparison(input) {
    const sources = JSON.parse(JSON.stringify(input.sources));
    const allIds = sources.map((s)=>s.id);
    const activeIds = input.activeIds ? JSON.parse(JSON.stringify(input.activeIds)) : allIds.slice();
    const body = {
        rule: 'absolute-proportion-difference/v1',
        sources,
        activeIds,
        question: input.question,
        byline: input.byline ?? '',
        prediction: input.prediction ?? '',
        parent: input.parent ?? null,
        recorded: comparePapers(sources, activeIds)
    };
    assertBody(body);
    const digest = await digestOf(body);
    return {
        format: 'living-paper/comparison',
        version: 2,
        body,
        digest
    };
}
export async function verifyComparison(bundle) {
    try {
        if (!bundle || typeof bundle !== 'object') return {
            ok: false,
            match: false,
            reason: 'bundle invalid'
        };
        if (bundle.format !== 'living-paper/comparison') return {
            ok: false,
            match: false,
            reason: 'format'
        };
        if (bundle.version !== 2) return {
            ok: false,
            match: false,
            reason: 'version'
        };
        if (Object.keys(bundle).some((k)=>![
                'format',
                'version',
                'body',
                'digest'
            ].includes(k))) return {
            ok: false,
            match: false,
            reason: 'unexpected envelope field'
        };
        const body = bundle.body;
        assertBody(body);
        if (await digestOf(body) !== bundle.digest) return {
            ok: false,
            match: false,
            reason: 'digest mismatch'
        };
        const computed = comparePapers(body.sources, body.activeIds);
        const match = canonicalize(computed) === canonicalize(body.recorded);
        return {
            ok: true,
            match,
            computed,
            reason: match ? 'valid' : 'recomputed mismatch'
        };
    } catch (e) {
        return {
            ok: false,
            match: false,
            reason: e.message
        };
    }
}
