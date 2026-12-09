const formato = 'irenus-firestore-json';
const versione = 2;
const collezione = 'libri';

function richiedi(condizione, messaggio = 'Struttura del backup non valida.') {
    if (!condizione) throw new Error(messaggio);
}

const oggetto = valore => valore !== null && typeof valore === 'object' && !Array.isArray(valore);
const dataUTC = valore => typeof valore === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/.test(valore) &&
    Number.isFinite(Date.parse(valore));

function campiValidi(campi) {
    return oggetto(campi) && Object.values(campi).every(valoreValido);
}

const tipi = {
    nullValue: v => v === null || v === 'NULL_VALUE',
    booleanValue: v => typeof v === 'boolean',
    integerValue: v => typeof v === 'string' && /^-?(0|[1-9]\d{0,18})$/.test(v) &&
        BigInt(v) >= -(2n ** 63n) && BigInt(v) < 2n ** 63n,
    doubleValue: v => Number.isFinite(v) || ['NaN', 'Infinity', '-Infinity', '-0'].includes(v),
    timestampValue: dataUTC,
    stringValue: v => typeof v === 'string',
    bytesValue: v => typeof v === 'string' && /^(?:[A-Za-z0-9+/_-]{4})*(?:[A-Za-z0-9+/_-]{2}(?:==)?|[A-Za-z0-9+/_-]{3}=?)?$/.test(v),
    referenceValue: v => typeof v === 'string' && /^projects\/[^/]+\/databases\/[^/]+\/documents\/.+/.test(v),
    geoPointValue: v => oggetto(v) && Object.keys(v).every(k => k === 'latitude' || k === 'longitude') &&
        Number.isFinite(v.latitude ?? 0) && Math.abs(v.latitude ?? 0) <= 90 &&
        Number.isFinite(v.longitude ?? 0) && Math.abs(v.longitude ?? 0) <= 180,
    arrayValue: v => oggetto(v) && Object.keys(v).every(k => k === 'values') &&
        (!Object.hasOwn(v, 'values') || (Array.isArray(v.values) && v.values.every(valoreValido))),
    mapValue: v => oggetto(v) && Object.keys(v).every(k => k === 'fields') &&
        (!Object.hasOwn(v, 'fields') || campiValidi(v.fields))
};

function valoreValido(valore) {
    if (!oggetto(valore)) return false;
    const chiavi = Object.keys(valore);
    return chiavi.length === 1 && Object.hasOwn(tipi, chiavi[0]) && tipi[chiavi[0]](valore[chiavi[0]]);
}

function jsonCanonico(valore) {
    if (Object.is(valore, -0)) return '-0';
    if (Array.isArray(valore)) return '[' + valore.map(jsonCanonico).join(',') + ']';
    if (oggetto(valore)) {
        return '{' + Object.keys(valore).sort().map(k => JSON.stringify(k) + ':' + jsonCanonico(valore[k])).join(',') + '}';
    }
    return JSON.stringify(valore);
}

async function digest(dati) {
    richiedi(globalThis.crypto?.subtle, 'Per verificare il backup apri il sito da localhost o in HTTPS.');
    const bytes = new TextEncoder().encode(jsonCanonico(dati));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

function verificaStruttura(dati) {
    richiedi(dati.formato === formato && dati.versione === versione, 'Versione del backup non supportata.');
    richiedi(dati.collezione === collezione && typeof dati.progetto === 'string' && /^[a-z0-9-]+$/.test(dati.progetto) &&
        dati.database === '(default)' && dataUTC(dati.esportatoIl) && dataUTC(dati.lettoIl) &&
        Array.isArray(dati.documenti) && dati.numeroDocumenti === dati.documenti.length);
    const ids = new Set();
    for (const doc of dati.documenti) {
        richiedi(oggetto(doc) && typeof doc.id === 'string' && doc.id.length > 0 && !doc.id.includes('/') &&
            !ids.has(doc.id) && campiValidi(doc.campi) && dataUTC(doc.createTime) && dataUTC(doc.updateTime),
        'Documento duplicato, incompleto o con un tipo Firestore non riconosciuto.');
        ids.add(doc.id);
    }
}

export async function leggiBackupLibri({ progetto, chiaveApi, token, signal, fetcher = fetch }) {
    richiedi(typeof progetto === 'string' && /^[a-z0-9-]+$/.test(progetto));
    const database = '(default)';
    const radice = `projects/${progetto}/databases/${database}/documents`;
    const headers = { 'Content-Type': 'application/json' };
    if (chiaveApi) headers['X-Goog-Api-Key'] = chiaveApi;
    richiedi(typeof token === 'string' && token.length > 0, 'È necessario l’accesso amministratore per il backup.');
    headers.Authorization = `Bearer ${token}`;
    const risposta = await fetcher(`https://firestore.googleapis.com/v1/${radice}:runQuery`, {
        method: 'POST', headers, cache: 'no-store', signal,
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collezione }] } })
    });
    richiedi(risposta.ok, `Lettura Firestore non riuscita (HTTP ${risposta.status}).`);
    const righe = await risposta.json();
    richiedi(Array.isArray(righe) && righe.length > 0);
    const documenti = [];
    let lettoIl;
    const prefisso = `${radice}/${collezione}/`;
    for (const riga of righe) {
        richiedi(oggetto(riga) && !riga.error && !riga.skippedResults);
        if (riga.readTime !== undefined) {
            richiedi(dataUTC(riga.readTime));
            lettoIl = riga.readTime;
        }
        if (Object.hasOwn(riga, 'document')) {
            const doc = riga.document;
            richiedi(oggetto(doc) && typeof doc.name === 'string' && doc.name.startsWith(prefisso));
            documenti.push({
                id: doc.name.slice(prefisso.length),
                campi: Object.hasOwn(doc, 'fields') ? doc.fields : {},
                createTime: doc.createTime,
                updateTime: doc.updateTime
            });
        } else {
            richiedi(riga.readTime !== undefined || (riga.done === true && lettoIl !== undefined));
        }
    }
    const dati = {
        formato, versione, progetto, database, collezione,
        esportatoIl: new Date().toISOString(), lettoIl,
        numeroDocumenti: documenti.length, documenti
    };
    verificaStruttura(dati);
    return { ...dati, integrita: { algoritmo: 'SHA-256', impronta: await digest(dati) } };
}

export function serializzaBackup(backup) {
    return jsonCanonico(backup);
}

export async function verificaBackup(testo) {
    const backup = JSON.parse(testo);
    richiedi(oggetto(backup));
    const { integrita, ...dati } = backup;
    verificaStruttura(dati);
    richiedi(integrita?.algoritmo === 'SHA-256' && typeof integrita.impronta === 'string' &&
        /^[a-f0-9]{64}$/.test(integrita.impronta) && integrita.impronta === await digest(dati),
    'Impronta SHA-256 non corrispondente. Non usare questo file per il ripristino.');
    return { numeroDocumenti: dati.numeroDocumenti, progetto: dati.progetto, lettoIl: dati.lettoIl };
}
