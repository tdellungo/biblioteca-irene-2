import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { leggiBackupLibri } from '../src/js/backup-libri.mjs';

const progetto = 'demo-irenus-rules';
const uid = 'proprietario-simulato';
const porta = Number(process.argv[2] ?? 8187);
assert(Number.isInteger(porta) && porta > 0 && porta <= 65535);
const origine = `http://127.0.0.1:${porta}`;
const radice = `/v1/projects/${progetto}/databases/(default)/documents`;
const template = await readFile(new URL('../firestore.rules.example', import.meta.url), 'utf8');
const segnaposto = "let uidConfigurato = '';";
assert.equal(template.split(segnaposto).length, 2, 'Atteso un solo segnaposto UID');

function identita(id, provider = 'google.com') {
    // Credenziale fittizia accettata dall'emulatore, confinata alla destinazione loopback.
    const codifica = valore => Buffer.from(JSON.stringify(valore)).toString('base64url');
    const ora = Math.floor(Date.now() / 1000);
    return `${codifica({ alg: 'none', typ: 'JWT' })}.${codifica({
        iss: `https://securetoken.google.com/${progetto}`, aud: progetto, sub: id, user_id: id,
        iat: ora, exp: ora + 3600, auth_time: ora, firebase: { sign_in_provider: provider, identities: {} }
    })}.`;
}

async function richiesta(percorso, { method = 'GET', token, dati } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (dati) headers['Content-Type'] = 'application/json';
    return fetch(origine + percorso, {
        method, headers, body: dati ? JSON.stringify(dati) : undefined, redirect: 'error',
        signal: AbortSignal.timeout(10000)
    });
}

async function caricaRegole(content) {
    const risposta = await richiesta(`/emulator/v1/projects/${progetto}:securityRules`, {
        method: 'PUT', dati: { rules: { files: [{ name: 'firestore.rules', content }] } }
    });
    const esito = await risposta.json();
    assert.equal(risposta.status, 200, JSON.stringify(esito));
    assert.deepEqual(esito.issues ?? [], [], 'Il compilatore deve accettare le regole senza diagnostica');
}

const proprietario = identita(uid);
const estraneo = identita('estraneo-simulato');
const providerErrato = identita(uid, 'password');
const prova = titolo => ({ fields: { titolo: { stringValue: titolo } } });
const libro = radice + '/libri/prova';
const elenco = radice + '/libri';

function operazioni(token) {
    return [
        ['get', libro, { token }],
        ['list', elenco, { token }],
        ['create', elenco + '?documentId=nuovo', { token, method: 'POST', dati: prova('Nuovo') }],
        ['update', libro + '?currentDocument.exists=true', { token, method: 'PATCH', dati: prova('Aggiornato') }],
        ['delete', libro, { token, method: 'DELETE' }]
    ];
}

async function esegui(caso, atteso, profilo) {
    const [nome, percorso, opzioni] = caso;
    const risposta = await richiesta(percorso, opzioni);
    const contenuto = await risposta.text();
    assert.equal(risposta.status, atteso, `${profilo}: ${nome}: ${contenuto}`);
    const corpo = contenuto ? JSON.parse(contenuto) : {};
    if (atteso === 403) assert.equal(corpo.error?.status, 'PERMISSION_DENIED');
    console.log(`${profilo}: ${nome} → ${risposta.status}`);
    return corpo;
}

await caricaRegole(template.replace(segnaposto, `let uidConfigurato = '${uid}';`));
await esegui(['create', elenco + '?documentId=prova', { token: proprietario, method: 'POST', dati: prova('Originale') }], 200, 'proprietario');
for (const [profilo, token] of [['anonimo', undefined], ['estraneo', estraneo], ['provider errato', providerErrato]]) {
    for (const caso of operazioni(token)) await esegui(caso, 403, profilo);
}
for (const caso of operazioni(proprietario)) {
    await esegui(caso, caso[0] === 'delete' ? 403 : 200, 'proprietario');
}
for (const collezione of [radice + '/altra', libro + '/sottocollezione']) {
    await esegui(['get fuori perimetro', collezione + '/prova', { token: proprietario }], 403, 'proprietario');
    await esegui(['list fuori perimetro', collezione, { token: proprietario }], 403, 'proprietario');
    await esegui(['create fuori perimetro', collezione + '?documentId=prova',
        { token: proprietario, method: 'POST', dati: prova('Fuori perimetro') }], 403, 'proprietario');
    await esegui(['update fuori perimetro', collezione + '/prova?currentDocument.exists=true',
        { token: proprietario, method: 'PATCH', dati: prova('Fuori perimetro') }], 403, 'proprietario');
    await esegui(['delete fuori perimetro', collezione + '/prova',
        { token: proprietario, method: 'DELETE' }], 403, 'proprietario');
}
for (const [profilo, token] of [['anonimo', undefined], ['estraneo', estraneo]]) {
    await esegui(['query export', radice + ':runQuery', { token, method: 'POST',
        dati: { structuredQuery: { from: [{ collectionId: 'libri' }] } } }], 403, profilo);
}

const backup = await leggiBackupLibri({ progetto, token: proprietario, fetcher: (url, opzioni) => {
    const { pathname } = new URL(url);
    assert.equal(pathname, radice + ':runQuery');
    return fetch(origine + pathname, { ...opzioni, redirect: 'error', signal: AbortSignal.timeout(10000) });
} });
assert.deepEqual(backup.documenti.map(doc => doc.id).sort(), ['nuovo', 'prova']);
assert.equal(backup.documenti.find(doc => doc.id === 'prova').campi.titolo.stringValue, 'Aggiornato');
console.log('proprietario: query export reale e backup tipizzato → 2 documenti');

await caricaRegole(template);
for (const [profilo, token] of [['anonimo', undefined], ['estraneo', estraneo], ['proprietario', proprietario]]) {
    for (const caso of operazioni(token)) await esegui(caso, 403, `UID vuoto / ${profilo}`);
}
await esegui(['query export', radice + ':runQuery', { token: proprietario, method: 'POST',
    dati: { structuredQuery: { from: [{ collectionId: 'libri' }] } } }], 403, 'UID vuoto / proprietario');
console.log('PASS: entrambi i template compilati; regole collaudate nell’emulatore Firestore.');
