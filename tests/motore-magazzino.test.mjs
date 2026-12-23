import test from 'node:test';
import assert from 'node:assert/strict';
import { periodi, sposta } from '../src/js/motore-economico.mjs';
import { analisiVendite, fotografiaMagazzino, miglioriVenditePerPrezzo, miglioriVenditePerRoi, preparaMagazzino, selezionaCopieMagazzino } from '../src/js/motore-magazzino.mjs';

const oggi = '2026-12-07';

test('fotografia: stati distinti, importi noti e parziali, stime registrate e costo zero', () => {
    const righe = preparaMagazzino([
        { stato: 'vendita', prezzoAcquisto: '1.234,56', stimaValore: '1.500,00' },
        { stato: 'vendita', prezzoAcquisto: 0, stimaValore: 0 },
        { stato: 'vendita', prezzoAcquisto: null, prezzoCessione: 99, stimaValore: -1 },
        { stato: 'collezione', prezzoAcquisto: 11 },
        { prezzoAcquisto: '2' },
        { stato: 'ceduto', prezzoAcquisto: 500 },
        { stato: 'altro', prezzoAcquisto: 700 }
    ], oggi);
    const attuale = fotografiaMagazzino(righe, oggi, oggi);
    assert.deepEqual([attuale.numero, attuale.personali, attuale.cedute, attuale.altriStati], [3, 2, 1, 1]);
    assert.deepEqual(attuale.immobilizzato, { valore: 1234.56, mancanti: 1 });
    assert.deepEqual(attuale.personale, { valore: 13, mancanti: 0 });
    assert.deepEqual(attuale.stimato, { valore: 1500, mancanti: 1 });
    const incompleto = fotografiaMagazzino(preparaMagazzino([{ stato: 'vendita', prezzoAcquisto: -1 }], oggi), oggi, oggi);
    assert.deepEqual(incompleto.immobilizzato, { valore: null, mancanti: 1 });
    assert.deepEqual(incompleto.personale, { valore: 0, mancanti: 0 });
});

test('anzianità: tutti i confini, data futura, data invalida e creato convenzionale', () => {
    const acquisti = [0, 7, 8, 15, 16, 30, 31, 60, 61, 90, 91, 180, 181, 360, 361, 900, -1].map(giorni => ({
        stato: 'vendita', dataAcquisto: sposta(oggi, -giorni)
    }));
    acquisti.push({ stato: 'vendita', creato: '2021-01-01' }, { stato: 'vendita', dataAcquisto: '2025-02-29' });
    const attuale = fotografiaMagazzino(preparaMagazzino(acquisti, oggi), oggi, oggi);
    assert.deepEqual(attuale.fasce.map(voce => voce.numero), [2, 2, 2, 2, 2, 2, 2, 3, 2]);
});

test('vendite: mediana e media, confronto di cessioni effettive e date non determinabili', () => {
    const ceduta = (id, inVendita, cessione, creato) => ({
        id, stato: 'ceduto', dataCessione: cessione, creato,
        storicoStati: inVendita && [
            { a: 'vendita', il: inVendita },
            { da: 'vendita', a: 'ceduto', il: cessione }
        ]
    });
    const righe = preparaMagazzino([
        ceduta('zero', '2026-12-01', '2026-12-01'),
        ceduta('otto', '2026-11-25', '2026-12-03'),
        ceduta('cento', '2026-08-29', '2026-12-07'),
        ceduta('da-inserimento', null, '2026-12-05', '2026-12-01'),
        ceduta('invertita', '2026-12-05', '2026-12-04', '2026-12-05'),
        ceduta('senza-cessione', '2026-11-01', null),
        ceduta('futura', '2026-12-01', '2026-12-08'),
        ceduta('precedente', '2026-10-30', '2026-11-01')
    ], oggi);
    const confronto = periodi({ tipo: 'mese', valore: '2026-12' }, oggi);
    const attuali = analisiVendite(righe, confronto.attuale);
    const precedenti = analisiVendite(righe, confronto.precedente);
    assert.deepEqual([attuali.media, attuali.mediana, attuali.numero, attuali.daInserimento, attuali.zeroStimati, attuali.senzaCessione], [36, 8, 3, 1, 1, 2]);
    assert.deepEqual([precedenti.media, precedenti.mediana, precedenti.numero], [2, 2, 1]);
    const due = analisiVendite(righe, { inizio: '2026-12-01', fine: '2026-12-03' });
    assert.equal(due.mediana, 4);
    assert.deepEqual(selezionaCopieMagazzino(righe, { tipo: 'vendita', fascia: '0-7', periodo: confronto.attuale }),
        ['zero', 'da-inserimento', 'invertita']);
    assert.deepEqual(selezionaCopieMagazzino(righe, { tipo: 'vendita', fascia: 'senza-cessione' }),
        ['senza-cessione', 'futura']);
    assert.equal(fotografiaMagazzino(righe, confronto.precedente.fine, oggi), null);
});

