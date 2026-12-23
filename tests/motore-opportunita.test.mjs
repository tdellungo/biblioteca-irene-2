import test from 'node:test';
import assert from 'node:assert/strict';
import { analizzaOpportunita } from '../src/js/motore-opportunita.mjs';
import { preparaMagazzino, selezionaCopieMagazzino } from '../src/js/motore-magazzino.mjs';
import { distanza, sposta } from '../src/js/motore-economico.mjs';

const oggi = '2026-12-07';
const vendita = (id, altri = {}) => ({ id, titolo: id, stato: 'vendita', ...altri });

test('priorità da 90 giorni, anche da caricamento, con ordine stabile e costi ignoti distinti', () => {
    const copie = [
        vendita('89', { dataAcquisto: sposta(oggi, -89) }),
        vendita('90-a', { dataAcquisto: sposta(oggi, -90), prezzoAcquisto: 0 }),
        vendita('90-b', { dataAcquisto: sposta(oggi, -90) }),
        vendita('365', { dataAcquisto: sposta(oggi, -365) }),
        vendita('vecchia senza data', { creato: '2010-01-01' }),
        vendita('futura', { dataAcquisto: sposta(oggi, 1) }),
        vendita('invalida', { dataAcquisto: '2026-02-30' }),
        vendita('personale', { stato: 'collezione', dataAcquisto: '2010-01-01' }),
        vendita('ceduta', { stato: 'ceduto', dataAcquisto: '2010-01-01' })
    ];
    const dati = analizzaOpportunita(copie, oggi);
    assert.deepEqual(dati.priorita.map(({ id, giorni, costo }) => [id, giorni, costo]),
        [['vecchia senza data', distanza('2010-01-01', oggi), null], ['365', 365, null], ['90-a', 90, 0], ['90-b', 90, null]]);
    assert.deepEqual(dati.fasce.map(voce => voce.numero), [0, 0, 0, 0, 3, 0, 0, 2, 2]);
    for (const { id, numero } of dati.fasce) {
        assert.equal(selezionaCopieMagazzino(preparaMagazzino(copie, oggi), { tipo: 'anzianita', fascia: id }).length, numero);
    }
});

test('prezzi informativi da comparabili o stima manuale, con zero valido e base assente', () => {
    const dati = analizzaOpportunita([
        vendita('storica', { isbn: '123', stimaValore: 50 }),
        vendita('manuale', { stimaValore: 0 }),
        vendita('ignota', { prezzoAcquisto: 30, stimaValore: -1 }),
        vendita('ceduta-a', { stato: 'ceduto', isbn: '123', prezzoCessione: '12,50' }),
        vendita('ceduta-b', { stato: 'ceduto', isbn: '123', prezzoCessione: 12.5 }),
        vendita('personale', { stato: 'collezione', stimaValore: 7 })
    ], oggi);
    assert.deepEqual(dati.inVendita.map(({ id, base, fonte, suggerito }) => [id, base, fonte, suggerito]), [
        ['storica', 12.5, 'Vendite comparabili', 14.5],
        ['manuale', 0, 'Stima manuale', 2],
        ['ignota', null, null, null]
    ]);
});
