import { jobFiles } from './job-files.mjs';
import { homedir } from 'os';
import { join, resolve } from 'path';
import { fileURLToPath } from 'url';
export async function expirePrivate(directory, now = Date.now(), ttl = 23 * 3600000) {
    const store = await jobFiles(directory);
    const ids = await store.ids();
    let n = 0;
    for (const id of ids){
        const r = await store.load(id);
        if (r && Number.isFinite(r.createdAt) && now - r.createdAt >= ttl) {
            await store.remove(id);
            n++;
        }
    }
    return n;
}
const self = fileURLToPath(import.meta.url);
const target = process.argv[1] && resolve(process.argv[1]);
if (self === target) {
    const dir = process.env.LIVING_PAPER_JOB_DIR || join(homedir(), '.local', 'state', 'living-paper-author');
    expirePrivate(dir).then((c)=>console.log(`expired:${c}`));
}
