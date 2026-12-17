export const specimenLines = [
    'At station Alder, 81 of 120 standard devices passed at day one; higher is better, per device, baseline.',
    'At station Birch, 33 of 60 standard devices passed at day one; higher is better, per device, baseline.',
    'Rainfall was measured in millimetres.'
];
export function fixtureModel({ onPaper, readFull } = {}) {
    const norm = (s)=>s.replace(/\s+/g, ' ').trim();
    return {
        health: async ()=>true,
        processPaper: async (p, { signal, question })=>{
            await onPaper?.(p, signal);
            const pages = p.mode === 'full' ? await readFull(Buffer.from(p.pdfBase64, 'base64'), signal) : p.pages;
            let mi = -1;
            for(let i = 0; i < specimenLines.length; i++){
                for (const pg of pages){
                    if (norm(pg.text || '').includes(norm(specimenLines[i]))) {
                        mi = i;
                        break;
                    }
                }
                if (mi >= 0) break;
            }
            if (mi === 2 || mi === -1) return {
                id: p.id,
                title: p.title,
                observation: null
            };
            const m = [
                {
                    n: 81,
                    d: 120,
                    c: 'station Alder'
                },
                {
                    n: 33,
                    d: 60,
                    c: 'station Birch'
                }
            ][mi];
            const pg = pages.find((x)=>norm(x.text || '').includes(norm(specimenLines[mi])));
            return {
                id: p.id,
                title: p.title,
                observation: {
                    page: pg.page,
                    method: pg.method || 'text',
                    quote: specimenLines[mi],
                    outcome: 'passed',
                    direction: 'higher is better',
                    basis: 'per device',
                    population: 'standard devices',
                    cohort: m.c,
                    arm: 'baseline',
                    window: 'at day one',
                    measure: 'absolute-proportion',
                    numerator: m.n,
                    denominator: m.d
                }
            };
        }
    };
}
