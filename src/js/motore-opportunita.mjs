import { indicizzaVenditeComparabili, oggiRoma, stimaCommerciale, suggerisciPrezzo } from './dati-commerciali.mjs';
import { anzianitaAcquisto, fasce, importoNonNegativo } from './motore-magazzino.mjs';

export function analizzaOpportunita(copie, oggi = oggiRoma()) {
    const vendite = indicizzaVenditeComparabili(copie, oggi);
    const inVendita = copie.filter(copia => copia.stato === 'vendita').map(copia => {
        const { giorni, fascia, convenzionale } = anzianitaAcquisto(copia, oggi);
        const stima = stimaCommerciale(copia, vendite);
        return {
            id: copia.id,
            titolo: copia.titolo || 'Senza titolo',
            autore: copia.autore,
            cover: copia.cover,
            giorni,
            fascia,
            convenzionale,
            costo: importoNonNegativo(copia.prezzoAcquisto),
            base: stima.valore,
            fonte: stima.storico !== null ? 'Vendite comparabili' : stima.manuale !== null ? 'Stima manuale' : null,
            suggerito: suggerisciPrezzo(stima.valore)
        };
    });
    return {
        inVendita,
        fasce: fasce.map(voce => ({ ...voce, numero: inVendita.filter(copia => copia.fascia === voce.id).length })),
        priorita: inVendita.filter(copia => copia.giorni !== null && copia.giorni >= 90)
            .sort((a, b) => b.giorni - a.giorni)
    };
}
