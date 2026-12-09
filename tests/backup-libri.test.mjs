import test from 'node:test';
import assert from 'node:assert/strict';
import { leggiBackupLibri, serializzaBackup, verificaBackup } from '../src/js/backup-libri.mjs';

const progetto = 'irenus-test';
const readTime = '2026-12-09T10:24:30.123456Z';
const name = `projects/${progetto}/databases/(default)/documents/libri/copia-1`;
const fields = JSON.parse(`{"__proto__":{"stringValue":"campo"}, "intero":{"integerValue":"9223372036854775807"},
    "double":{"doubleValue":1},"zero":{"doubleValue":-0},"nan":{"doubleValue":"NaN"},
    "data":{"timestampValue":"2026-12-09T10:24:30.123456789Z"},"null":{"nullValue":null},
    "dati":{"arrayValue":{"values":[{"mapValue":{"fields":{"b":{"booleanValue":true},"x":{"bytesValue":"AQID"}}}},
    {"geoPointValue":{"latitude":1,"longitude":2}},{"referenceValue":"${name}"}]}},
    "vuota":{"arrayValue":{}}}`);
const riga = { readTime, document: { name, fields, createTime: readTime, updateTime: readTime } };
const leggi = righe => leggiBackupLibri({ progetto, token: 'simulato', fetcher: async () => ({ ok: true, json: async () => righe }) });

test('query integrale e backup tipizzato senza perdita di precisione o campi', async () => {
    const backup = await leggiBackupLibri({ progetto, token: 'simulato', fetcher: async (url, opzioni) => {
        assert.match(url, /firestore\.googleapis\.com.*documents:runQuery$/);
        assert.equal(opzioni.method, 'POST');
        assert.deepEqual(JSON.parse(opzioni.body), { structuredQuery: { from: [{ collectionId: 'libri' }] } });
        return { ok: true, json: async () => [riga, { done: true }] };
    } });
    const testo = serializzaBackup(backup);
    assert.deepEqual(JSON.parse(testo).documenti[0], { id: 'copia-1', campi: fields, createTime: readTime, updateTime: readTime });
    assert.deepEqual(await verificaBackup(testo), { numeroDocumenti: 1, progetto, lettoIl: readTime });
});

test('verifica rifiuta troncamento, contenuto alterato, ID duplicati e risposte parziali', async () => {
    const backup = await leggi([riga]);
    const testo = serializzaBackup(backup);
    await assert.rejects(() => verificaBackup(testo.slice(0, -1)));
    await assert.rejects(() => verificaBackup(testo.replace('9223372036854775807', '9223372036854775806')), /SHA-256/);
    await assert.rejects(() => verificaBackup(testo.replace('"numeroDocumenti":1', '"numeroDocumenti":2')));
    await assert.rejects(() => leggi([riga, riga]), /duplicato/);
    await assert.rejects(() => leggi([riga, { error: { code: 14 } }]));
    await assert.rejects(() => leggi([{ readTime, document: { ...riga.document, fields: { a: { altro: true } } } }]));
    const vuoto = await leggi([{ readTime }]);
    assert.equal((await verificaBackup(serializzaBackup(vuoto))).numeroDocumenti, 0);
});

test('senza token il backup non contatta Firestore', async () => {
    await assert.rejects(() => leggiBackupLibri({ progetto, fetcher: () => assert.fail('Lettura inattesa') }),
        /accesso amministratore/);
});
