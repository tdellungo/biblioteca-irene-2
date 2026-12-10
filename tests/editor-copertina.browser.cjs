const { intercettaAccesso } = require('./accesso-mock.cjs');
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

const radice = path.resolve(__dirname, '..');
const copie = [
    { id: 'scelta', titolo: 'Copia da completare', isbn: '123' },
    { id: 'rotta', titolo: 'Copia con errore', isbn: '123', cover: '/errore.jpg' },
    { id: 'valida', titolo: 'Copia con copertina', isbn: '123', cover: '/copertina.svg' }
];

async function verificaEditor() {
    const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
    try {
        const pagina = await browser.newPage({ viewport: { width: 390, height: 850 }, hasTouch: true });
        pagina.setDefaultTimeout(8000);
        const errori = [];
        const richiesteInattese = [];
        pagina.on('pageerror', errore => errori.push(errore.message));
        await pagina.route('**/*', async route => {
            if (await intercettaAccesso(route)) return;
            const url = new URL(route.request().url());
            if (url.hostname === 'www.gstatic.com' && url.pathname.endsWith('firebase-app.js')) {
                return route.fulfill({ body: 'export const initializeApp = () => ({});', contentType: 'text/javascript' });
            }
            if (url.hostname === 'www.gstatic.com' && url.pathname.endsWith('firebase-firestore.js')) {
                const body = `
                    const copie = ${JSON.stringify(copie)};
                    window.tentativi = [];
                    window.scritture = [];
                    window.letture = 0;
                    export const getFirestore = () => ({});
                    export const collection = () => ({});
                    export const doc = (...args) => args.slice(1);
                    export const getDocsFromServer = async () => {
                        window.letture++;
                        const salvate = JSON.parse(localStorage.getItem('copertine-simulate') || '{}');
                        return { docs: copie.map(({ id, ...dati }) => ({
                            id, data: () => ({ ...dati, ...salvate[id] })
                        })) };
                    };
                    const leggiArchivio = () => JSON.parse(localStorage.getItem('copertine-simulate') || '{}');
                    export const updateDoc = async () => { throw Error('Aggiornamento non transazionale inatteso'); };
                    export const runTransaction = async (_db, esegui) => {
                        let modifica;
                        const transazione = {
                            get: async riferimento => {
                                const copia = copie.find(voce => voce.id === riferimento[1]);
                                return {
                                    exists: () => Boolean(copia),
                                    data: () => ({ ...copia, ...leggiArchivio()[riferimento[1]] })
                                };
                            },
                            update: (riferimento, patch) => { modifica = { riferimento, patch }; }
                        };
                        let esito = await esegui(transazione);
                        if (modifica && window.coverConcorrente) {
                            const { riferimento } = modifica;
                            const archivio = leggiArchivio();
                            archivio[riferimento[1]] = { cover: window.coverConcorrente };
                            localStorage.setItem('copertine-simulate', JSON.stringify(archivio));
                            window.coverConcorrente = null;
                            modifica = undefined;
                            esito = await esegui(transazione);
                        }
                        if (!modifica) return esito;
                        window.tentativi.push(modifica);
                        if (window.tentativi.length === 1) throw Error('Errore di salvataggio simulato');
                        await new Promise(risolvi => { window.sbloccaSalvataggio = risolvi; });
                        const archivio = leggiArchivio();
                        archivio[modifica.riferimento[1]] = modifica.patch;
                        localStorage.setItem('copertine-simulate', JSON.stringify(archivio));
                        window.scritture.push(modifica);
                        return esito;
                    };
                    export const addDoc = async () => { throw Error('Inserimento inatteso'); };
                `;
                return route.fulfill({ body, contentType: 'text/javascript' });
            }
            if (url.hostname === 'irenus.test') {
                if (url.pathname === '/errore.jpg') return route.fulfill({ status: 404 });
                if (['/copertina.svg', '/concorrente.svg'].includes(url.pathname)) {
                    return route.fulfill({ contentType: 'image/svg+xml', body:
                        '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="64"><rect width="48" height="64" fill="#335c81"/></svg>' });
                }
                const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
                const contentType = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : 'text/javascript';
                return route.fulfill({ body: await fs.readFile(path.join(radice, file)), contentType });
            }
            richiesteInattese.push(url.href);
            return route.abort();
        });
        await pagina.goto('http://irenus.test/');
        const riga = titolo => pagina.locator('.libro').filter({ hasText: titolo });
        const apri = titolo => riga(titolo).getByRole('button', { name: /Scheda/ }).click();
        const scheda = pagina.locator('#scheda-copia');
        const chiudi = () => scheda.locator('.scheda-chiudi').click();
        const editor = scheda.getByRole('region', { name: 'Aggiungi copertina' });
        const scegli = editor.getByLabel('Scegli una foto');
        const anteprima = editor.getByAltText('Anteprima della nuova copertina');
        const salva = editor.getByRole('button', { name: 'Salva copertina' });

        await apri('Copia con copertina');
        await scheda.locator('.scheda-cover img').waitFor();
        assert.equal(await editor.count(), 0);
        await chiudi();
        await apri('Copia con errore');
        await editor.waitFor();
        assert.equal(await scheda.locator('.scheda-cover img').count(), 0);
        await chiudi();
        await apri('Copia da completare');
        assert.equal(await editor.getByLabel('Scatta una foto').getAttribute('capture'), 'environment');
        assert.equal(await salva.isVisible(), false);

        const base64 = await pagina.evaluate(() => {
            const tela = document.createElement('canvas');
            tela.width = 1500;
            tela.height = 1050;
            const contesto = tela.getContext('2d');
            const dati = contesto.createImageData(tela.width, tela.height);
            let numero = 42;
            for (let i = 0; i < dati.data.length; i += 4) {
                numero = (Math.imul(1664525, numero) + 1013904223) >>> 0;
                dati.data[i] = numero >>> 24;
                dati.data[i + 1] = (numero >>> 16) & 255;
                dati.data[i + 2] = (numero >>> 8) & 255;
                dati.data[i + 3] = 255;
            }
            contesto.putImageData(dati, 0, 0);
            contesto.fillStyle = '#233f58';
            contesto.fillRect(160, 180, 1180, 690);
            contesto.fillStyle = '#fff';
            contesto.font = 'bold 125px sans-serif';
            contesto.textAlign = 'center';
            contesto.fillText('Copertina di prova', 750, 560);
            return tela.toDataURL('image/jpeg', 0.92).split(',')[1];
        });
        const jpeg = Buffer.from(base64, 'base64');
        const marca = Buffer.from('metadato-da-rimuovere');
        const header = Buffer.from([255, 254, 0, marca.length + 2]);
        const foto = { name: 'foto.jpg', mimeType: 'image/jpeg', buffer:
            Buffer.concat([jpeg.subarray(0, 2), header, marca, jpeg.subarray(2)]) };

        await scegli.setInputFiles(foto);
        await anteprima.waitFor();
        const bozza = await anteprima.getAttribute('src');
        assert(bozza.startsWith('data:image/jpeg;base64,'));
        assert(bozza.length <= 180 * 1024);
        assert(!Buffer.from(bozza.split(',')[1], 'base64').includes(marca));
        const [larghezza, altezza] = await anteprima.evaluate(async img => {
            await img.decode();
            return [img.naturalWidth, img.naturalHeight];
        });
        assert(larghezza > 0 && larghezza <= 960);
        assert.equal(altezza, Math.round(larghezza * 1050 / 1500));
        assert.equal(await pagina.evaluate(() => window.tentativi.length), 0);
        await editor.getByRole('button', { name: 'Annulla' }).click();
        assert.equal(await anteprima.isVisible(), false);
        assert.equal(await salva.isVisible(), false);
        assert.equal(await pagina.evaluate(() => window.tentativi.length), 0);

        await scegli.setInputFiles({ name: 'non-foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('testo') });
        await editor.getByText(/Formato non riconosciuto/).waitFor();
        assert.equal(await salva.isVisible(), false);
        await scegli.setInputFiles({ name: 'corrotta.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([255, 216, 255, 0]) });
        await editor.getByText(/Impossibile leggere la foto/).waitFor();
        assert.equal(await salva.isVisible(), false);
        await editor.getByLabel('Scatta una foto').setInputFiles(foto);
        await anteprima.waitFor();
        if (process.env.IRENUS_DEMO_DIR) {
            await editor.evaluate(el => el.scrollIntoView({ block: 'center' }));
            await pagina.screenshot({ path: path.join(process.env.IRENUS_DEMO_DIR, 'editor-copertina-390.png') });
        }
        await scegli.setInputFiles({ name: 'sostituzione-corrotto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([255, 216, 255, 0]) });
        await editor.getByText(/L’anteprima precedente è ancora disponibile/).waitFor();
        assert.equal(await anteprima.getAttribute('src'), bozza);
        for (const width of [320, 390]) {
            await pagina.setViewportSize({ width, height: 850 });
            assert(await scheda.evaluate(el => el.scrollWidth <= el.clientWidth), `Overflow scheda a ${width}px`);
            assert(await editor.getByLabel('Scatta una foto').isVisible());
        }

        await chiudi();
        await apri('Copia con errore');
        await scegli.setInputFiles(foto);
        await anteprima.waitFor();
        await pagina.evaluate(() => { window.coverConcorrente = '/copertina.svg'; });
        await salva.click();
        await editor.getByText(/Ricarica la pagina, riapri la scheda/).waitFor();
        assert.equal(await anteprima.getAttribute('src'), bozza);
        assert.deepEqual(await pagina.evaluate(() => ({
            scritture: window.scritture,
            cover: JSON.parse(localStorage.getItem('copertine-simulate')).rotta.cover
        })), { scritture: [], cover: '/copertina.svg' });
        await chiudi();
        await apri('Copia da completare');

        await salva.click();
        await editor.getByText(/Salvataggio non riuscito/).waitFor();
        assert.equal(await anteprima.getAttribute('src'), bozza);
        await chiudi();
        await apri('Copia da completare');
        assert.equal(await anteprima.getAttribute('src'), bozza);
        await salva.evaluate(bottone => {
            bottone.click();
            bottone.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        assert(await salva.isDisabled());
        await pagina.waitForFunction(() => window.tentativi.length === 2);
        await pagina.evaluate(() => window.sbloccaSalvataggio());
        await scheda.locator('.scheda-cover img').waitFor();
        assert.equal(await editor.count(), 0);
        assert.equal(await riga('Copia da completare').locator('.libro-miniatura img').getAttribute('src'), bozza);
        await riga('Copia con errore').locator('.libro-miniatura img').waitFor({ state: 'detached' });
        assert.deepEqual(await pagina.evaluate(() => window.scritture), [{ riferimento: ['libri', 'scelta'], patch: { cover: bozza } }]);
        assert.equal(await pagina.evaluate(() => window.letture), 1);

        await chiudi();
        await apri('Copia da completare');
        assert.equal(await scheda.locator('.scheda-cover img').getAttribute('src'), bozza);
        await pagina.reload();
        await apri('Copia con errore');
        assert.equal(await scheda.locator('.scheda-cover img').getAttribute('src'), 'http://irenus.test/copertina.svg');
        assert.equal(await editor.count(), 0);
        await chiudi();
        await apri('Copia da completare');
        assert.equal(await scheda.locator('.scheda-cover img').getAttribute('src'), bozza);
        await chiudi();
        await apri('Copia con copertina');
        const comando = scheda.getByRole('button', { name: 'Sostituisci copertina' });
        const sostituzione = scheda.getByRole('region', { name: 'Sostituisci copertina' });
        const ingresso = sostituzione.getByLabel('Scegli una foto');
        const annullaSostituzione = sostituzione.getByRole('button', { name: 'Annulla' });
        const salvaSostituzione = sostituzione.getByRole('button', { name: 'Salva copertina' });
        const attuale = scheda.locator('.scheda-cover img');
        const nuova = sostituzione.getByAltText('Anteprima della nuova copertina');
        const originale = 'http://irenus.test/copertina.svg';
        await comando.press('Enter');
        assert(await ingresso.evaluate(el => el === document.activeElement));
        assert.equal(await attuale.getAttribute('src'), originale);
        assert.equal(await nuova.isVisible(), false);
        await ingresso.setInputFiles({ name: 'invalida.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('non è un’immagine') });
        await sostituzione.getByText(/Formato non riconosciuto/).waitFor();
        assert.equal(await attuale.getAttribute('src'), originale);
        assert.equal(await salvaSostituzione.isVisible(), false);
        await ingresso.setInputFiles(foto);
        await nuova.waitFor();
        assert.equal(await ingresso.inputValue(), '');
        const confronto = sostituzione.locator('.editor-copertina-confronto');
        assert.deepEqual(await confronto.locator('figcaption').allTextContents(), ['Copertina attuale', 'Nuova copertina']);
        assert.equal(await confronto.locator('.scheda-cover img').getAttribute('src'), originale);
        assert.equal(await scheda.locator('.scheda-cover img').count(), 1);
        assert.equal(await riga('Copia con copertina').locator('.libro-miniatura img').getAttribute('src'), originale);
        for (const width of [320, 390]) {
            await pagina.setViewportSize({ width, height: 850 });
            assert(await scheda.evaluate(el => el.scrollWidth <= el.clientWidth), `Overflow confronto a ${width}px`);
            const immagini = await confronto.locator('img').evaluateAll(nodi => nodi.map(nodo => nodo.getBoundingClientRect().x));
            assert(immagini[1] > immagini[0]);
        }
        if (process.env.IRENUS_DEMO_DIR) {
            await confronto.evaluate(el => el.scrollIntoView({ block: 'center' }));
            await pagina.screenshot({ path: path.join(process.env.IRENUS_DEMO_DIR, 'sostituisci-copertina-390.png') });
        }
        await annullaSostituzione.press('Enter');
        assert(await comando.evaluate(el => el === document.activeElement));
        assert.equal(await sostituzione.count(), 0);
        assert.equal(await attuale.getAttribute('src'), originale);
        assert.deepEqual(await pagina.evaluate(() => window.tentativi), []);

        await comando.press('Enter');
        assert.equal(await ingresso.inputValue(), '');
        assert.equal(await nuova.isVisible(), false);
        await ingresso.setInputFiles(foto);
        await nuova.waitFor();
        const proposta = await nuova.getAttribute('src');
        await chiudi();
        await apri('Copia da completare');
        assert.equal(await sostituzione.count(), 0);
        await chiudi();
        await apri('Copia con copertina');
        await nuova.waitFor();
        assert.equal(await nuova.getAttribute('src'), proposta);
        assert.equal(await attuale.getAttribute('src'), originale);
        await salvaSostituzione.click();
        await sostituzione.getByText(/Salvataggio non riuscito/).waitFor();
        assert.equal(await nuova.getAttribute('src'), proposta);
        assert.equal(await attuale.getAttribute('src'), originale);
        await salvaSostituzione.click();
        await pagina.waitForFunction(() => typeof window.sbloccaSalvataggio === 'function');
        await pagina.evaluate(() => window.sbloccaSalvataggio());
        await comando.waitFor();
        assert(await comando.evaluate(el => el === document.activeElement));
        assert.equal(await attuale.getAttribute('src'), proposta);
        assert.equal(await riga('Copia con copertina').locator('.libro-miniatura img').getAttribute('src'), proposta);
        assert.equal(await riga('Copia con errore').locator('.libro-miniatura img').getAttribute('src'), originale);
        assert.deepEqual(await pagina.evaluate(() => window.scritture), [
            { riferimento: ['libri', 'valida'], patch: { cover: proposta } }
        ]);

        await pagina.reload();
        await apri('Copia con copertina');
        await comando.press('Enter');
        await ingresso.setInputFiles(foto);
        await nuova.waitFor();
        await pagina.evaluate(() => { window.coverConcorrente = '/concorrente.svg'; });
        await salvaSostituzione.click();
        await sostituzione.getByText(/Ricarica la pagina, riapri la scheda/).waitFor();
        assert.equal(await nuova.getAttribute('src'), proposta);
        assert.equal(await attuale.getAttribute('src'), proposta);
        assert.deepEqual(await pagina.evaluate(() => ({
            scritture: window.scritture,
            cover: JSON.parse(localStorage.getItem('copertine-simulate')).valida.cover
        })), { scritture: [], cover: '/concorrente.svg' });
        await pagina.reload();
        await apri('Copia con copertina');
        assert.equal(await attuale.getAttribute('src'), 'http://irenus.test/concorrente.svg');
        assert.deepEqual(errori, []);
        assert.deepEqual(richiesteInattese, []);
        console.log('PASS aggiunta e sostituzione copertina: confronto, focus, annullamento, riapertura, file nativo, JPEG ridotto senza metadati, annullamento, salvataggio esplicito e retry senza duplicati, patch della sola copia, conflitto senza scritture, persistenza simulata, 320/390 px.');
    } finally {
        await browser.close();
    }
}

verificaEditor().catch(errore => { console.error(errore); process.exitCode = 1; });
