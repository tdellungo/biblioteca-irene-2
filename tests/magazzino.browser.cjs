const { intercettaAccesso } = require('./accesso-mock.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
const path = require('node:path');

const radice = path.resolve(__dirname, '..');
const copie = [
    { id: 'basso', titolo: 'Libro economico', stato: 'vendita', dataAcquisto: '2026-12-01', prezzoAcquisto: 5, stimaValore: 12 },
    { id: 'ignoto', titolo: 'Libro senza costo', stato: 'vendita', dataAcquisto: '2026-12-01' },
    { id: 'alto', titolo: 'Libro costoso', stato: 'vendita', dataAcquisto: '2026-12-01', prezzoAcquisto: 30, stimaValore: 0 },
    { id: 'anziano', titolo: 'Libro senza data effettiva', stato: 'vendita', creato: '2022-01-01', prezzoAcquisto: 0 },
    { id: 'personale', titolo: 'Libro personale', stato: 'collezione', prezzoAcquisto: 50 },
    { id: 'ceduto', titolo: 'Libro ceduto', stato: 'ceduto', dataAcquisto: '2026-12-01', creato: '2026-12-01', dataCessione: '2026-12-03', prezzoAcquisto: 10, prezzoCessione: 30 },
    { id: 'prima', titolo: 'Libro ceduto a novembre', stato: 'ceduto', dataAcquisto: '2026-10-25', creato: '2026-10-25', dataCessione: '2026-11-02', prezzoAcquisto: 20, prezzoCessione: 25 },
    { id: 'senza-cessione', titolo: 'Libro ceduto senza data', stato: 'ceduto', dataAcquisto: '2026-11-01', creato: '2026-12-04' }
];

async function verificaMagazzino() {
    const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, timeout: 15000 });
    try {
        const pagina = await browser.newPage({ timezoneId: 'Europe/Rome', serviceWorkers: 'block', hasTouch: true });
        const errori = [];
        const richiesteEsterne = [];
        pagina.on('pageerror', errore => errori.push(errore.message));
        await pagina.clock.setFixedTime(new Date('2026-12-07T12:00:00Z'));
        await pagina.route('**/*', async route => {
            if (await intercettaAccesso(route)) return;
            const url = new URL(route.request().url());
            if (url.hostname === 'irenus.test') {
                const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
                const body = await fs.readFile(path.join(radice, file));
                const contentType = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : 'text/javascript';
                return route.fulfill({ body, contentType });
            }
            if (url.hostname === 'www.gstatic.com' && url.pathname.endsWith('firebase-app.js')) {
                return route.fulfill({ body: 'export const initializeApp = () => ({});', contentType: 'text/javascript' });
            }
            if (url.hostname === 'www.gstatic.com' && url.pathname.endsWith('firebase-firestore.js')) {
                const body = `
                    window.letture = 0;
                    window.scritture = [];
                    const copie = ${JSON.stringify(copie)};
                    export const getFirestore = () => ({});
                    export const collection = () => ({});
                    export const getDocsFromServer = async () => {
                        window.letture++;
                        return { docs: copie.map(({ id, ...dati }) => ({ id, data: () => dati })) };
                    };
                    export const doc = (...args) => args;
                    export const updateDoc = (...args) => window.scritture.push(args);
                    export const addDoc = (...args) => window.scritture.push(args);
                `;
                return route.fulfill({ body, contentType: 'text/javascript' });
            }
            richiesteEsterne.push(url.hostname);
            return route.abort();
        });

        await pagina.goto('http://irenus.test/');
        const libri = pagina.locator('.libro');
        await libri.first().waitFor();
        const cruscotto = () => pagina.getByRole('button', { name: 'Cruscotto', exact: true }).click();
        const magazzino = pagina.locator('#pannello-magazzino');
        const indicatori = magazzino.locator('#indicatori-magazzino');
        const grafici = magazzino.locator('#grafici-magazzino');
        const grafico = nome => grafici.locator('article').filter({ has: pagina.getByRole('heading', { name: nome, exact: true }) });
        const filtro = pagina.locator('#filtro-economico');
        const ricerca = pagina.locator('#search-filter');
        const titoli = () => libri.locator('h3').allTextContents();

        await ricerca.fill('Libro');
        await cruscotto();
        await pagina.getByRole('button', { name: 'Magazzino', exact: true }).click();
        for (const width of [1280, 390, 320]) {
            await pagina.setViewportSize({ width, height: width === 320 ? 720 : 850 });
            assert(await magazzino.isVisible());
            assert(await indicatori.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight),
                `I quattro indicatori devono essere visibili senza scorrere a ${width}px`);
            assert(await pagina.locator('.anello-magazzino').isVisible());
            assert(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow a ${width}px`);
        }
        assert.match(await magazzino.locator('#copertura-magazzino').innerText(), /4 in vendita, 1 in collezione personale, 3 cedute/);
        assert.match(await indicatori.innerText(), /35,00.*totale parziale/s);
        assert.match(await indicatori.innerText(), /50,00/);
        assert.match(await indicatori.innerText(), /12,00/);
        assert.equal(await indicatori.locator('article').count(), 4);
        const giacenze = grafico('Confronto delle giacenze e andamento del capitale');
        assert.match(await giacenze.innerText(), /2026-12-07: 4 copie.*2026-11-07: consistenza e capitale immobilizzato non determinabili/s);
        const analisi = pagina.getByRole('button', { name: 'Analisi', exact: true });
        await analisi.click();
        const tempi = pagina.locator('#tempi-vendita-analisi');
        const classifica = pagina.locator('#classifica-roi-analisi');
        const storico = pagina.locator('#classifica-roi-storica');
        const altiPrezzi = pagina.locator('#classifica-prezzi-storica');
        assert.match(await altiPrezzi.locator('li').first().innerText(), /Libro ceduto.*Acquisto 10,00.*ROI 200 %.*Vendita 30,00/s);
        assert.equal(await tempi.locator('.scorrimento-periodo').count(), 0);
        assert.equal(await storico.locator('.scorrimento-periodo, [data-passo]').count(), 0);
        assert.deepEqual(await storico.locator('li button').allTextContents(), ['Libro ceduto', 'Libro ceduto a novembre']);
        assert.match(await tempi.innerText(), /1 dalla data di inserimento, 0 a 0 giorni/);
        assert.match(await classifica.innerText(), /dicembre 2026.*Libro ceduto.*200 %/s);
        assert(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await tempi.getByRole('button', { name: 'Periodo precedente' }).click();
        assert.match(await tempi.locator('.periodo-grafico').innerText(), /novembre 2026/);
        assert.equal(await tempi.locator('[data-fascia="8-15"] strong').innerText(), '1');
        assert.match(await classifica.locator('.periodo-grafico').innerText(), /dicembre 2026/);
        await tempi.getByRole('button', { name: 'Periodo successivo' }).click();

        const superficie = classifica.locator('article');
        await superficie.scrollIntoViewIfNeeded();
        const box = await superficie.boundingBox();
        const x = Math.round(box.x + box.width / 2);
        const y = Math.round(box.y + 20);
        const touch = await pagina.context().newCDPSession(pagina);
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (const passo of [25, 50, 75]) {
            await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - passo, y }] });
        }
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        assert.match(await classifica.innerText(), /novembre 2026.*Libro ceduto a novembre.*25 %/s);
        assert.deepEqual(await storico.locator('li button').allTextContents(), ['Libro ceduto', 'Libro ceduto a novembre']);
        assert.match(await tempi.locator('.periodo-grafico').innerText(), /dicembre 2026/);
        await pagina.locator('#periodo-tipo').selectOption('anno');
        assert.match(await classifica.locator('.periodo-grafico').innerText(), /novembre 2026/);
        assert.match(await tempi.locator('.periodo-grafico').innerText(), /2026/);
        await classifica.getByRole('button', { name: 'Apri scheda: Libro ceduto a novembre' }).click();
        assert(await pagina.locator('#scheda-copia').isVisible());
        await pagina.locator('#scheda-copia').getByRole('button', { name: 'Indietro', exact: true }).click();
        await pagina.locator('#periodo-tipo').selectOption('mese');
        await pagina.getByRole('button', { name: 'Magazzino', exact: true }).click();

        await grafico('Capitale immobilizzato').locator('[data-fascia="0-7"]').press('Enter');
        assert(await filtro.isVisible());
        assert(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow filtro a 320px');
        assert.deepEqual((await titoli()).map(titolo => titolo.trim()), ['Libro costoso', 'Libro economico', 'Libro senza costo']);
        await filtro.locator('[data-campo="fascia"]').selectOption('361+');
        assert.match((await titoli()).join(''), /senza data effettiva/);

        await filtro.locator('[data-indietro-magazzino]').click();
        assert(await magazzino.isVisible());
        assert.equal(await pagina.locator('#periodo-tipo').inputValue(), 'mese');
        await grafico('Anzianità delle copie in vendita').locator('[data-fascia="361+"]').click();
        assert.equal(await filtro.locator('[data-campo="tipo"]').inputValue(), 'anzianita');
        assert.equal(await ricerca.inputValue(), 'Libro');
        await filtro.locator('[data-campo="tipo"]').selectOption('vendita');
        await filtro.locator('[data-campo="fascia"]').selectOption('0-7');
        assert.deepEqual((await titoli()).map(titolo => titolo.trim()), ['Libro ceduto']);

        await cruscotto();
        await analisi.click();
        const breve = tempi.locator('[data-fascia="0-7"]');
        assert.equal(await breve.locator('strong').textContent(), '1');
        await breve.click();
        assert.deepEqual((await titoli()).map(titolo => titolo.trim()), ['Libro ceduto']);
        await cruscotto();
        const ignota = tempi.locator('[data-fascia="senza-cessione"]');
        assert.equal(await ignota.locator('strong').textContent(), '1');
        await ignota.click();
        assert.deepEqual((await titoli()).map(titolo => titolo.trim()), ['Libro ceduto senza data']);
        await filtro.getByRole('button', { name: 'Cancella filtro Magazzino' }).click();
        assert.equal(await libri.count(), copie.length);
        assert.equal(await ricerca.inputValue(), 'Libro');
        await cruscotto();
        await pagina.getByRole('button', { name: 'Magazzino', exact: true }).click();
        await indicatori.getByRole('button', { name: /Copie in vendita/ }).click();
        assert.equal(await pagina.locator('#vista-catalogo').isVisible(), true);
        assert.equal(await libri.count(), 4);
        assert.equal(await ricerca.inputValue(), 'Libro');
        assert.equal(await pagina.evaluate(() => window.letture), 1);
        assert.deepEqual(await pagina.evaluate(() => window.scritture), []);
        assert.deepEqual(richiesteEsterne, []);
        assert.deepEqual(errori, []);
        console.log('PASS Magazzino e Analisi Chromium: indicatori, tempi di vendita, classifica ROI mensile, swipe, filtri, schede e viewport 1280/390/320 px. Una lettura simulata, zero scritture.');
    } finally {
        await browser.close();
    }
}

verificaMagazzino().catch(errore => { console.error(errore); process.exitCode = 1; });
