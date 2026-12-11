import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, access, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { openJobs } from '../server/public-jobs.mjs';
import { expirePrivate } from '../server/expire-private.mjs';
const hex = ()=>randomBytes(32).toString('hex');
const paper = (id = 'a'.repeat(64), mode = 'full')=>({
        id,
        title: 'A',
        mode,
        pdfBase64: Buffer.from('%PDF-demo').toString('base64'),
        pages: mode === 'excerpts' ? [
            1,
            2
        ] : undefined
    });
let clock = 0;
const now = ()=>clock;
async function until(fn) {
    const deadline = Date.now() + 3000;
    while(!await fn()){
        if (Date.now() > deadline) throw Error('Job did not reach its expected state');
        await new Promise((r)=>setTimeout(r, 5));
    }
}
describe('openJobs', ()=>{
    test('lifecycle: submit/get/cancel/publish/edition/close', async ()=>{
        const tmp = await mkdtemp(join(tmpdir(), 'jobs-'));
        clock = 0;
        let release;
        const gate = new Promise((r)=>{
            release = r;
        });
        const adapter = {
            processPaper: async (p)=>{
                await gate;
                return {
                    id: p.id
                };
            },
            assemble: async ({ sources })=>({
                    sources
                })
        };
        const jobs = await openJobs({
            directory: tmp,
            ...adapter,
            now,
            ttlMs: 1000,
            maxQueue: 8
        });
        try {
            const v = 'vis1', r1 = hex(), r2 = hex(), r3 = hex();
            const q = {
                question: 'why'
            };
            const sub = await jobs.submit(v, r1, {
                ...q,
                papers: [
                    paper()
                ]
            });
            assert.ok(sub.id);
            const got = await jobs.get(sub.id, r1);
            assert.equal(got.id, sub.id);
            await access(join(tmp, 'jobs', sub.id, '0.pdf'));
            assert.ok(!JSON.stringify(got).includes('pdfBase64'));
            assert.ok(!(await readFile(join(tmp, 'jobs', sub.id, 'state.json'), 'utf8')).includes(paper().pdfBase64));
            assert.equal(await jobs.edition(sub.id), null);
            assert.equal(await jobs.get(sub.id, r2), null, 'wrong receipt null');
            const dup = await jobs.submit(v, r1, {
                ...q,
                papers: [
                    paper()
                ]
            });
            assert.equal(dup.id, sub.id, 'idempotent');
            const conflict = await jobs.submit(v, r1, {
                question: 'changed',
                papers: [
                    paper()
                ]
            });
            assert.equal(conflict.error, 409, 'changed question 409');
            const rate = await jobs.submit(v, r3, {
                ...q,
                papers: [
                    paper()
                ]
            });
            assert.equal(rate.error, 429, 'diff receipt same visitor 429');
            clock = 50;
            release();
            await until(async ()=>(await jobs.get(sub.id, r1))?.status === 'ready');
            await assert.rejects(access(join(tmp, 'jobs', sub.id, '0.pdf')));
            const pub = await jobs.publish(sub.id, r1);
            assert.ok(pub.id);
            const ed = jobs.edition(pub.id);
            assert.deepEqual(ed.sources, [
                {
                    id: 'a'.repeat(64)
                }
            ]);
            assert.ok(!JSON.stringify(ed).includes('pdfBase64'));
            const cancelled = await jobs.submit(v, r2, {
                ...q,
                papers: [
                    paper()
                ]
            });
            assert.ok(cancelled.id);
            await jobs.cancel(cancelled.id, r2);
            const gone = await jobs.get(cancelled.id, r2);
            assert.equal(gone, null);
            clock += 1001;
            assert.equal(await jobs.get(sub.id, r1), null);
            await jobs.close();
            const after = await openJobs({
                directory: tmp,
                ...adapter,
                now,
                ttlMs: 1000
            });
            try {
                assert.deepEqual(await after.edition(pub.id), ed);
            } finally{
                await after.close();
            }
        } finally{
            release();
            await jobs.close();
            await rm(tmp, {
                recursive: true,
                force: true
            });
        }
    });
    test('round-robin single active processPaper abort isolation', async ()=>{
        const tmp = await mkdtemp(join(tmpdir(), 'jobs-rr-'));
        clock = 0;
        let deferred;
        const gate = new Promise((r)=>{
            deferred = r;
        });
        const active = new Set();
        const order = [];
        let peak = 0;
        const jobs = await openJobs({
            directory: tmp,
            processPaper: async (p)=>{
                active.add(p.id);
                peak = Math.max(peak, active.size);
                order.push(p.id[0]);
                await gate;
                active.delete(p.id);
                return {
                    id: p.id
                };
            },
            assemble: async ({ sources })=>({
                    sources
                }),
            now,
            ttlMs: 5000,
            maxQueue: 8
        });
        try {
            const vA = 'A', vB = 'B', rA = hex(), rB = hex();
            const q = {
                question: 'q'
            };
            const s1 = await jobs.submit(vA, rA, {
                ...q,
                papers: [
                    paper('a'.repeat(64)),
                    paper('b'.repeat(64)),
                    paper('c'.repeat(64))
                ]
            });
            const s2 = await jobs.submit(vB, rB, {
                ...q,
                papers: [
                    paper('d'.repeat(64))
                ]
            });
            assert.ok(s1.id && s2.id);
            await until(()=>active.size === 1);
            assert.equal(active.size, 1, 'single active processPaper');
            const first = [
                ...active
            ][0];
            assert.ok(first);
            deferred();
            await until(async ()=>(await jobs.get(s1.id, rA))?.status === 'ready');
            assert.equal((await jobs.get(s2.id, rB)).status, 'ready');
            assert.deepEqual(order, [
                'a',
                'd',
                'b',
                'c'
            ]);
            assert.equal(peak, 1);
            await jobs.cancel(s2.id, rB);
            assert.equal(await jobs.get(s2.id, rB), null);
            assert.equal((await jobs.get(s1.id, rA)).status, 'ready');
        } finally{
            deferred();
            await jobs.close();
            await rm(tmp, {
                recursive: true,
                force: true
            });
        }
    });
});
test('restart restores only the unfinished paper and the independent janitor preserves published work', async ()=>{
    const tmp = await mkdtemp(join(tmpdir(), 'jobs-restart-')), receipt = hex();
    const a = paper('a'.repeat(64)), b = paper('b'.repeat(64));
    let began, current;
    const started = new Promise((r)=>{
        began = r;
    });
    const assemble = async ({ sources })=>({
            sources
        });
    const seen = [];
    try {
        current = await openJobs({
            directory: tmp,
            now: ()=>100,
            assemble,
            processPaper: async (p, { signal })=>{
                seen.push(p.id);
                if (p.id === b.id) {
                    began();
                    await new Promise((r)=>signal.addEventListener('abort', r, {
                            once: true
                        }));
                }
                return {
                    id: p.id
                };
            }
        });
        const { id } = await current.submit('visitor', receipt, {
            question: 'Which results?',
            papers: [
                a,
                b
            ]
        });
        await started;
        await current.close();
        assert.equal((await current.get(id, receipt)).done, 1);
        await assert.rejects(access(join(tmp, 'jobs', id, '0.pdf')));
        await access(join(tmp, 'jobs', id, '1.pdf'));
        current = await openJobs({
            directory: tmp,
            now: ()=>100,
            assemble,
            processPaper: async (p)=>{
                assert.equal(p.id, b.id);
                assert.equal(p.pdfBase64, b.pdfBase64);
                seen.push(p.id);
                return {
                    id: p.id
                };
            }
        });
        await until(async ()=>(await current.get(id, receipt))?.status === 'ready');
        assert.deepEqual(seen, [
            a.id,
            b.id,
            b.id
        ]);
        await assert.rejects(access(join(tmp, 'jobs', id, '1.pdf')));
        const edition = await current.publish(id, receipt);
        await current.close();
        assert.equal(await expirePrivate(tmp, 1100, 1000), 1);
        assert.ok(await current.edition(edition.id));
        await assert.rejects(access(join(tmp, 'jobs', id)));
    } finally{
        await current?.close();
        await rm(tmp, {
            recursive: true,
            force: true
        });
    }
});
