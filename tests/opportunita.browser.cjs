const { intercettaAccesso } = require('./accesso-mock.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
const path = require('node:path');

const radice = path.resolve(__dirname, '..');
const copie = [
    { id: 'antica', titolo: 'Libro antico', autore: 'Autrice Alfa', cover: './favicon.png', isbn: '111', stato: 'vendita', dataAcquisto: '2025-01-01', prezzoAcquisto: 0 },
    { id: 'soglia', titolo: 'Libro soglia', stato: 'vendita', dataAcquisto: '2026-09-08', stimaValore: 0 },
    { id: 'recente', titolo: 'Libro recente', stato: 'vendita', dataAcquisto: '2026-09-09' },
    { id: 'ignota', titolo: 'Libro senza data', stato: 'vendita', creato: '2025-01-01' },
    { id: 'futura', titolo: 'Libro futuro', stato: 'vendita', dataAcquisto: '2026-12-08' },
    { id: 'personale', titolo: 'Libro personale', stato: 'collezione', dataAcquisto: '2024-01-01' },
    { id: 'ceduta1', titolo: 'Libro ceduto uno', isbn: '111', stato: 'ceduto', prezzoCessione: 20 },
    { id: 'ceduta2', titolo: 'Libro ceduto due', isbn: '111', stato: 'ceduto', prezzoCessione: 20 },
    ...Array.from({ length: 9 }, (_, i) => ({
        id: 'serie-' + i, titolo: 'Libro serie ' + i, stato: 'vendita', dataAcquisto: '2026-07-01'
    }))
];

async function verificaOpportunita() {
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
                const contentType = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : file.endsWith('.png') ? 'image/png' : 'text/javascript';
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
        const pannello = pagina.locator('#pannello-opportunita');
        const opportunita = () => pagina.getByRole('button', { name: 'Opportunità', exact: true }).click();
        const priorita = pannello.locator('#priorita-opportunita');
        const prezzi = pannello.locator('#prezzi-opportunita');
        const ricerca = pagina.locator('#search-filter');
        const filtro = pagina.locator('#filtro-economico');

        await ricerca.fill('Libro');
        await cruscotto();
        await opportunita();
        for (const width of [1280, 390, 320]) {
            await pagina.setViewportSize({ width, height: 850 });
            assert(await pannello.isVisible());
            assert(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow a ${width}px`);
            if (process.env.IRENUS_DEMO_DIR && width !== 320) {
                await pagina.screenshot({ path: path.join(process.env.IRENUS_DEMO_DIR, `opportunita-${width}.png`), fullPage: true });
            }
        }
        assert.match(await pannello.locator('#stato-opportunita').innerText(), /14$/);
        const copia = riquadro => riquadro.locator('.copia-opportunita');
        assert.equal(await copia(priorita).count(), 1);
        assert.equal(await copia(prezzi).count(), 1);
        assert.match(await copia(priorita).innerText(), /Libro antico.*Costo di acquisto: 0,00/s);
        await copia(priorita).scrollIntoViewIfNeeded();
        await copia(priorita).locator('img.caricata').waitFor();
        await priorita.getByRole('button', { name: 'Successiva' }).click();
        assert.match(await copia(priorita).innerText(), /Libro senza data/);
        assert(await copia(priorita).locator('button').evaluate(el => {
            const rect = el.getBoundingClientRect();
            return el === document.activeElement && rect.top >= 0 && rect.bottom <= innerHeight;
        }));
        assert.equal(await copia(priorita).locator('img').count(), 0);
        assert.equal(await copia(priorita).locator('.libro-miniatura').count(), 1);
        assert.match(await copia(prezzi).innerText(), /Vendite comparabili.*20,00.*22,00/);

        const touch = await pagina.context().newCDPSession(pagina);
        async function swipe(riquadro, dx, conMovimento = true) {
            const bersaglio = copia(riquadro).locator('.libro-miniatura');
            await bersaglio.scrollIntoViewIfNeeded();
            const box = await bersaglio.boundingBox();
            const x = Math.round(box.x + box.width / 2);
            const y = Math.round(box.y + box.height / 2);
            await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            for (const passo of [.35, .7, 1]) {
                await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * passo, y }] });
            }
            const spostamento = await copia(riquadro).evaluate(el => el.style.transform);
            if (conMovimento) assert.match(spostamento, dx < 0 ? /^translateX\(-/ : /^translateX\([1-9]/);
            else assert.equal(spostamento, '');
            await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        }

        await swipe(priorita, 65);
        assert.match(await copia(priorita).innerText(), /Libro antico/);
        assert.match(await copia(prezzi).innerText(), /Vendite comparabili.*20,00.*22,00/);
        await copia(prezzi).scrollIntoViewIfNeeded();
        await copia(prezzi).locator('img.caricata').waitFor();
        await swipe(prezzi, -55);
        assert.match(await copia(prezzi).innerText(), /Stima manuale.*0,00.*2,00/);
        assert.match(await copia(priorita).innerText(), /Libro antico/);
        await prezzi.getByRole('button', { name: 'Successiva' }).click();
        assert.match(await copia(prezzi).innerText(), /Valore base non disponibile/);
        assert.doesNotMatch(await copia(prezzi).innerText(), /Prezzo suggerito/);
        await prezzi.getByRole('button', { name: 'Precedente' }).click();
        await pagina.emulateMedia({ reducedMotion: 'reduce' });
        await swipe(prezzi, 60, false);
        await pagina.emulateMedia({ reducedMotion: 'no-preference' });

        await prezzi.getByRole('button', { name: /Apri scheda: Libro antico/ }).click();
        assert.match(await pagina.locator('#scheda-copia').innerText(), /Prezzo suggerito.*22[.,]00/s);
        await pagina.locator('#scheda-copia button[onclick="chiudiScheda()"]').first().click();

        const prima = await pannello.innerText();
        await pagina.getByRole('button', { name: 'Economia', exact: true }).click();
        await pagina.locator('#periodo-tipo').selectOption('anno');
        await pagina.getByRole('button', { name: 'Opportunità', exact: true }).click();
        assert.equal(await pannello.innerText(), prima);

        for (const [fascia, titoli] of [
            ['61-90', ['Libro recente', 'Libro soglia']], ['91-180', Array.from({ length: 9 }, (_, i) => 'Libro serie ' + i)],
            ['361+', ['Libro antico', 'Libro senza data']], ['ignota', ['Libro futuro']]
        ]) {
            const barra = pannello.locator(`[data-fascia="${fascia}"]`);
            assert.equal(Number(await barra.locator('strong').textContent()), titoli.length);
            await barra.press('Enter');
            assert(await filtro.isVisible());
            assert.deepEqual((await libri.locator('h3').allTextContents()).map(testo => testo.trim()).sort(), titoli.sort());
            assert.equal(await ricerca.inputValue(), 'Libro');
            await cruscotto();
            assert(await pannello.isVisible());
        }

        await pagina.getByRole('button', { name: 'Catalogo', exact: true }).click();
        await filtro.getByRole('button', { name: 'Cancella filtro Opportunità' }).click();
        assert.equal(await libri.count(), copie.length);
        assert.equal(await pagina.evaluate(() => window.letture), 1);
        assert.deepEqual(await pagina.evaluate(() => window.scritture), []);
        assert.deepEqual(richiesteEsterne, []);
        assert.deepEqual(errori, []);
        console.log('PASS Opportunità Chromium: fasce e catalogo, priorità e paginazione, prezzi e scheda, periodo indipendente, viewport 1280/390/320 px, Firestore simulato senza scritture.');
    } finally {
        await browser.close();
    }
}

verificaOpportunita().catch(errore => { console.error(errore); process.exitCode = 1; });
