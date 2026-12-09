const { intercettaAccesso } = require('./accesso-mock.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');

async function verificaDownload() {
    const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
    try {
        const pagina = await browser.newPage({ acceptDownloads: true, viewport: { width: 390, height: 850 } });
        const inattese = [];
        let queryBackup = 0;
        const lettura = '2026-12-09T10:00:00.123456Z';
        await pagina.route('**/*', async route => {
            if (await intercettaAccesso(route)) return;
            const req = route.request();
            const url = new URL(req.url());
            if (url.hostname === 'localhost') {
                const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
                const contentType = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : 'text/javascript';
                if (file === 'favicon.png') return route.fulfill({ contentType: 'image/png', body: await fs.readFile(path.join(__dirname, '..', file)) });
                return route.fulfill({ contentType, body: await fs.readFile(path.join(__dirname, '..', file)) });
            }
            if (url.hostname === 'www.gstatic.com' && url.pathname.endsWith('/firebase-app.js')) {
                return route.fulfill({ contentType: 'text/javascript', body: 'export const initializeApp = () => ({});' });
            }
            if (url.hostname === 'www.gstatic.com' && url.pathname.endsWith('/firebase-firestore.js')) {
                return route.fulfill({ contentType: 'text/javascript', body: `
                    export const getFirestore = () => ({});
                    export const collection = () => ({});
                    export const getDocsFromServer = async () => ({ docs: [] });
                    export const doc = () => {};
                    export const addDoc = () => { throw Error('Scrittura inattesa'); };
                    export const updateDoc = addDoc;
                ` });
            }
            if (url.hostname === 'firestore.googleapis.com' && url.pathname.endsWith('/documents:runQuery')) {
                assert.equal(req.method(), 'POST');
                assert.equal(req.headers().authorization, 'Bearer token-simulato-amministratore-simulato');
                assert.deepEqual(req.postDataJSON(), { structuredQuery: { from: [{ collectionId: 'libri' }] } });
                queryBackup++;
                const radice = url.pathname.slice(4, -':runQuery'.length);
                return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: [{
                    readTime: lettura,
                    document: { name: radice + '/libri/solo-backup', fields: { costo: { integerValue: '9007199254740993' } },
                        createTime: lettura, updateTime: lettura }
                }, { readTime: lettura, done: true }] });
            }
            inattese.push(url.href);
            return route.abort();
        });

        await pagina.goto('http://localhost:3000/');
        await pagina.locator('#search-filter').fill('Nessuna corrispondenza');
        const [download] = await Promise.all([
            pagina.waitForEvent('download'), pagina.locator('#btn-esporta-catalogo').click()
        ]);
        assert.match(download.suggestedFilename(), /^irenus-backup-.*\.json$/);
        const contenuto = await fs.readFile(await download.path());
        assert.equal(JSON.parse(contenuto).documenti[0].campi.costo.integerValue, '9007199254740993');
        const file = pagina.locator('#file-verifica-backup');
        await file.setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: contenuto });
        await pagina.getByText(/Backup integro: 1 documenti/).waitFor();
        await file.setInputFiles({ name: 'alterato.json', mimeType: 'application/json',
            buffer: Buffer.from(contenuto.toString().replace('9007199254740993', '9007199254740992')) });
        await pagina.getByText(/Impronta SHA-256 non corrispondente/).waitFor();
        assert.equal(queryBackup, 1);
        assert.deepEqual(inattese, []);
        console.log('PASS backup Chromium: download integrale tipizzato, verifica locale e rifiuto del file alterato.');
    } finally {
        await browser.close();
    }
}

verificaDownload().catch(errore => { console.error(errore); process.exitCode = 1; });
