import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createAuthorServer } from '../server/public-author.mjs';
import { fixtureModel, specimenLines } from './public-fixtures.mjs';
const RECEIPT = 'a'.repeat(64);
const hex64 = (c)=>c.repeat(64);
const mutationH = (extra = {})=>({
        'X-Living-Paper': 'draft',
        Authorization: 'Bearer ' + RECEIPT,
        ...extra
    });
async function server() {
    const dir = await mkdtemp(join(tmpdir(), 'pub-'));
    const s = await createAuthorServer({
        directory: dir,
        dist: resolve('dist'),
        model: fixtureModel()
    });
    await new Promise((r)=>s.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${s.address().port}`;
    const fetchT = (path, o = {})=>fetch(base + path, {
            ...o,
            headers: {
                ...o.method === 'POST' ? {
                    Origin: base
                } : {},
                ...o.headers
            }
        });
    return {
        dir,
        close: ()=>new Promise((r)=>s.close(r)),
        base,
        fetchT
    };
}
function paperPayload() {
    return {
        question: 'Can we compare?',
        papers: [
            {
                id: hex64('a'),
                title: 'A',
                mode: 'excerpts',
                pages: [
                    {
                        page: 1,
                        text: specimenLines[0]
                    }
                ]
            },
            {
                id: hex64('b'),
                title: 'B',
                mode: 'excerpts',
                pages: [
                    {
                        page: 1,
                        text: specimenLines[1]
                    }
                ]
            },
            {
                id: hex64('c'),
                title: 'C',
                mode: 'excerpts',
                pages: [
                    {
                        page: 1,
                        text: specimenLines[2]
                    }
                ]
            }
        ]
    };
}
async function pollDraft(fetchT, id, receipt = RECEIPT) {
    for(let i = 0; i < 40; i++){
        const r = await fetchT(`/api/draft-jobs/${id}`, {
            headers: {
                Authorization: 'Bearer ' + receipt
            }
        });
        if (r.ok) {
            const j = await r.json();
            if (j.status === 'ready') return j;
        }
        await new Promise((r)=>setTimeout(r, 100));
    }
    assert.fail('timeout polling draft');
}
test('full public author flow', async ()=>{
    const { dir, close, fetchT } = await server();
    try {
        const st = await fetchT('/api/draft-status');
        assert.match(st.headers.get('set-cookie'), /HttpOnly/);
        const setCookie = st.headers.get('set-cookie').split(';', 1)[0];
        const submit = await fetchT('/api/draft-jobs', {
            method: 'POST',
            headers: {
                ...mutationH(),
                Cookie: setCookie,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(paperPayload())
        });
        assert.equal(submit.status, 202);
        const { id } = await submit.json();
        const job = await pollDraft(fetchT, id);
        assert.equal(job.status, 'ready');
        assert.equal(job.draft.body.recorded.kind, 'numeric');
        assert.equal(job.draft.body.recorded.value, 12.5);
        assert.equal((await fetchT('/api/draft-jobs/' + id, {
            headers: {
                Authorization: 'Bearer ' + hex64('f')
            }
        })).status, 404);
        assert.equal((await fetchT('/api/draft-jobs', {
            method: 'POST'
        })).status, 403);
        assert.equal((await fetchT('/api/draft', {
            method: 'POST',
            headers: mutationH()
        })).status, 404);
        const xo = await fetchT('/api/draft-jobs', {
            method: 'POST',
            headers: {
                ...mutationH(),
                Origin: 'http://evil.example'
            },
            body: '{}'
        });
        assert.equal(xo.status, 403);
        const pre = await fetchT('/api/editions/' + id);
        assert.equal(pre.status, 404);
        const pub = await fetchT(`/api/draft-jobs/${id}/publish`, {
            method: 'POST',
            headers: {
                ...mutationH(),
                Cookie: setCookie
            }
        });
        assert.equal(pub.status, 200);
        const { id: publicId } = await pub.json();
        assert.notEqual(publicId, id);
        const anon = await fetchT(`/api/editions/${publicId}`);
        assert.equal(anon.status, 200);
        const edition = await anon.json();
        assert.ok(edition.digest);
        const pf = await fetchT(`/api/files/${publicId}`);
        assert.equal(pf.status, 404);
        assert.equal(edition.digest, job.draft.digest);
        assert.ok(!JSON.stringify(edition).includes('pdfBase64'));
        assert.ok(edition.body.sources.every((s)=>!Object.hasOwn(s, 'pages')));
        const empty = await fetchT('/api/draft-jobs', {
            method: 'POST',
            headers: {
                ...mutationH(),
                Cookie: setCookie,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                question: 'q',
                papers: []
            })
        });
        assert.equal(empty.status, 400);
        const many = await fetchT('/api/draft-jobs', {
            method: 'POST',
            headers: {
                ...mutationH(),
                Cookie: setCookie,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                question: 'q',
                papers: Array.from({
                    length: 11
                }, (_, i)=>({
                        id: hex64('a'),
                        title: 'x',
                        mode: 'excerpts',
                        pages: [
                            {
                                page: 1,
                                text: 't'
                            }
                        ]
                    }))
            })
        });
        assert.equal(many.status, 400);
        for (const count of [
            1,
            10
        ]){
            const receipt = String(count === 1 ? 3 : 4).repeat(64);
            const papers = Array.from({
                length: count
            }, (_, i)=>({
                    id: (i + 1).toString(16).repeat(64),
                    title: 'Paper ' + i,
                    mode: 'excerpts',
                    pages: [
                        {
                            page: 1,
                            text: specimenLines[i % 3]
                        }
                    ]
                }));
            const created = await fetchT('/api/draft-jobs', {
                method: 'POST',
                headers: mutationH({
                    Cookie: setCookie,
                    Authorization: 'Bearer ' + receipt,
                    'Content-Type': 'application/json'
                }),
                body: JSON.stringify({
                    question: 'Which results?',
                    papers
                })
            });
            assert.equal(created.status, 202);
            const bounded = await pollDraft(fetchT, (await created.json()).id, receipt);
            assert.equal(bounded.draft.body.sources.length, count);
        }
    } finally{
        await close();
        await rm(dir, {
            recursive: true,
            force: true
        });
    }
});
test('offline model returns 503', async ()=>{
    const dir = await mkdtemp(join(tmpdir(), 'off-'));
    const dead = {
        health: async ()=>false,
        processPaper: ()=>{
            throw new Error('offline');
        }
    };
    const s = await createAuthorServer({
        directory: dir,
        dist: resolve('dist'),
        model: dead
    });
    await new Promise((r)=>s.listen(0, '127.0.0.1', r));
    try {
        const base = `http://127.0.0.1:${s.address().port}`;
        const st = await fetch(`${base}/api/draft-status`);
        assert.equal(st.status, 200);
        const body = await st.json();
        assert.equal(body.online, false);
        const po = await fetch(`${base}/api/draft-jobs`, {
            method: 'POST',
            headers: {
                ...mutationH(),
                Origin: base,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(paperPayload())
        });
        assert.equal(po.status, 503);
    } finally{
        await new Promise((r)=>s.close(r));
        await rm(dir, {
            recursive: true,
            force: true
        });
    }
});
