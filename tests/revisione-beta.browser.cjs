const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');

const root = resolve(__dirname, '..');
const base = 'https://beta-irenus.test/';
const proprietario = 'utente-simulato';
const hash = createHash('sha256').update(proprietario).digest('hex');
const app = 'export const initializeApp = () => { window.inizializzazioni++; return {}; };';
const firestore = `
export const getFirestore = () => ({});
export const collection = () => ({});
export const doc = (...args) => args;
export const addDoc = exportError;
export const updateDoc = exportError;
function exportError() { window.scritture++; throw new Error('Scrittura inattesa'); }
export function onSnapshot(_, { includeMetadataChanges }, ricevi) {
    if (!includeMetadataChanges) throw new Error('Metadati mancanti');
    window.sottoscrizioni++;
    const copie = [{ id: 'iniziale', titolo: 'Copia iniziale', stato: 'vendita' }];
    window.pubblica = (dati, metadata = {}) => ricevi({ metadata, docs: dati.map(dato => ({ id: dato.id, data: () => dato })) });
    queueMicrotask(() => window.pubblica(copie));
    return () => { window.sganci++; };
}
`;
const auth = `
const utente = { uid: '${proprietario}', getIdTokenResult: async () => ({ signInProvider: 'google.com' }) };
export class GoogleAuthProvider { setCustomParameters() {} }
export const inMemoryPersistence = 'memoria', browserLocalPersistence = 'locale', browserPopupRedirectResolver = {};
export const initializeAuth = () => ({ currentUser: localStorage.getItem('accesso-simulato') ? utente : null });
export const onAuthStateChanged = (auth, ascolta) => { auth.ascolta = ascolta; queueMicrotask(() => ascolta(auth.currentUser)); };
export const setPersistence = async (auth, modo) => { auth.modo = modo; };
export const signInWithPopup = async auth => {
    auth.currentUser = utente;
    if (auth.modo === 'locale') localStorage.setItem('accesso-simulato', '1');
    await auth.ascolta(utente);
};
export const signOut = async auth => {
    localStorage.removeItem('accesso-simulato');
    auth.currentUser = null;
    await auth.ascolta(null);
};
`;

const codiceFoto = 'iVBORw0KGgoAAAANSUhEUgAAAVMAAABzAQAAAAAN69xbAAAAY0lEQVR42u3YoQ3AIBRF0Q+q7ncBEtZgu6YLlJVwrEHyJ8AhSGsrMRVN7tVHPfncLas1L+thv7d2uXZUyyWeY/o6NVmWoJt1iX2EvUxNbIbFYrFYLBaLxWKxWCz2neML+qV9AC3pFtpmSC5gAAAAAElFTkSuQmCC';

