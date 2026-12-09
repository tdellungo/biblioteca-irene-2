const { intercettaAccesso } = require('./accesso-mock.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const radice = path.resolve(__dirname, '..');
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="70"><rect width="40" height="70" fill="#297147"/></svg>';
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/ZhkAAAAASUVORK5CYII=';
const copie = [
    { id: 'verde', titolo: 'Stesso titolo', isbn: '100', autore: 'Autrice Alfa', stato: 'vendita', cover: 'https://covers.irenus.test/verde.svg', dataAcquisto: '2026-01-01' },
    { id: 'assente', titolo: 'Stesso titolo', isbn: '100', autore: 'Autrice Beta', stato: 'vendita', dataAcquisto: '2026-01-01' },
    { id: 'relativa', titolo: 'Copertina locale', stato: 'collezione', cover: './cover.svg' },
    { id: 'rotta', titolo: 'Copertina non disponibile', stato: 'ceduto', cover: '/rotta.png' },
    { id: 'incorporata', titolo: 'Copertina incorporata', cover: png },
    { id: 'non-valida', titolo: 'Copertina non valida', cover: 'javascript:window.coverEseguita=true' },
    { id: 'vuota', titolo: 'Copertina vuota', cover: '  ' }
];

async function verificaCopertine() {
    const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
    try {
        const pagina = await browser.newPage({ viewport: { width: 1280, height: 1000 }, serviceWorkers: 'block' });
        pagina.setDefaultTimeout(8000);
        await pagina.clock.setFixedTime(new Date('2026-12-07T12:00:00Z'));
        const errori = [];
        const richieste = [];
        const inattese = [];
        pagina.on('pageerror', errore => errori.push(errore.message));
        await pagina.route('**/*', async route => {
            if (await intercettaAccesso(route)) return;
            const url = new URL(route.request().url());
            if (url.hostname === 'www.gstatic.com' && url.pathname.endsWith('firebase-app.js')) {
                return route.fulfill({ body: 'export const initializeApp = () => ({});', contentType: 'text/javascript' });
            }
            if (url.hostname === 'www.gstatic.com' && url.pathname.endsWith('firebase-firestore.js')) {
                const body = `
                    window.scritture = [];
                    window.letture = 0;
                    export const getFirestore = () => ({});
                    export const collection = () => ({});
                    export const getDocsFromServer = async () => {
                        window.letture++;
                        const copie = ${JSON.stringify(copie)};
                        return { docs: copie.map(({id, ...dati}) => ({id, data: () => dati})) };
                    };
                    export const doc = (...args) => args;
                    export const updateDoc = (...args) => window.scritture.push(args);
                    export const addDoc = (...args) => window.scritture.push(args);
                `;
                return route.fulfill({ body, contentType: 'text/javascript' });
            }
            if (url.hostname === 'irenus.test' && ['/favicon.png', '/src/img/gatto-testata.png'].includes(url.pathname)) {
                return route.fulfill({ contentType: 'image/png', body: await fs.readFile(path.join(radice, url.pathname.slice(1))) });
            }
            if (route.request().resourceType() === 'image') {
                richieste.push({ url: url.href, referer: (await route.request().allHeaders()).referer });
                if (['https://covers.irenus.test/verde.svg', 'http://irenus.test/cover.svg'].includes(url.href)) {
                    return route.fulfill({ body: svg, contentType: 'image/svg+xml' });
                }
                if (url.href === 'http://irenus.test/rotta.png') return route.fulfill({ status: 404 });
            } else if (url.hostname === 'irenus.test') {
                const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
                const contentType = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : 'text/javascript';
                return route.fulfill({ body: await fs.readFile(path.join(radice, file)), contentType });
            }
            inattese.push(url.href);
            return route.abort();
        });

        await pagina.goto('http://irenus.test/');
        const libri = pagina.locator('.libro');
        const riga = testo => libri.filter({ hasText: testo });
        const verde = riga('Autrice Alfa').locator('.libro-miniatura img.caricata');
        const rotta = riga('Copertina non disponibile').locator('.libro-miniatura');
        await riga('Copertina non disponibile').scrollIntoViewIfNeeded();
        await pagina.waitForFunction(() => {
            const riga = [...document.querySelectorAll('.libro')].find(el => el.textContent.includes('Copertina non disponibile'));
            return riga && !riga.querySelector('.libro-miniatura img');
        });
        await verde.waitFor({ state: 'visible' });
        assert.equal(await verde.getAttribute('loading'), 'lazy');
        assert.equal(await verde.getAttribute('referrerpolicy'), 'no-referrer');
        assert.equal(await verde.evaluate(img => img.naturalWidth), 40);
        assert.equal(await verde.evaluate(img => getComputedStyle(img).objectFit), 'contain');
        assert.equal(await riga('Autrice Beta').locator('.libro-miniatura img').count(), 0);
        assert.equal(await riga('Copertina non valida').locator('img').count(), 0);
        assert.equal(await riga('Copertina vuota').locator('img').count(), 0);
        const locale = riga('Copertina locale').locator('img.caricata');
        await locale.waitFor({ state: 'visible' });
        assert.equal(await locale.getAttribute('src'), 'http://irenus.test/cover.svg');
        const incorporata = riga('Copertina incorporata').locator('img.caricata');
        await riga('Copertina incorporata').scrollIntoViewIfNeeded();
        await incorporata.waitFor({ state: 'visible' });
        assert.equal(await incorporata.evaluate(img => img.naturalWidth), 1);

        const ingombro = el => el.evaluate(nodo => [nodo.offsetWidth, nodo.offsetHeight]);
        for (const width of [1280, 390, 320]) {
            await pagina.setViewportSize({ width, height: 1000 });
            assert.equal(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Overflow a ${width}px`);
            assert.deepEqual(await ingombro(rotta), [48, 64]);
            assert.deepEqual(await ingombro(riga('Autrice Beta').locator('.libro-miniatura')), [48, 64]);
            assert.deepEqual(await ingombro(riga('Autrice Alfa').locator('.libro-miniatura')), [48, 64]);
            if (process.env.IRENUS_DEMO_DIR && width !== 320) {
                await libri.first().evaluate(el => el.scrollIntoView({ block: 'start' }));
                await pagina.screenshot({ path: path.join(process.env.IRENUS_DEMO_DIR, `copertine-${width}.png`) });
            }
        }

        const ricerca = pagina.locator('#search-filter');
        await ricerca.fill('Autrice Beta');
        assert.equal(await libri.count(), 1);
        assert.equal(await libri.locator('img').count(), 0);
        await ricerca.fill('');
        for (const [filtro, numero] of [['in', 4], ['vendita', 2], ['out', 1], ['all', 7]]) {
            await pagina.locator(`[data-filter="${filtro}"]`).click();
            assert.equal(await libri.count(), numero);
            assert.equal(await libri.locator('.libro-miniatura').count(), numero);
        }

        await pagina.locator('[data-vista="cruscotto"]').click();
        await pagina.getByRole('button', { name: 'Opportunità', exact: true }).click();
        await pagina.locator('#invenduti-opportunita [data-fascia="180-364"]').press('Enter');
        assert.equal(await libri.count(), 2);
        assert(await pagina.locator('#filtro-economico').isVisible());
        assert.equal(await riga('Autrice Alfa').locator('button').count(), 1);
        assert.equal(await riga('Autrice Alfa').locator('.libro-miniatura button, .libro-miniatura a, .libro-miniatura [tabindex]').count(), 0);
        await riga('Autrice Alfa').getByRole('button', { name: /Scheda/ }).press('Enter');
        const scheda = pagina.locator('#scheda-copia');
        assert.match(await scheda.innerText(), /ID copia: verde/);
        assert.equal(await scheda.locator('.scheda-cover img').getAttribute('src'), 'https://covers.irenus.test/verde.svg');
        await scheda.getByRole('button', { name: 'Chiudi', exact: true }).first().click();
        await riga('Autrice Beta').getByRole('button', { name: /Scheda/ }).press('Enter');
        assert.match(await scheda.innerText(), /ID copia: assente/);
        assert.equal(await scheda.locator('.scheda-cover img').count(), 0);

        assert.equal(await pagina.evaluate(() => window.letture), 1);
        assert.deepEqual(await pagina.evaluate(() => window.scritture), []);
        assert.deepEqual(errori, []);
        assert.deepEqual(inattese, []);
        assert.deepEqual([...new Set(richieste.map(dato => dato.url))].sort(), [
            'http://irenus.test/cover.svg', 'http://irenus.test/rotta.png', 'https://covers.irenus.test/verde.svg'
        ]);
        assert(richieste.every(dato => dato.referer === undefined));
        console.log('PASS copertine: formati simulati, ripiego, copia esatta, navigazione e filtri, larghezze 1280/390/320 px, una lettura simulata e zero scritture.');
    } finally {
        await browser.close();
    }
}

verificaCopertine().catch(errore => { console.error(errore); process.exitCode = 1; });
