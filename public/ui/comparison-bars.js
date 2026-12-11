import { h } from './dom.js';
export function comparisonBars(result, sources) {
    if (!result || result.kind !== 'numeric' || !Array.isArray(sources) || !Array.isArray(result.sourceIds) || result.sourceIds.length !== 2) return null;
    const rows = result.sourceIds.map((id)=>{
        const source = sources.find((s)=>s.id === id);
        if (!source?.observation) return null;
        const { numerator: n, denominator: N } = source.observation;
        if (!Number.isSafeInteger(n) || !Number.isSafeInteger(N) || N <= 0 || n < 0 || n > N) return null;
        const fraction = n / N;
        const fill = h('span', {
            class: 'rate-fill',
            style: 'width:' + fraction * 100 + '%'
        });
        return h('div', {
            class: 'rate-row'
        }, h('span', {
            class: 'src-title'
        }, source.title), h('span', {
            class: 'rate-track',
            role: 'meter',
            'aria-label': source.title,
            'aria-valuemin': '0',
            'aria-valuemax': '100',
            'aria-valuenow': String(fraction * 100)
        }, fill), h('span', {
            class: 'fmt'
        }, n + ' / ' + N + ' (' + Number((fraction * 100).toFixed(2)) + '%)'));
    });
    return rows.every(Boolean) ? h('div', {
        class: 'comparison-bars'
    }, ...rows) : null;
}