(async () => {
    const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
    try {
        const pagina = await browser.newPage({ viewport: { width: 390, height: 844 } });
        const errori = [];
        pagina.on('pageerror', errore => errori.push(errore.message));
        await pagina.addInitScript(() => Object.assign(window, { scritture: 0, inizializzazioni: 0, sottoscrizioni: 0, sganci: 0 }));
        await pagina.addInitScript(async base64 => {
            Object.defineProperty(navigator, 'mediaDevices', {
                value: {
                    enumerateDevices: async () => [],
                    getUserMedia: async () => {
                        const immagine = new Image();
                        immagine.src = 'data:image/png;base64,' + base64;
                        await immagine.decode();
                        const canvas = document.createElement('canvas');
                        const [larghezza, altezza] = window.dimensioniFotocamera;
                        canvas.width = larghezza;
                        canvas.height = altezza;
                        const contesto = canvas.getContext('2d');
                        const stream = canvas.captureStream(12);
                        const traccia = stream.getVideoTracks()[0];
                        window.tracciaIsbn = traccia;
                        function fotogramma() {
                            if (traccia.readyState === 'ended') return;
                            contesto.fillStyle = 'white';
                            contesto.fillRect(0, 0, canvas.width, canvas.height);
                            contesto.imageSmoothingEnabled = false;
                            if (window.mostraCodicePiccolo) {
                                contesto.drawImage(immagine, (larghezza - 226) / 2, (altezza - 180) / 2, 226, 180);
                            }
                            requestAnimationFrame(fotogramma);
                        }
                        fotogramma();
                        return stream;
                    }
                }
            });
        }, codiceFoto);
        let ricercheIsbn = 0;
        await pagina.route('**/*', async route => {
            const url = new URL(route.request().url());
            const nome = url.pathname.split('/').at(-1);
            if (url.hostname === 'www.gstatic.com') {
                const body = { 'firebase-app.js': app, 'firebase-auth.js': auth, 'firebase-firestore.js': firestore }[nome];
                assert(body, url.href);
                return route.fulfill({ contentType: 'text/javascript', body });
            }
            if (url.hostname === 'www.googleapis.com' && url.pathname === '/books/v1/volumes') {
                ricercheIsbn++;
                assert.equal(url.searchParams.get('key'), 'chiave-di-prova');
                const headers = { 'Access-Control-Allow-Origin': '*' };
                if (url.searchParams.get('q') === 'isbn:9788857016139') {
                    return route.fulfill({ headers, json: { items: [{ volumeInfo: {
                        title: 'Pimpa. Che felicità', industryIdentifiers: [{ identifier: '9788857016139' }]
                    } }] } });
                }
                return route.fulfill({ status: 429, json: {}, headers });
            }
            if (url.hostname === 'openlibrary.org' && url.pathname === '/api/books') {
                ricercheIsbn++;
                if (url.searchParams.get('bibkeys') === 'ISBN:9788831000000') {
                    return route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } });
                }
                assert.equal(url.searchParams.get('bibkeys'), 'ISBN:9780140328721');
                return route.fulfill({ json: { 'ISBN:9780140328721': {
                    title: 'Nuova copia simulata', authors: [{ name: 'Autore simulato' }],
                    publishers: [{ name: 'Editore simulato' }], publish_date: '1984'
                } }, headers: { 'Access-Control-Allow-Origin': '*' } });
            }
            assert.equal(url.origin + '/', base);
            if (nome === 'accesso-config.mjs') return route.fulfill({
                contentType: 'text/javascript',
                body: `export const solaLettura = true; export const hashUidAmministratore = '${hash}';`
            });
            if (nome === 'isbn-config.mjs') return route.fulfill({
                contentType: 'text/javascript', body: 'export const chiaveGoogleBooks = "chiave-di-prova";'
            });
            const file = url.pathname.slice(1) || 'index.html';
            const body = await readFile(resolve(root, file));
            const contentType = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css'
                : file.endsWith('.png') ? 'image/png' : 'text/javascript';
            return route.fulfill({ contentType, body });
        });

        await pagina.goto(base);
        const accedi = pagina.getByRole('button', { name: 'Accedi con Google' });
        await accedi.waitFor();
        assert.equal(await pagina.evaluate(() => sottoscrizioni), 0);
        await pagina.getByLabel('Ricordami su questo browser').check();
        await accedi.click();
        await pagina.getByRole('heading', { name: 'Copia iniziale', exact: true }).waitFor();
        assert.equal(await pagina.locator('.libro').getByRole('button', { name: 'Cedi', exact: true }).count(), 0);
        assert.equal(await pagina.getByRole('button', { name: /Nuova copia/ }).isVisible(), false);
        await pagina.evaluate(() => pubblica([{ id: 'finta', titolo: 'Dato dalla cache' }], { fromCache: true }));
        assert.equal(await pagina.getByText('Dato dalla cache', { exact: true }).count(), 0);
        await pagina.evaluate(() => pubblica([
            { id: 'z', titolo: 'Zeta' },
            { id: 'nuova', titolo: 'Aggiornata dalla versione 1', dataAcquisto: '2026-03-01' },
            { id: 'e', titolo: 'È un libro' }
        ]));
        await pagina.getByText('Aggiornata dalla versione 1', { exact: true }).waitFor();
        await pagina.locator('.stat-card[data-riepilogo]').first().click();
        const dettaglio = pagina.locator('#dettaglio-riepilogo');
        assert.deepEqual(await dettaglio.locator('li button').allTextContents(), ['Aggiornata dalla versione 1', 'È un libro', 'Zeta']);
        const chiudi = dettaglio.getByRole('button', { name: 'Chiudi', exact: true });
        assert.equal(await chiudi.evaluate(el => getComputedStyle(el).color), 'rgb(35, 51, 68)');
        await chiudi.click();
        assert.equal(await dettaglio.isVisible(), false);
        await pagina.locator('.stat-card[data-riepilogo]').first().click();
        await dettaglio.getByRole('button', { name: 'Aggiornata dalla versione 1' }).click();
        await pagina.locator('#scheda-copia .scheda-header').getByText(/Data acquisto.*01\/03\/2026/).waitFor();
        assert.equal(await pagina.getByRole('button', { name: 'Modifica copia' }).isVisible(), false);
        await pagina.locator('#scheda-copia').getByRole('button', { name: 'Indietro', exact: true }).click();
        await pagina.evaluate(() => pubblica([
            { id: 'storica', titolo: 'Storica', stato: 'ceduto', prezzoAcquisto: 18 },
            { id: 'a', titolo: 'Alfa', stato: 'collezione', prezzoAcquisto: 4 },
            { id: 'z1', titolo: 'Zeta', stato: 'vendita', prezzoAcquisto: '4,00' },
            { id: 'p', titolo: 'Partenza', stato: 'vendita', prezzoAcquisto: 0 },
            { id: 'z2', titolo: 'zeta', stato: 'collezione' },
            { id: 'z3', titolo: 'Zeta', stato: 'ceduto' },
            { id: 'z4', titolo: 'Zeta', stato: 'perso' }
        ]));
        await pagina.getByRole('button',{name: /^Titoli/}).click();
        assert.deepEqual(await dettaglio.locator('li').allTextContents(), [
            'Zeta · 2 copie possedute, di cui 1 in vendita · 1 ceduta',
            'Alfa · 1 copia posseduta, di cui 0 in vendita · 0 cedute',
            'Partenza · 1 copia posseduta, di cui 1 in vendita · 0 cedute',
            'Storica · 0 copie possedute, di cui 0 in vendita · 1 ceduta'
        ]);
        await dettaglio.getByLabel('Ordina per').selectOption('cedute');
        assert.deepEqual(await dettaglio.locator('li strong').allTextContents(), ['Storica', 'Zeta', 'Alfa', 'Partenza']);
        await chiudi.click();
        await pagina.getByRole('button',{name: /^Investito/}).click();
        assert.deepEqual((await dettaglio.locator('li button').allTextContents()).map(riga => riga.replace(/\s/g, ' ')), [
            'Storica · 18,00 €', 'Alfa · 4,00 €', 'Zeta · 4,00 €', 'Partenza · 0,00 €'
        ]);
        await chiudi.click();
        await pagina.evaluate(() => pubblica([
            { id: 'm', titolo: 'Marea', stato: 'ceduto', dataCessione: '2026-03-02', prezzoCessione: '3,50' },
            { id: 'a', titolo: 'Alba', stato: 'ceduto', dataCessione: '2026-04-04', prezzoCessione: 0, copertinaRigida: 'Rigida' },
            { id: 'z', titolo: 'Zeta', stato: 'ceduto', dataCessione: { seconds: 1767225600 }, prezzoCessione: 12 },
            { id: 's', titolo: 'Senza dati', stato: 'ceduto', creato: '2026-08-01' },
            { id: 'v', titolo: 'In vendita', stato: 'vendita' }
        ]));
        const anteprima = nome => pagina.locator('.libro').filter({
            has: pagina.getByRole('heading', { name: nome, exact: true })
        });
        assert.equal(await anteprima('Alba').locator('.tag.ceduto').innerText(), 'Ceduto · 04/04/2026');
        assert.equal(await anteprima('Alba').locator('time').getAttribute('datetime'), '2026-04-04');
        assert.equal(await anteprima('Alba').locator('.tipo-copertina').innerText(), 'Copertina: Rigida');
        assert.equal(await anteprima('Senza dati').locator('.tipo-copertina').count(), 0);
        assert.equal(await anteprima('Senza dati').locator('.tag.ceduto').innerText(), 'Ceduto');
        await pagina.setViewportSize({ width: 320, height: 720 });
        await pagina.locator('.stats').getByRole('button', { name: /^Ceduti/ }).click();
        const tabellaCeduti = dettaglio.getByRole('table', { name: 'Copie cedute' });
        const titoliCeduti = () => tabellaCeduti.locator('tbody td:first-child').allTextContents();
        assert.deepEqual(await titoliCeduti(), ['Alba', 'Marea', 'Zeta', 'Senza dati']);
        assert.deepEqual((await tabellaCeduti.locator('tbody tr').first().locator('td').allTextContents()).map(s => s.replace(/\s/g, ' ')),
            ['Alba', '04/04/2026', '0,00 €']);
        assert.deepEqual(await tabellaCeduti.locator('tbody tr').last().locator('td').allTextContents(), ['Senza dati', '—', '—']);
        const ordina = nome => tabellaCeduti.getByRole('button', { name: new RegExp('^' + nome) }).click();
        await ordina('Data');
        assert.deepEqual(await titoliCeduti(), ['Zeta', 'Marea', 'Alba', 'Senza dati']);
        await ordina('Titolo');
        assert.deepEqual(await titoliCeduti(), ['Alba', 'Marea', 'Senza dati', 'Zeta']);
        await ordina('Prezzo');
        assert.deepEqual(await titoliCeduti(), ['Zeta', 'Marea', 'Alba', 'Senza dati']);
        await ordina('Prezzo');
        assert.deepEqual(await titoliCeduti(), ['Alba', 'Marea', 'Zeta', 'Senza dati']);
        assert(await dettaglio.evaluate(el => el.scrollWidth <= el.clientWidth));
        await tabellaCeduti.getByRole('button', { name: 'Marea' }).click();
        assert(await pagina.locator('#scheda-copia').isVisible());
        await pagina.reload();
        await pagina.getByRole('heading', { name: 'Copia iniziale', exact: true }).waitFor();
        await pagina.getByRole('button', { name: 'Esci', exact: true }).click();
        await accedi.waitFor();
        assert.equal(await pagina.evaluate(() => sganci), 1);
        await pagina.evaluate(() => pubblica([{ id: 'ritardo', titolo: 'Dato arrivato dopo l’uscita' }]));
        assert.equal(await pagina.getByText('Dato arrivato dopo l’uscita', { exact: true }).count(), 0);

        await pagina.getByRole('link', { name: 'Apri il catalogo di prova' }).click();
        const toolbar = pagina.locator('#vista-catalogo .toolbar');
        assert(await toolbar.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth));
        await pagina.getByRole('button', { name: /Nuova copia/ }).click();
        const modulo = pagina.getByRole('form', { name: 'Nuova copia' });
        assert.equal(await modulo.getByLabel('Stato', { exact: true }).inputValue(), 'vendita');
        const isbn = modulo.getByLabel('ISBN', { exact: true });
        await isbn.fill('9788857016139');
        await modulo.getByRole('button', { name: 'Cerca ISBN' }).click();
        await modulo.getByText('Dati proposti da Google Books.', { exact: false }).waitFor();
        assert.equal(await modulo.getByLabel('Titolo', { exact: true }).inputValue(), 'Pimpa. Che felicità');
        await isbn.fill('9788831000000');
        await modulo.getByRole('button', { name: 'Cerca ISBN' }).click();
        await modulo.getByText('Google Books non è disponibile. Nessuna corrispondenza in Open Library.', { exact: false }).waitFor();
        await modulo.locator('[data-foto-isbn]').setInputFiles({
            name: 'ISBN.png', mimeType: 'image/png', buffer: Buffer.from(codiceFoto, 'base64')
        });
        await modulo.getByText('Dati proposti da Open Library.', { exact: false }).waitFor();
        assert.equal(await modulo.getByLabel('ISBN', { exact: true }).inputValue(), '9780140328721');
        assert.equal(await modulo.getByLabel('Titolo', { exact: true }).inputValue(), 'Nuova copia simulata');
        assert.equal(await modulo.getByLabel('Editore', { exact: true }).inputValue(), 'Editore simulato');
        for (const dimensioni of [[1080, 1920], [1280, 720]]) {
            await pagina.evaluate(dimensioni => {
                window.dimensioniFotocamera = dimensioni;
                window.mostraCodicePiccolo = false;
            }, dimensioni);
            await modulo.getByLabel('ISBN', { exact: true }).clear();
            await modulo.getByRole('button', { name: 'Scansiona ISBN' }).click();
            await modulo.getByText('Inquadra il codice a barre ISBN sul retro del libro.').waitFor();
            assert(await modulo.locator('[data-inquadratura-isbn] video').evaluate((video, [larghezza, altezza]) =>
                video.videoWidth === larghezza && video.videoHeight === altezza
                && getComputedStyle(video).objectFit === 'cover'
                && video.clientWidth === video.parentElement.clientWidth
                && video.clientHeight === video.parentElement.clientHeight, dimensioni));
            await pagina.evaluate(() => { window.mostraCodicePiccolo = true; });
            await modulo.getByText('Dati proposti da Open Library.', { exact: false }).waitFor({ timeout: 10000 });
            assert.equal(await modulo.getByLabel('ISBN', { exact: true }).inputValue(), '9780140328721');
            assert.equal(await pagina.evaluate(() => tracciaIsbn.readyState), 'ended');
        }
        assert.equal(await modulo.getByLabel('Autore', { exact: true }).inputValue(), 'Autore simulato');
        assert.equal(await pagina.evaluate(() => scritture), 0);
        await modulo.getByRole('button', { name: 'Salva nuova copia' }).click();
        const copia = pagina.locator('.libro').filter({ hasText: 'Nuova copia simulata' });
        await copia.waitFor();
        const ricerchePrima = ricercheIsbn;
        await pagina.getByRole('button', { name: /Nuova copia/ }).click();
        await modulo.getByLabel('ISBN', { exact: true }).fill('0-14-032872-6');
        await modulo.getByRole('button', { name: 'Cerca ISBN' }).click();
        await modulo.getByText('Dati proposti dal catalogo.', { exact: false }).waitFor();
        assert.equal(await modulo.getByLabel('ISBN', { exact: true }).inputValue(), '9780140328721');
        assert.equal(ricercheIsbn, ricerchePrima);
        const editore = modulo.getByLabel('Editore', { exact: true });
        await editore.fill('ditore sim');
        await modulo.getByRole('option', { name: 'Editore simulato', exact: true }).click();
        assert.equal(await editore.inputValue(), 'Editore simulato');
        const autore = modulo.getByLabel('Autore', { exact: true });
        await autore.fill('aut');
        await autore.press('ArrowDown');
        await autore.press('Enter');
        assert.equal(await autore.inputValue(), 'Autore simulato');
        await modulo.getByRole('button', { name: 'Annulla', exact: true }).click();
        await copia.getByRole('button', { name: /Scheda/ }).click();
        const pannello = pagina.locator('#scheda-copia .scheda');
        assert(await pannello.evaluate(el => el.clientWidth === innerWidth && el.scrollWidth <= el.clientWidth));
        await pannello.evaluate(el => { el.scrollTop = el.scrollHeight; });
        const indietroScheda = await pannello.getByRole('button', { name: 'Indietro' }).boundingBox();
        assert(indietroScheda.y >= 0 && indietroScheda.y + indietroScheda.height <= 720);
        await pagina.getByRole('button', { name: 'Modifica copia' }).click();
        await pagina.locator('#edit-stato').selectOption('perso');
        await pagina.getByRole('button', { name: /Salva modifiche/ }).click();
        await pagina.locator('#scheda-copia').getByRole('button', { name: 'Indietro' }).click();
        assert.equal(await copia.count(), 0);
        await pagina.getByRole('button', { name: 'Perse e danneggiate' }).click();
        await copia.waitFor();
        const storico = () => pagina.evaluate(() => irenusCopie.find(c => c.titolo === 'Nuova copia simulata').storicoStati.map(s => [s.da, s.a]));
        assert.deepEqual(await storico(), [['vendita', 'perso']]);
        await copia.getByRole('button', { name: /Scheda/ }).click();
        await pagina.getByRole('button', { name: 'Modifica copia' }).click();
        await pagina.locator('#edit-stato').selectOption('vendita');
        await pagina.getByRole('button', { name: /Salva modifiche/ }).click();
        await pagina.locator('#scheda-copia').getByRole('button', { name: 'Indietro' }).click();
        await pagina.getByRole('button', { name: 'Tutti', exact: true }).click();
        await copia.waitFor();
        assert.deepEqual(await storico(), [['vendita', 'perso'], ['perso', 'vendita']]);
        await copia.getByRole('button', { name: /Scheda/ }).click();
        await pagina.locator('#scheda-copia').getByRole('button', { name: 'Cedi', exact: true }).click();
        const cessione = pagina.getByRole('dialog', { name: 'Registra cessione' });
        await cessione.getByRole('button', { name: 'Annulla', exact: true }).click();
        assert.equal(await cessione.isVisible(), false);
        assert.deepEqual(await storico(), [['vendita', 'perso'], ['perso', 'vendita']]);
        await pagina.locator('#scheda-copia').getByRole('button', { name: 'Indietro' }).click();
        await copia.getByRole('button', { name: 'Cedi', exact: true }).click();
        assert.equal(await pagina.locator('#scheda-copia').count(), 0);
        await cessione.getByLabel('Prezzo di cessione (€)').fill('0');
        await cessione.getByLabel('Data di cessione').fill('2026-03-01');
        await cessione.getByLabel('Canale di vendita').selectOption('Privato');
        await cessione.getByRole('button', { name: 'Conferma cessione' }).click();
        await copia.locator('.tag.ceduto').waitFor();
        assert.equal(await copia.locator('time').getAttribute('datetime'), '2026-03-01');
        assert.deepEqual(await storico(), [['vendita', 'perso'], ['perso', 'vendita'], ['vendita', 'ceduto']]);
        assert.equal(await pagina.evaluate(() => irenusCopie.find(c => c.titolo === 'Nuova copia simulata').prezzoCessione), '0');
        assert.equal(await pagina.evaluate(() => irenusCopie.find(c => c.titolo === 'Nuova copia simulata').canaleCessione), 'Privato');
        assert.equal(await copia.getByRole('button', { name: 'Cedi', exact: true }).count(), 0);
        assert.equal(await pagina.locator('#scheda-copia').count(), 0);

        const altra = pagina.locator('.libro').filter({ hasText: 'Seconda copia di esempio' });
        await altra.getByRole('button', { name: /Scheda/ }).click();
        await pagina.getByRole('button', { name: 'Segnala come perso', exact: true }).click();
        const perdita = pagina.getByRole('dialog', { name: 'Segnala come perso' });
        await perdita.getByRole('button', { name: 'Conferma smarrimento' }).click();
        await pagina.locator('#scheda-copia .scheda-stato').getByText('Perso', { exact: true }).waitFor();
        assert.equal(await altra.count(), 0);
        await pagina.locator('#scheda-copia').getByRole('button', { name: 'Indietro' }).click();
        await pagina.getByRole('button', { name: 'Perse e danneggiate' }).click();
        await altra.waitFor();
        assert.equal(await pagina.evaluate(() => irenusCopie.find(c => c.titolo === 'Seconda copia di esempio').stato), 'perso');
        assert.deepEqual(await pagina.evaluate(() => [inizializzazioni, sottoscrizioni, scritture]), [0, 0, 0]);
        await pagina.reload();
        assert.equal(await copia.count(), 0);
        assert.deepEqual(errori, []);
        console.log('PASS nuova beta: sessione ricordata e logout, aggiornamento in diretta, riepilogo, scansione ISBN da foto e fotocamera, prova isolata, esclusione reversibile.');
    } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
