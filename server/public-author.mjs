import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openJobs } from './public-jobs.mjs';
import { createModel } from './public-model.mjs';
import { readFull } from './public-pdf.mjs';
import { validateSubmission, readJson, IntakeError } from './public-intake.mjs';
import { serveAsset } from './public-assets.mjs';
import { sealComparison } from '../public/core/paper-comparison.js';
const built = fileURLToPath(new URL('../dist', import.meta.url));
const defaultDir = join(homedir(), '.local', 'state', 'living-paper-author');
export async function createAuthorServer({ directory = defaultDir, dist = built, model = createModel({
    readFull
}), ttlMs = 23 * 3600000, externalOrigin = '' } = {}) {
    if (externalOrigin && (new URL(externalOrigin).protocol !== 'https:' || new URL(externalOrigin).origin !== externalOrigin)) throw new Error('Public origin must be an HTTPS origin.');
    const assets = resolve(dist), privateDir = resolve(directory);
    if (privateDir === assets || privateDir.startsWith(assets + '/')) throw new Error('Job files must be outside the site.');
    const jobs = await openJobs({
        directory: privateDir,
        ttlMs: Math.min(23 * 3600000, ttlMs),
        processPaper: model.processPaper,
        assemble: ({ sources, question })=>sealComparison({
                sources,
                question
            })
    });
    const windows = new Map();
    function allowed(key, limit) {
        const now = Date.now();
        for (const [k, v] of windows)if (v.end <= now) windows.delete(k);
        const row = windows.get(key) ?? {
            count: 0,
            end: now + 60000
        };
        windows.set(key, row);
        return ++row.count <= limit;
    }
    const server = createServer(async (req, res)=>{
        const reply = (status, obj)=>{
            res.writeHead(status, {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'no-store'
            });
            res.end(JSON.stringify(obj));
        };
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
        try {
            const pathname = new URL(req.url, 'http://localhost').pathname;
            if (!pathname.startsWith('/api/')) return await serveAsset(req, res, assets, pathname);
            const method = req.method;
            const loopOrigin = 'http://' + req.headers.host;
            const localHost = /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(req.headers.host || '');
            const origin = req.headers.origin;
            if (origin && !(localHost && origin === loopOrigin) && !(externalOrigin && origin === externalOrigin)) return reply(403, {
                error: 'Origin refused.'
            });
            if ([
                'POST',
                'DELETE'
            ].includes(method) && (!origin || req.headers['x-living-paper'] !== 'draft')) return reply(403, {
                error: 'A same-origin authoring request is required.'
            });
            if (!allowed(req.socket.remoteAddress, 300)) return reply(429, {
                error: 'Please try again shortly.'
            });
            let visitor = /(?:^|;\s*)lpv=([a-f0-9]{32})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
            if (!visitor) {
                visitor = randomBytes(16).toString('hex');
                res.setHeader('Set-Cookie', 'lpv=' + visitor + '; Path=/; HttpOnly; SameSite=Strict' + (externalOrigin ? '; Secure' : ''));
            }
            if (method === 'GET' && pathname === '/api/draft-status') return reply(200, {
                publicAuthor: true,
                online: await model.health(),
                maxPapers: 10
            });
            const edition = /^\/api\/editions\/([0-9a-f]{32})$/.exec(pathname);
            if (edition && method === 'GET') {
                const work = await jobs.edition(edition[1]);
                return reply(work ? 200 : 404, work ?? {
                    error: 'Edition unavailable.'
                });
            }
            const job = /^\/api\/draft-jobs(?:\/([0-9a-f]{32})(\/publish)?)?$/.exec(pathname);
            if (!job) return reply(404, {
                error: 'Unknown route.'
            });
            const receipt = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
            if (!receipt) return reply(404, {
                error: 'Private draft unavailable.'
            });
            let result;
            if (!job[1] && method === 'POST') {
                if (!allowed('intake:' + visitor, 12)) return reply(429, {
                    error: 'Please wait before submitting again.'
                });
                if (!await model.health()) return reply(503, {
                    error: 'Drafting is offline. You can still open a saved work.'
                });
                const input = validateSubmission(await readJson(req));
                input.question = input.question.trim() || 'Which findings can be compared?';
                result = await jobs.submit(visitor, receipt, input);
            } else if (job[1] && !job[2] && method === 'GET') result = await jobs.get(job[1], receipt);
            else if (job[1] && !job[2] && method === 'DELETE') result = await jobs.cancel(job[1], receipt);
            else if (job[2] && method === 'POST') result = await jobs.publish(job[1], receipt);
            else return reply(405, {
                error: 'Method unavailable.'
            });
            if (!result) return reply(404, {
                error: 'Private draft unavailable.'
            });
            if (result.error && Number.isInteger(result.error)) return reply(result.error, {
                error: 'Submission unavailable. Check the active draft or try again later.'
            });
            return reply(!job[1] ? 202 : 200, result);
        } catch (e) {
            if (!res.headersSent) reply(e instanceof IntakeError ? e.status : 500, {
                error: e instanceof IntakeError ? e.message : 'Could not complete the request.'
            });
            else res.end();
        }
    });
    server.on('close', ()=>jobs.close());
    return server;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const port = Number(process.env.PORT || 4186);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port.');
    const server = await createAuthorServer({
        directory: process.env.LIVING_PAPER_JOB_DIR,
        externalOrigin: process.env.LIVING_PAPER_PUBLIC_ORIGIN
    });
    server.listen(port, '127.0.0.1', ()=>console.log('Living Paper authoring is listening on loopback port ' + port + '.'));
}