test('filtri di giacenza: capitale ordinato, costo zero prima del mancante, collezione esclusa', () => {
    const righe = preparaMagazzino([
        ['basso', 'vendita', 2], ['ignoto', 'vendita', null], ['alto', 'vendita', '20,00'],
        ['zero', 'vendita', 0], ['personale', 'collezione', 30], ['ceduto', 'ceduto', 20]
    ].map(([id, stato, prezzoAcquisto]) => ({ id, stato, prezzoAcquisto, dataAcquisto: oggi })), oggi);
    assert.deepEqual(selezionaCopieMagazzino(righe, { tipo: 'capitale', fascia: '0-7' }), ['alto', 'basso', 'zero', 'ignoto']);
    assert.deepEqual(selezionaCopieMagazzino(righe, { tipo: 'anzianita', fascia: '0-7' }), ['basso', 'ignoto', 'alto', 'zero']);
});

test('stima: precedenza alla moda dei comparabili, ripiego manuale e assenza distinta da zero', () => {
    const inVendita = { id: 'in-vendita', stato: 'vendita', isbn: '123', anno: '2000', editore: ' Editore ', stimaValore: 0 };
    const ceduta = (id, prezzoCessione, altro = {}) => ({
        ...inVendita, id, stato: 'ceduto', editore: 'editore', prezzoCessione, ...altro
    });
    const fonte = [
        ceduta('prima', '22,50'), ceduta('seconda', 22.5), ceduta('terza', 25),
        ceduta('altro-anno', 25, { anno: '2001' }), ceduta('altro-editore', 25, { editore: 'Altro' }),
        ceduta('altro-isbn', 25, { isbn: '456' }), ceduta('invalida', '25xyz'),
        ceduta('futura', 25, { dataCessione: '2026-12-08' }), ceduta('zero', 0)
    ];
    const stima = (copia, storico) => preparaMagazzino([copia, ...storico], oggi)[0].stima;
    assert.equal(stima(inVendita, fonte), 22.5);
    assert.equal(stima(inVendita, [...fonte, ceduta('pari', 25)]), 0);
    assert.equal(stima(inVendita, [ceduta('unica', 25)]), 0);
    assert.equal(stima({ ...inVendita, stimaValore: null, prezzoAcquisto: 2 }, []), null);
});

