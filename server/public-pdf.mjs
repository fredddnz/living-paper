import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { accessSync, constants } from 'node:fs';
const ALLOWED = new Set([
    '/usr/bin/pdftotext',
    '/usr/bin/pdftoppm'
]);
const MAX_OUT = 8_388_608, MAX_TEXT = 12_000, MAX_OCR = 4, TIMEOUT_MS = 24_000;
function assertBin(p) {
    if (!ALLOWED.has(p) && p !== resolve(process.env.LIVING_PAPER_OCR_ROOT || '/dev/null', 'usr/bin/tesseract')) throw new Error('disallowed binary');
}
function assertLandrun() {
    const lr = process.env.LIVING_PAPER_LANDRUN;
    if (!lr) throw new Error('LIVING_PAPER_LANDRUN not set');
    try {
        accessSync(lr, constants.X_OK);
    } catch  {
        throw new Error('landrun not executable');
    }
    return lr;
}
function buildArgs(binary, args, landrun) {
    const ocrRoot = process.env.LIVING_PAPER_OCR_ROOT;
    const pre = [
        '/usr/bin/systemd-run',
        '--user',
        '--quiet',
        '--wait',
        '--collect',
        '--pipe',
        '--property=NoNewPrivileges=yes',
        '--property=RestrictAddressFamilies=AF_UNIX',
        '--property=SystemCallFilter=~socket socketpair',
        '--property=LimitCPU=20',
        '--property=MemoryMax=640M',
        '--property=TasksMax=32',
        '--property=RuntimeMaxSec=25',
        landrun,
        '--rox',
        '/usr',
        '--ro',
        '/etc/fonts',
        '--ro',
        '/etc/ld.so.cache'
    ];
    if (ocrRoot && binary.includes('tesseract')) {
        pre.push('--rox', ocrRoot, '--env', `LD_LIBRARY_PATH=${resolve(ocrRoot, 'usr/lib/x86_64-linux-gnu')}`, '--env', `TESSDATA_PREFIX=${resolve(ocrRoot, 'usr/share/tesseract-ocr/5/tessdata')}`);
    }
    return [
        ...pre,
        '--',
        binary,
        ...args
    ];
}
function run(builtArgs, stdinBuf, signal) {
    return new Promise((res, rej)=>{
        if (builtArgs[0] !== '/usr/bin/systemd-run') return rej(new Error('unauthorized runner'));
        const child = spawn(builtArgs[0], builtArgs.slice(1), {
            stdio: [
                'pipe',
                'pipe',
                'pipe'
            ],
            env: {
                PATH: '/usr/bin:/bin',
                XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR,
                DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS
            }
        });
        const out = [];
        let size = 0, err = '', killed = false;
        const t = setTimeout(()=>{
            killed = true;
            child.kill('SIGKILL');
        }, TIMEOUT_MS);
        const onAbort = ()=>{
            killed = true;
            child.kill('SIGKILL');
        };
        if (signal) signal.addEventListener('abort', onAbort, {
            once: true
        });
        child.stdout.on('data', (d)=>{
            size += d.length;
            if (size > MAX_OUT) onAbort();
            else out.push(d);
        });
        if (signal?.aborted) onAbort();
        child.stderr.on('data', (d)=>{
            err += d;
            if (err.length > 4096) child.stderr.destroy();
        });
        child.stdin.on('error', ()=>{});
        child.on('error', (e)=>{
            clearTimeout(t);
            signal?.removeEventListener('abort', onAbort);
            rej(e);
        });
        child.on('close', (code)=>{
            clearTimeout(t);
            signal?.removeEventListener('abort', onAbort);
            if (killed) return rej(new Error('timeout or aborted'));
            if (code !== 0) return rej(new Error('sandbox exit'));
            res(Buffer.concat(out));
        });
        if (stdinBuf) {
            try {
                child.stdin.end(stdinBuf);
            } catch  {}
        } else child.stdin.end();
    });
}
async function ocrPage(buffer, pageNum, landrun, signal) {
    const ocrRoot = resolve(process.env.LIVING_PAPER_OCR_ROOT);
    const tess = resolve(ocrRoot, 'usr/bin/tesseract');
    assertBin(tess);
    const pngArgs = [
        '/usr/bin/pdftoppm',
        `-f`,
        String(pageNum),
        `-l`,
        String(pageNum),
        '-singlefile',
        '-scale-to',
        '1300',
        '-gray',
        '-png',
        '-'
    ];
    const pngBuilt = buildArgs('/usr/bin/pdftoppm', pngArgs.slice(1), landrun);
    const png = await run(pngBuilt, buffer, signal).catch(()=>null);
    if (!png) return '';
    const tessBuilt = buildArgs(tess, [
        '-',
        'stdout',
        '-l',
        'eng',
        '--psm',
        '3'
    ], landrun);
    const text = await run(tessBuilt, png, signal).catch(()=>'');
    return text.toString('utf8').trim().slice(0, MAX_TEXT);
}
export async function readFull(buffer, signal) {
    const landrun = assertLandrun();
    const args = [
        '-layout',
        '-f',
        '1',
        '-l',
        '40',
        '-',
        '-'
    ];
    const built = buildArgs('/usr/bin/pdftotext', args, landrun);
    const raw = await run(built, buffer, signal);
    const pages = raw.toString('utf8').split('\f');
    if (pages.length && pages[pages.length - 1].trim() === '') pages.pop();
    const ocrEnabled = !!process.env.LIVING_PAPER_OCR_ROOT;
    let ocrCount = 0;
    const results = [];
    for(let i = 0; i < pages.length; i++){
        let text = (pages[i] || '').trim().slice(0, MAX_TEXT);
        let method = 'text';
        if (!text && ocrEnabled && ocrCount < MAX_OCR) {
            ocrCount++;
            text = await ocrPage(buffer, i + 1, landrun, signal);
            if (text) method = 'ocr';
        }
        results.push({
            page: i + 1,
            text,
            method
        });
    }
    return results;
}
