export function validateSource(source) {
    const errors = [];
    if (typeof source !== "object" || source === null || Array.isArray(source)) {
        return {
            ok: false,
            errors: [
                "source must be a plain object"
            ]
        };
    }
    const allowed = new Set([
        "id",
        "title",
        "observation"
    ]);
    for (const k of Object.keys(source)){
        if (!allowed.has(k)) errors.push("unknown key: " + k);
    }
    if (typeof source.id !== 'string' || !/^[0-9a-f]{64}$/.test(source.id)) {
        errors.push("id must be 64 lowercase hex");
    }
    if (typeof source.title !== "string" || !source.title.trim() || source.title.length > 180) {
        errors.push("title must be nonempty string <=180");
    }
    if (!Object.hasOwn(source, 'observation')) errors.push('observation required');
    if (source.observation !== null && source.observation !== undefined) {
        validateObservation(source.observation, errors);
    }
    return {
        ok: errors.length === 0,
        errors
    };
}
function validateObservation(o, errors) {
    if (typeof o !== "object" || o === null || Array.isArray(o)) {
        errors.push("observation must be object or null");
        return;
    }
    const allowed = new Set([
        "page",
        "quote",
        "method",
        "outcome",
        "direction",
        "basis",
        "population",
        "cohort",
        "arm",
        "window",
        "measure",
        "numerator",
        "denominator",
        "crop"
    ]);
    for (const k of Object.keys(o)){
        if (!allowed.has(k)) errors.push("unknown observation key: " + k);
    }
    if (typeof o.page !== "number" || !Number.isInteger(o.page) || o.page <= 0) {
        errors.push("page must be positive integer");
    }
    if (typeof o.quote !== "string" || o.quote.length === 0 || o.quote.length > 450) {
        errors.push("quote must be nonempty string <=450");
    }
    if (o.method !== "text" && o.method !== "ocr") {
        errors.push("method must be text or ocr");
    }
    const strings = [
        "outcome",
        "direction",
        "basis",
        "population",
        "cohort",
        "arm",
        "window"
    ];
    for (const k of strings){
        if (typeof o[k] !== "string" || o[k].length > 120) {
            errors.push(k + " must be string <=120 (empty for unknown)");
        }
    }
    if (o.measure !== "absolute-proportion" && o.measure !== "reported") {
        errors.push("measure must be absolute-proportion or reported");
    }
    if (o.numerator !== null && (!Number.isInteger(o.numerator) || o.numerator < 0)) {
        errors.push("numerator must be nonneg integer or null");
    }
    if (o.denominator !== null && (!Number.isInteger(o.denominator) || o.denominator <= 0)) {
        errors.push("denominator must be positive integer or null");
    }
    if (o.crop !== undefined) {
        if (!Array.isArray(o.crop) || o.crop.length !== 4 || o.crop.some((v)=>typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1)) {
            errors.push("crop must be [x,y,w,h] normalized 0..1");
        }
    }
}
function normalize(s) {
    return (s || "").toLowerCase().replace(/\s+/g, " ").trim();
}
function isGroundedInQuote(phrase, quote) {
    if (!phrase || !quote) return false;
    const p = normalize(phrase);
    if (!p) return true;
    const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
    return new RegExp("\\b" + escaped + "\\b", "i").test(quote);
}
function parseLiteralCounts(quote) {
    const matches = [
        ...quote.matchAll(/(?<![\w.+-])(\d+)(?:\s*\/\s*|\s+of\s+)(\d+)\b(?!\.\d)/gi)
    ];
    if (matches.length !== 1) return null;
    const n = Number(matches[0][1]), N = Number(matches[0][2]);
    return Number.isSafeInteger(n) && Number.isSafeInteger(N) ? {
        n,
        N
    } : null;
}
export function comparePapers(sources, activeIds) {
    if (!Array.isArray(sources) || !Array.isArray(activeIds)) {
        return {
            kind: "no-link",
            sourceIds: Array.isArray(activeIds) ? activeIds.slice() : [],
            reason: "invalid input"
        };
    }
    if (activeIds.length < 2) {
        return {
            kind: "no-link",
            sourceIds: activeIds.slice(),
            reason: "fewer than 2 active sources"
        };
    }
    const byId = {};
    for (const s of sources){
        if (s && s.id) byId[s.id] = s;
    }
    const active = [];
    for (const id of activeIds){
        const src = byId[id];
        if (!src) continue;
        const v = validateSource(src);
        if (!v.ok) continue;
        if (!src.observation) continue;
        active.push(src);
    }
    if (active.length < 2) {
        return {
            kind: "no-link",
            sourceIds: activeIds.slice(),
            reason: "fewer than two active sources with observations"
        };
    }
    const keys = [
        "outcome",
        "direction",
        "basis",
        "population",
        "arm",
        "window"
    ];
    let comparisonMismatch = null;
    for(let i = 0; i < active.length; i++){
        for(let j = i + 1; j < active.length; j++){
            const a = active[i], b = active[j];
            const oa = a.observation, ob = b.observation;
            const outcome = normalize(oa.outcome);
            if (!outcome || outcome !== normalize(ob.outcome) || !isGroundedInQuote(oa.outcome, oa.quote) || !isGroundedInQuote(ob.outcome, ob.quote)) continue;
            if (oa.measure !== 'absolute-proportion' || ob.measure !== 'absolute-proportion' || oa.method !== 'text' || ob.method !== 'text') {
                comparisonMismatch ??= {
                    sourceIds: [
                        a.id,
                        b.id
                    ],
                    reason: 'A shared outcome is reported. Comparable text-layer counts are required to calculate.'
                };
                continue;
            }
            const reuse = /\b(?:same (?:cohort|sample|participants|devices)|overlapping (?:cohorts?|samples?|participants|devices)|reused (?:cohort|sample|participants|devices)|subset of (?:the |a )?(?:original |same )?(?:cohort|sample))\b/i;
            const mentionsReuse = (quote)=>reuse.test(quote.replace(/\b(?:non[- ]overlapping|no overlapping|without overlapping)\b/gi, ''));
            if (mentionsReuse(oa.quote) || mentionsReuse(ob.quote)) {
                comparisonMismatch ??= {
                    sourceIds: [
                        a.id,
                        b.id
                    ],
                    reason: 'A quoted passage reports shared or overlapping observations.'
                };
                continue;
            }
            const ca = normalize(oa.cohort), cb = normalize(ob.cohort);
            if (!ca || !cb) {
                if (!comparisonMismatch) {
                    comparisonMismatch = {
                        sourceIds: [
                            a.id,
                            b.id
                        ],
                        reason: "cohort must be explicitly named"
                    };
                }
                continue;
            }
            if (ca === cb) {
                comparisonMismatch ??= {
                    sourceIds: [
                        a.id,
                        b.id
                    ],
                    reason: 'Both papers name the same cohort.'
                };
                continue;
            }
            const na = parseLiteralCounts(oa.quote);
            const nb = parseLiteralCounts(ob.quote);
            if (!na || !nb || na.n !== oa.numerator || na.N !== oa.denominator || nb.n !== ob.numerator || nb.N !== ob.denominator) {
                if (!comparisonMismatch) {
                    comparisonMismatch = {
                        sourceIds: [
                            a.id,
                            b.id
                        ],
                        reason: "literal counts not found in quotes"
                    };
                }
                continue;
            }
            if (na.N <= 0 || nb.N <= 0 || na.n > na.N || nb.n > nb.N) {
                if (!comparisonMismatch) {
                    comparisonMismatch = {
                        sourceIds: [
                            a.id,
                            b.id
                        ],
                        reason: "invalid counts or numerator exceeds denominator"
                    };
                }
                continue;
            }
            let qualOk = true;
            let mismatchReason = "";
            for (const k of keys){
                const va = normalize(oa[k]), vb = normalize(ob[k]);
                if (!va || !vb || va !== vb) {
                    qualOk = false;
                    mismatchReason = "qualifier mismatch: " + k;
                    break;
                }
                if (!isGroundedInQuote(oa[k], oa.quote) || !isGroundedInQuote(ob[k], ob.quote)) {
                    qualOk = false;
                    mismatchReason = "qualifier not grounded in quote: " + k;
                    break;
                }
            }
            if (!qualOk) {
                if (!comparisonMismatch) {
                    comparisonMismatch = {
                        sourceIds: [
                            a.id,
                            b.id
                        ],
                        reason: mismatchReason
                    };
                }
                continue;
            }
            if (!isGroundedInQuote(oa.cohort, oa.quote) || !isGroundedInQuote(ob.cohort, ob.quote)) {
                if (!comparisonMismatch) {
                    comparisonMismatch = {
                        sourceIds: [
                            a.id,
                            b.id
                        ],
                        reason: "cohort not grounded in quote"
                    };
                }
                continue;
            }
            const fa = na.n / na.N;
            const fb = nb.n / nb.N;
            const value = Math.round((fa - fb) * 100 * 1e9) / 1e9;
            return {
                kind: "numeric",
                sourceIds: [
                    a.id,
                    b.id
                ],
                reason: "absolute-proportion comparison",
                value,
                unit: "percentage points"
            };
        }
    }
    if (comparisonMismatch) {
        return {
            kind: "comparison",
            sourceIds: comparisonMismatch.sourceIds,
            reason: comparisonMismatch.reason
        };
    }
    return {
        kind: "no-link",
        sourceIds: activeIds.slice(),
        reason: "no compatible text pair found"
    };
}
