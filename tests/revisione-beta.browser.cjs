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

(async () => {
    const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
    try {
        const pagina = await browser.newPage({ viewport: { width: 390, height: 844 } });
        const errori = [];
        pagina.on('pageerror', errore => errori.push(errore.message));
        await pagina.addInitScript(() => Object.assign(window, { scritture: 0, inizializzazioni: 0, sottoscrizioni: 0, sganci: 0 }));
        await pagina.route('**/*', async route => {
            const url = new URL(route.request().url());
            const nome = url.pathname.split('/').at(-1);
            if (url.hostname === 'www.gstatic.com') {
                const body = { 'firebase-app.js': app, 'firebase-auth.js': auth, 'firebase-firestore.js': firestore }[nome];
                assert(body, url.href);
                return route.fulfill({ contentType: 'text/javascript', body });
            }
            assert.equal(url.origin + '/', base);
            if (nome === 'accesso-config.mjs') return route.fulfill({
                contentType: 'text/javascript',
                body: `export const solaLettura = true; export const hashUidAmministratore = '${hash}';`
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
        assert.equal(await pagina.getByRole('button', { name: /Nuova copia/ }).isVisible(), false);
        await pagina.evaluate(() => pubblica([{ id: 'finta', titolo: 'Dato dalla cache' }], { fromCache: true }));
        assert.equal(await pagina.getByText('Dato dalla cache', { exact: true }).count(), 0);
        await pagina.evaluate(() => pubblica([{ id: 'nuova', titolo: 'Aggiornata dalla versione 1', dataAcquisto: '2026-03-01' }]));
        await pagina.getByText('Aggiornata dalla versione 1', { exact: true }).waitFor();
        await pagina.locator('.stat-card[data-riepilogo]').first().click();
        const dettaglio = pagina.locator('#dettaglio-riepilogo');
        await dettaglio.getByRole('button', { name: 'Aggiornata dalla versione 1' }).click();
        await pagina.locator('#scheda-copia .scheda-header').getByText(/Data acquisto.*01\/03\/2026/).waitFor();
        assert.equal(await pagina.getByRole('button', { name: 'Modifica copia' }).isVisible(), false);
        await pagina.reload();
        await pagina.getByRole('heading', { name: 'Copia iniziale', exact: true }).waitFor();
        await pagina.getByRole('button', { name: 'Esci', exact: true }).click();
        await accedi.waitFor();
        assert.equal(await pagina.evaluate(() => sganci), 1);
        await pagina.evaluate(() => pubblica([{ id: 'ritardo', titolo: 'Dato arrivato dopo l’uscita' }]));
        assert.equal(await pagina.getByText('Dato arrivato dopo l’uscita', { exact: true }).count(), 0);

        await pagina.getByRole('link', { name: 'Apri il catalogo di prova' }).click();
        await pagina.getByRole('button', { name: /Nuova copia/ }).click();
        const modulo = pagina.getByRole('form', { name: 'Nuova copia' });
        await modulo.getByLabel('Titolo').fill('Nuova copia simulata');
        await modulo.getByRole('button', { name: 'Salva nuova copia' }).click();
        const copia = pagina.locator('.libro').filter({ hasText: 'Nuova copia simulata' });
        await copia.getByRole('button', { name: /Scheda/ }).click();
        await pagina.getByRole('button', { name: 'Modifica copia' }).click();
        await pagina.locator('#edit-stato').selectOption('perso');
        await pagina.getByRole('button', { name: /Salva modifiche/ }).click();
        await pagina.locator('#scheda-copia').getByRole('button', { name: 'Indietro' }).click();
        assert.equal(await copia.count(), 0);
        await pagina.getByRole('button', { name: 'Perse e danneggiate' }).click();
        await copia.waitFor();
        const storico = () => pagina.evaluate(() => irenusCopie.find(c => c.titolo === 'Nuova copia simulata').storicoStati.map(s => [s.da, s.a]));
        assert.deepEqual(await storico(), [['collezione', 'perso']]);
        await copia.getByRole('button', { name: /Scheda/ }).click();
        await pagina.getByRole('button', { name: 'Modifica copia' }).click();
        await pagina.locator('#edit-stato').selectOption('vendita');
        await pagina.getByRole('button', { name: /Salva modifiche/ }).click();
        await pagina.locator('#scheda-copia').getByRole('button', { name: 'Indietro' }).click();
        await pagina.getByRole('button', { name: 'Tutti', exact: true }).click();
        await copia.waitFor();
        assert.deepEqual(await storico(), [['collezione', 'perso'], ['perso', 'vendita']]);
        assert.deepEqual(await pagina.evaluate(() => [inizializzazioni, sottoscrizioni, scritture]), [0, 0, 0]);
        await pagina.reload();
        assert.equal(await copia.count(), 0);
        assert.deepEqual(errori, []);
        console.log('PASS nuova beta: sessione ricordata e logout, aggiornamento in diretta, riepilogo, scheda, prova isolata, esclusione reversibile.');
    } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
