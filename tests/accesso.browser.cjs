const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { intercettaAccesso, uid } = require('./accesso-mock.cjs');

async function verificaAccesso() {
    const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
    try {
        const pagina = await browser.newPage({ viewport: { width: 390, height: 850 } });
        const errori = [];
        const inattese = [];
        const letture = [];
        let configurato = '';
        let attesa;
        let authRichiesto = 0;
        pagina.on('pageerror', errore => errori.push(errore.message));
        await pagina.route('**/*', async route => {
            const req = route.request();
            const url = new URL(req.url());
            if (url.pathname.endsWith('/firebase-auth.js')) authRichiesto++;
            if (await intercettaAccesso(route, { iniziale: null, configurato })) return;
            if (url.hostname === 'localhost') {
                const file = url.pathname.endsWith('/') ? 'index.html' : url.pathname.replace(/^\/(?:prefisso\/)?/, '');
                const contentType = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' :
                    file.endsWith('.png') ? 'image/png' : 'text/javascript';
                return route.fulfill({ contentType, body: await fs.readFile(path.join(__dirname, '..', file)) });
            }
            if (url.hostname === 'www.gstatic.com' && url.pathname.endsWith('/firebase-app.js')) {
                return route.fulfill({ contentType: 'text/javascript', body: 'export const initializeApp = () => ({});' });
            }
            if (url.hostname === 'www.gstatic.com' && url.pathname.endsWith('/firebase-firestore.js')) {
                return route.fulfill({ contentType: 'text/javascript', body: `
                    export const getFirestore = () => ({});
                    export const collection = () => ({});
                    export const doc = () => {};
                    export const getDocsFromServer = async () => {
                        await window.registraLettura();
                        window.letturaConclusa = (window.letturaConclusa || 0) + 1;
                        return { docs: [{ id: 'singola', data: () => ({ titolo: '<img src=x onerror=alert(1)> Libro simulato' }) }] };
                    };
                    export const addDoc = async () => { await window.registraLettura('scrittura'); };
                    export const updateDoc = addDoc;
                ` });
            }
            inattese.push(url.href);
            return route.abort();
        });
        await pagina.exposeFunction('registraLettura', tipo => {
            letture.push(tipo || 'catalogo');
            return attesa;
        });
        const stato = pagina.locator('#stato-accesso');
        const area = pagina.locator('#area-riservata');
        const logo = pagina.locator('.identita-sito img');
        await pagina.goto('http://localhost:3000/prefisso/');
        await stato.getByText(/amministratore non configurato/).waitFor();
        assert.equal(await logo.evaluate(img => img.naturalWidth), 96);
        assert.equal(await logo.getAttribute('alt'), '');
        assert.equal(await logo.getAttribute('src'), './src/img/gatto-testata.png');
        for (const [width, lato] of [[320, 48], [390, 48], [1280, 58]]) {
            await pagina.setViewportSize({ width, height: 850 });
            const { width: w, height: h } = await logo.boundingBox();
            assert.deepEqual([w, h], [lato, lato]);
            assert(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
        await pagina.setViewportSize({ width: 390, height: 850 });
        assert.equal(authRichiesto, 0);
        assert.equal(await area.isVisible(), false);
        assert.deepEqual(letture, []);

        configurato = uid;
        await pagina.goto('http://localhost:3000/');
        const accedi = pagina.getByRole('button', { name: 'Accedi con Google' });
        await accedi.waitFor();
        assert.equal(await area.isVisible(), false);
        await pagina.locator('#btn-esporta-catalogo').evaluate(btn => btn.click());
        await pagina.locator('#btn-nuova-copia').evaluate(btn => btn.click());
        assert.deepEqual(letture, []);
        const cartella = process.env.IRENUS_DEMO_DIR;
        if (cartella) await pagina.screenshot({ path: path.join(cartella, 'accesso-riservato-390.png') });

        await pagina.evaluate(() => window.cambiaUtenteSimulato('estraneo'));
        await stato.getByText(/Accesso negato/).waitFor();
        assert.equal(await area.isVisible(), false);
        assert.deepEqual(letture, []);
        await pagina.evaluate(id => window.cambiaUtenteSimulato(id, 'password'), uid);
        await stato.getByText(/necessario accedere con Google/).waitFor();
        assert.deepEqual(letture, []);
        const esci = pagina.getByRole('button', { name: 'Esci', exact: true });
        await esci.click();

        await accedi.click();
        await pagina.locator('.libro').waitFor();
        assert.match(await pagina.locator('.libro h3').innerText(), /<img src=x onerror=alert\(1\)> Libro simulato/);
        assert.equal(await pagina.locator('.libro h3 img').count(), 0);
        await pagina.locator('.libro .scheda-btn').click();
        assert.equal(await pagina.locator('.scheda-titolo h2 img').count(), 0);
        assert.deepEqual(letture, ['catalogo']);
        await pagina.evaluate(() => window.cambiaUtenteSimulato('estraneo'));
        assert.equal(await area.isVisible(), false);
        assert.equal(await pagina.locator('.scheda-overlay, .libro').count(), 0);
        assert.deepEqual(await pagina.evaluate(() => window.irenusCopie), []);
        await esci.click();

        let sblocca;
        attesa = new Promise(risolvi => { sblocca = risolvi; });
        await accedi.click();
        await esci.click();
        sblocca();
        await pagina.waitForFunction(() => window.letturaConclusa === 2);
        await accedi.waitFor();
        assert.deepEqual(await pagina.evaluate(() => window.irenusCopie), []);
        assert.equal(await pagina.locator('.libro').count(), 0);
        assert.equal(await area.isVisible(), false);
        assert.deepEqual(letture, ['catalogo', 'catalogo']);
        assert.deepEqual(errori, []);
        assert.deepEqual(inattese, []);

        const statica = await browser.newPage();
        await statica.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.hostname !== 'localhost') return route.abort();
            const file = url.pathname.endsWith('/') ? 'index.html' : url.pathname.slice(1);
            const contentType = { '.html': 'text/html', '.css': 'text/css', '.png': 'image/png' }[path.extname(file)] || 'text/javascript';
            return route.fulfill({ contentType, body: await fs.readFile(path.join(__dirname, '..', file)) });
        });
        await statica.goto('http://localhost:3000/');
        assert.equal(await statica.locator('.identita-sito img').evaluate(img => img.naturalWidth), 96);
        assert.equal(await statica.locator('#area-riservata').isVisible(), false);
        await statica.getByText(/Servizio di accesso non disponibile/).waitFor();
        console.log('PASS accesso: configurazione assente, anonimo, estraneo, provider errato, login Google simulato, pulizia e logout durante la lettura, logo statico.');
    } finally {
        await browser.close();
    }
}

verificaAccesso().catch(errore => { console.error(errore); process.exitCode = 1; });
