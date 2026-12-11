import { chromium } from 'playwright-core';
import assert from 'assert/strict';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { createAuthorServer } from '../server/public-author.mjs';
import { fixtureModel, specimenLines } from '../tests/public-fixtures.mjs';
import { readFull } from '../server/public-pdf.mjs';
const args = process.argv.slice(2);
const channelArg = args.find((a)=>a.startsWith('--channel='));
const channel = channelArg ? channelArg.split('=')[1] : 'chrome';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-'));
const dist = path.resolve('dist');
let hold = false;
const onPaper = async (p, signal)=>{
    if (hold && !signal.aborted) await new Promise((r)=>signal.addEventListener('abort', r, {
            once: true
        }));
};
const server = await createAuthorServer({
    directory: path.join(tmpDir, 'state'),
    model: fixtureModel({
        readFull,
        onPaper
    }),
    dist
});
await new Promise((r)=>server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
    headless: true,
    channel
});
let context, page, errors = [];
browser.on('context', (c)=>c.on('page', (p)=>p.on('pageerror', (e)=>errors.push(e.message))));
try {
    context = await browser.newContext({
        viewport: {
            width: 1280,
            height: 900
        }
    });
    page = await context.newPage();
    page.on('pageerror', (e)=>errors.push(e.message));
    const sent = [];
    page.on('request', (r)=>{
        if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/draft-jobs') sent.push(r.postDataJSON());
    });
    const pdfPaths = [];
    for (const [i, name] of [
        'Alder.pdf',
        'Birch.pdf',
        'Rain.pdf'
    ].entries()){
        const p = path.join(tmpDir, name), printer = await context.newPage();
        await printer.setContent('<html lang="en"><body><p>' + specimenLines[i] + '</p></body></html>');
        await printer.pdf({
            path: p
        });
        await printer.close();
        pdfPaths.push(p);
    }
    await page.goto(`${base}/app.html#/create`);
    await page.waitForSelector('input[data-testid="public-pdfs"]');
    await page.getByTestId('public-pdfs').setInputFiles(pdfPaths);
    const details = await page.getByTestId('public-pdfs').evaluate((el)=>[
            ...el.files
        ].length);
    assert.equal(details, 3, 'Three PDFs attached');
    await page.locator('.lp-paper').nth(2).waitFor();
    assert.equal(sent.length, 0, 'No PDF transmission on selection');
    await page.locator('[data-testid="public-submit"]').click();
    await page.getByRole('heading', {
        name: 'Play the comparison'
    }).waitFor();
    assert.equal(sent.length, 1);
    assert.ok(sent[0].papers.every((p)=>p.mode === 'excerpts' && !Object.hasOwn(p, 'pdfBase64') && p.pages[0].page === 1));
    const predictBtn = page.getByRole('button', {
        name: 'Calculate'
    });
    await predictBtn.click();
    await page.waitForSelector('[data-testid="result"]');
    const resultText = await page.getByTestId('result').textContent();
    assert.ok(resultText.includes('+12.5 percentage points'), 'Result includes 12.5pp');
    const evidence = process.env.LP_EVIDENCE || tmpDir;
    fs.mkdirSync(evidence, {
        recursive: true
    });
    await page.getByTestId('result').scrollIntoViewIfNeeded();
    await page.getByTestId('public-draft').screenshot({
        path: path.join(evidence, 'comparison.png')
    });
    const originalDownload = page.waitForEvent('download');
    await page.getByRole('button', {
        name: 'Download work',
        exact: true
    }).click();
    await (await originalDownload).saveAs(path.join(evidence, 'device-comparison.lpaper.json'));
    for (const p of pdfPaths)if (path.dirname(p) !== evidence) fs.copyFileSync(p, path.join(evidence, path.basename(p)));
    const birchCb = page.getByRole('checkbox', {
        name: 'Include Birch.pdf'
    });
    await birchCb.uncheck();
    await predictBtn.click();
    const noLink = await page.getByTestId('result').textContent();
    assert.match(noLink, /No verified link/);
    assert.equal(await page.getByTestId('result').getAttribute('data-kind'), 'no-link');
    await birchCb.check();
    await predictBtn.click();
    const restored = await page.getByTestId('result').textContent();
    assert.ok(restored.includes('+12.5 percentage points'), 'Restored 12.5');
    await birchCb.uncheck();
    await page.getByTestId('byline').fill('Second reader');
    const dlPromise = page.waitForEvent('download');
    await page.getByTestId('challenge').click();
    const dl = await dlPromise;
    const challengePath = path.join(tmpDir, 'challenge.json');
    await dl.saveAs(challengePath);
    const challenge = JSON.parse(fs.readFileSync(challengePath, 'utf8')), challengeData = challenge.body;
    assert.equal(challenge.version, 2);
    assert.equal(challengeData.prediction, 'Calculate');
    assert.equal(challengeData.recorded.kind, 'no-link');
    fs.copyFileSync(challengePath, path.join(evidence, 'withdrawn-challenge.lpaper.json'));
    assert.equal(challengeData.activeIds.length, 2, 'Two active IDs');
    assert.ok(challengeData.recorded, 'Recorded present');
    assert.ok(challengeData.parent, 'Parent exists');
    assert.equal(challengeData.byline, 'Second reader', 'Byline match');
    await page.getByTestId('publish').click();
    await page.waitForSelector('[data-testid="edition-link"]');
    const editionHref = await page.getByTestId('edition-link').getAttribute('href');
    const privateId = await page.evaluate(()=>JSON.parse(sessionStorage.getItem('lp-job')).id);
    assert.match(editionHref, /^#\/edition\/[0-9a-f]{32}$/);
    assert.notEqual(editionHref.split('/').at(-1), privateId);
    const pubBrowser = await chromium.launch({
        headless: true,
        channel
    });
    const pubCtx = await pubBrowser.newContext();
    const pubPage = await pubCtx.newPage();
    await pubPage.goto(base + '/app.html' + editionHref);
    await pubPage.getByTestId('independent-check').waitFor();
    const pubText = await pubPage.getByTestId('independent-check').innerText();
    assert.ok(pubText.includes('match'), 'Public edition independent match');
    await pubPage.getByRole('button', {
        name: 'Calculate',
        exact: true
    }).click();
    assert.match(await pubPage.getByTestId('result').innerText(), /\+12\.5 percentage points/);
    await pubPage.evaluate(()=>window.scrollTo(0, 0));
    await pubPage.screenshot({
        path: path.join(evidence, 'reader.png'),
        fullPage: true,
        animations: 'disabled'
    });
    await pubBrowser.close();
    const indCtx = await browser.newContext();
    const indPage = await indCtx.newPage();
    await indPage.route('**/api/**', (r)=>r.abort());
    await indPage.goto(`${base}/app.html#/create`);
    await indPage.getByText('Open a saved work', {
        exact: true
    }).click();
    await indPage.getByTestId('public-import-file').waitFor();
    await indCtx.setOffline(true);
    await indPage.getByTestId('public-import-file').setInputFiles(challengePath);
    await indPage.waitForURL(/#\/comparison\//);
    await indPage.getByTestId('independent-check').waitFor();
    assert.match(await indPage.getByTestId('independent-check').innerText(), /matches an independent calculation/);
    await indPage.getByRole('button', {
        name: 'No link',
        exact: true
    }).click();
    assert.equal(await indPage.getByTestId('result').getAttribute('data-kind'), 'no-link');
    await indPage.getByRole('checkbox', {
        name: 'Include Birch.pdf'
    }).check();
    assert.match(await indPage.getByTestId('result').innerText(), /\+12\.5 percentage points/);
    assert.equal(await indPage.evaluate(()=>navigator.onLine), false);
    const first = challengeData.sources[0].id;
    const original = indPage.locator('input[data-src="' + first + '"]');
    await indCtx.setOffline(false);
    const disclosure = original.locator('xpath=ancestor::details[1]');
    if (await disclosure.count() && !await disclosure.evaluate((el)=>el.open)) await disclosure.locator('summary').click();
    await original.setInputFiles(pdfPaths[0]);
    await indPage.locator('[data-badge="' + first + '"][data-status="verified"]').waitFor();
    await indPage.getByTestId('inspect-original').click();
    await indPage.locator('[data-testid="page-view"][data-highlight="found"][data-page="1"]').waitFor();
    await original.setInputFiles(pdfPaths[1]);
    await indPage.locator('[data-badge="' + first + '"][data-status="unverified"]').waitFor();
    await indCtx.close();
    const rmCtx = await browser.newContext({
        viewport: {
            width: 390,
            height: 844
        },
        reducedMotion: 'reduce'
    });
    const rmPage = await rmCtx.newPage();
    await rmPage.goto(`${base}/app.html#/create`);
    await rmPage.waitForSelector('[data-testid="public-pdfs"]');
    const overflow = await rmPage.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth);
    assert.ok(overflow, 'No horizontal overflow at 390px reducedMotion');
    await rmPage.keyboard.press('Tab');
    const focused = await rmPage.evaluate(()=>document.activeElement?.tagName);
    assert.ok([
        'A',
        'INPUT',
        'BUTTON',
        'SUMMARY'
    ].includes(focused), 'Tab focuses an actionable control');
    await rmCtx.close();
    const consentCtx = await browser.newContext();
    const consent = await consentCtx.newPage();
    consent.on('pageerror', (e)=>errors.push(e.message));
    await consent.goto(base + '/app.html#/create');
    await consent.getByTestId('public-pdfs').setInputFiles(pdfPaths.slice(0, 2));
    await consent.locator('.lp-paper').first().locator('summary').click();
    await consent.getByTestId('public-full-0').check();
    const posted = consent.waitForRequest((r)=>r.method() === 'POST' && r.url().endsWith('/api/draft-jobs'));
    await consent.getByTestId('public-submit').click();
    const payload = (await posted).postDataJSON();
    assert.equal(payload.papers[0].mode, 'full');
    assert.ok(payload.papers[0].pdfBase64);
    assert.equal(payload.papers[1].mode, 'excerpts');
    assert.ok(!Object.hasOwn(payload.papers[1], 'pdfBase64'));
    if (process.env.LIVING_PAPER_LANDRUN) {
        await consent.getByRole('button', {
            name: 'Calculate',
            exact: true
        }).click();
        assert.match(await consent.getByTestId('result').innerText(), /\+12\.5 percentage points/);
    }
    await consentCtx.close();
    const cancelCtx = await browser.newContext(), cancelPage = await cancelCtx.newPage();
    cancelPage.on('pageerror', (e)=>errors.push(e.message));
    hold = true;
    await cancelPage.goto(base + '/app.html#/create');
    await cancelPage.getByTestId('public-pdfs').setInputFiles(pdfPaths[0]);
    await cancelPage.getByTestId('public-submit').click();
    await cancelPage.getByTestId('public-cancel').waitFor();
    const saved = await cancelPage.evaluate(()=>JSON.parse(sessionStorage.getItem('lp-job')));
    await cancelPage.reload();
    await cancelPage.getByTestId('public-cancel').click();
    await cancelPage.getByText('Draft cancelled and deleted.').waitFor();
    assert.equal((await cancelCtx.request.get(base + '/api/draft-jobs/' + saved.id, {
        headers: {
            Authorization: 'Bearer ' + saved.receipt
        }
    })).status(), 404);
    hold = false;
    await cancelCtx.close();
    assert.deepEqual(errors, []);
    assert.equal(sent.length, 1);
    const summary = {
        channel,
        fixture: 'controlled extraction',
        papers: 3,
        excerptPapers: sent[0].papers.length,
        originalPercentagePoints: 12.5,
        afterWithdrawal: challengeData.recorded.kind,
        originalReattached: true,
        wrongOriginalRefused: true,
        citedPageHighlighted: true,
        explicitFullMode: true,
        fullFileComputed: !!process.env.LIVING_PAPER_LANDRUN,
        cancelAfterReload: true,
        publicEditionOpened: true,
        freshReaderWithApiBlocked: true,
        importAndReplayWhileOffline: true,
        viewport: 390,
        pageErrors: errors
    };
    fs.writeFileSync(path.join(evidence, 'result.json'), JSON.stringify(summary, null, 2) + '\n');
    console.log(JSON.stringify(summary));
} finally{
    await context?.close().catch(()=>{});
    await browser?.close().catch(()=>{});
    await new Promise((r)=>server.close(r));
    fs.rmSync(tmpDir, {
        recursive: true,
        force: true
    });
}