test('ogni barra dei tempi di vendita conta gli stessi identificativi del filtro', () => {
    const periodo = { inizio: '2026-12-01', fine: oggi };
    const durate = [0, 7, 8, 15, 16, 30, 31, 60, 61, 90, 91, 180, 181, 365, 366];
    const vendite = durate.map(giorni => ({
        id: String(giorni), stato: 'ceduto', creato: sposta(oggi, -giorni), dataCessione: oggi
    }));
    const righe = preparaMagazzino([...vendite,
        { id: 'zero stimato', stato: 'ceduto', dataCessione: oggi },
        { id: 'cessione ignota', stato: 'ceduto', creato: oggi },
        { id: 'cessione futura', stato: 'ceduto', dataCessione: sposta(oggi, 1) },
        { id: 'fuori periodo', stato: 'ceduto', dataCessione: '2026-11-30' },
        { id: 'in vendita', stato: 'vendita' }
    ], oggi);
    const analisi = analisiVendite(righe, periodo);
    assert.deepEqual([analisi.media, analisi.mediana], [null, null]);
    const attesi = [
        ['0', '7', 'zero stimato'], ['8', '15'], ['16', '30'], ['31', '60'], ['61', '90'],
        ['91', '180'], ['181', '365'], ['366'], ['cessione ignota', 'cessione futura']
    ];
    const fasce = [...analisi.fasce, { id: 'senza-cessione', numero: analisi.senzaCessione }];
    fasce.forEach(({ id, numero }, indice) => {
        const ids = selezionaCopieMagazzino(righe, { tipo: 'vendita', fascia: id, periodo });
        assert.deepEqual(ids, attesi[indice]);
        assert.equal(numero, ids.length);
    });
});

test('classifica delle cessioni del periodo per ROI, massimo cinque e costo positivo', () => {
    const ceduta = (id, prezzoAcquisto, prezzoCessione, altri = {}) => ({
        id, stato: 'ceduto', dataCessione: oggi, prezzoAcquisto, prezzoCessione, ...altri
    });
    const righe = preparaMagazzino([
        ceduta('uno', '10,00', 50), ceduta('due', 10, 30), ceduta('tre', 30, 40),
        ceduta('quattro', 10, 10), ceduta('cinque', 10, 5), ceduta('sei', 10, 0),
        ceduta('gratis', 0, 100), ceduta('senza costo', null, 100), ceduta('senza prezzo', 10, null),
        ceduta('data assente', 10, 100, { dataCessione: null, creato: oggi }),
        ceduta('precedente', 10, 100, { dataCessione: '2026-11-30' }),
        ceduta('futura', 10, 100, { dataCessione: '2026-12-08' }),
        ceduta('in vendita', 10, 100, { stato: 'vendita' })
    ], oggi);
    const primi = miglioriVenditePerRoi(righe, { inizio: '2026-12-01', fine: oggi });
    assert.deepEqual(primi.map(copia => copia.id), ['uno', 'due', 'tre', 'quattro', 'cinque']);
    const storico = miglioriVenditePerRoi(righe, null, { limite: 10 });
    assert.deepEqual(storico.map(copia => copia.id), ['precedente', 'data assente', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei']);
    assert.equal(primi[0].roi, 400);
    assert.equal(primi[4].roi, -50);
    assert.deepEqual(miglioriVenditePerRoi(righe, { inizio: '2026-11-01', fine: '2026-11-30' }).map(copia => copia.id), ['precedente']);
});

test('le tre cessioni più care riportano il ROI solo se il costo lo consente', () => {
    const ceduta = (id, prezzoCessione, prezzoAcquisto, altro = {}) => ({
        id, prezzoCessione, prezzoAcquisto, stato: 'ceduto', dataCessione: oggi, ...altro
    });
    const righe = preparaMagazzino([
        ceduta('ROI più alto', 10, 1),
        ceduta('senza costo', 45, null, { dataCessione: null }),
        ceduta('costo zero', 40, 0),
        ceduta('prezzo più alto', 50, 20),
        ceduta('senza prezzo', null, 2),
        ceduta('futura', 100, 2, { dataCessione: sposta(oggi, 1) })
    ], oggi);
    assert.deepEqual(miglioriVenditePerPrezzo(righe).map(({ id, ricavo, costo, roi }) => [id, ricavo, costo, roi]), [
        ['prezzo più alto', 50, 20, 150],
        ['senza costo', 45, null, null],
        ['costo zero', 40, 0, null]
    ]);
});
