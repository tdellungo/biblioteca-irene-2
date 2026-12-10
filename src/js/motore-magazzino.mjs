import { copiaFuoriCatalogo, permanenzaInVendita } from './stato-copia.mjs';
import { dataAcquistoEffettiva, dataCatalogo, giorniVenditaEffettivi, importo, indicizzaVenditeComparabili, oggiRoma, stimaCommerciale } from './dati-commerciali.mjs';
import { distanza } from './motore-economico.mjs';

export const fasce = [
    { id: '0-89', limite: 89, nome: '0–89 giorni' },
    { id: '90-179', limite: 179, nome: '90–179 giorni' },
    { id: '180-364', limite: 364, nome: '180–364 giorni' },
    { id: '365+', limite: Infinity, nome: '365 giorni e oltre' },
    { id: 'ignota', nome: 'Non determinabile' }
];

export const tipiMagazzino = {
    anzianita: 'Anzianità delle copie in vendita',
    capitale: 'Capitale immobilizzato',
    vendita: 'Tempi di vendita delle copie cedute'
};

function fascia(giorni) {
    return giorni === null ? 'ignota' : fasce.find(voce => giorni <= voce.limite).id;
}

export function importoNonNegativo(valoreOriginale) {
    const numero = importo(valoreOriginale);
    return numero !== null && numero >= 0 ? numero : null;
}

function totale(valori) {
    const noti = valori.filter(numero => numero !== null);
    return {
        valore: noti.length || !valori.length ? noti.reduce((somma, numero) => somma + numero, 0) : null,
        mancanti: valori.length - noti.length
    };
}

export function anzianitaAcquisto(copia, oggi) {
    const { data, convenzionale } = dataAcquistoEffettiva(copia);
    const giorni = data && data <= oggi ? distanza(data, oggi) : null;
    return { giorni, fascia: fascia(giorni), convenzionale };
}

export function preparaMagazzino(copie, oggi = oggiRoma()) {
    const comparabili = indicizzaVenditeComparabili(copie, oggi);
    return copie.map(copia => {
        const cessione = copia.stato === 'ceduto' ? dataCatalogo(copia.dataCessione) : null;
        return {
            id: copia.id,
            stato: copia.stato || 'collezione',
            costo: importoNonNegativo(copia.prezzoAcquisto),
            stima: copia.stato === 'vendita' ? stimaCommerciale(copia, comparabili).valore : null,
            anzianita: anzianitaAcquisto(copia, oggi).fascia,
            cessione: cessione && cessione <= oggi ? cessione : null,
            durata: giorniVenditaEffettivi(copia, oggi),
            permanenza: permanenzaInVendita(copia, oggi, cessione)
        };
    });
}

function venditeNelPeriodo(cedute, periodo) {
    if (!periodo) return [];
    return cedute.filter(copia => copia.cessione && copia.cessione >= periodo.inizio && copia.cessione <= periodo.fine);
}

function gruppiVendite(righe, periodo) {
    const cedute = righe.filter(copia => copia.stato === 'ceduto');
    const nelPeriodo = venditeNelPeriodo(cedute, periodo);
    const gruppi = new Map(fasce.map(voce => [voce.id, []]));
    gruppi.set('senza-cessione', cedute.filter(copia => !copia.cessione));
    for (const copia of nelPeriodo) gruppi.get(fascia(copia.durata)).push(copia);
    return { nelPeriodo, gruppi };
}

export function analisiVendite(righe, periodo) {
    const { nelPeriodo, gruppi } = gruppiVendite(righe, periodo);
    const durate = nelPeriodo.map(copia => copia.durata).filter(giorni => giorni !== null).sort((a, b) => a - b);
    const numero = durate.length;
    const permanenze = nelPeriodo.map(copia => copia.permanenza).filter(Number.isFinite);
    return {
        media: numero ? durate.reduce((somma, giorni) => somma + giorni, 0) / numero : null,
        mediana: numero ? (durate[Math.floor((numero - 1) / 2)] + durate[Math.floor(numero / 2)]) / 2 : null,
        numero,
        permanenze: permanenze.length,
        permanenzaMedia: permanenze.length ? permanenze.reduce((totale, giorni) => totale + giorni, 0) / permanenze.length : null,
        mancanti: nelPeriodo.length - numero,
        senzaCessione: gruppi.get('senza-cessione').length,
        fasce: fasce.map(voce => ({
            ...voce, numero: gruppi.get(voce.id).length
        }))
    };
}

export function fotografiaMagazzino(righe, data, oggi = oggiRoma()) {
    // Acquisto e cessione documentano movimenti, non l'ingresso o l'uscita dallo stato "vendita".
    if (data !== oggi) return null;
    const inVendita = righe.filter(copia => copia.stato === 'vendita');
    const personali = righe.filter(copia => copia.stato === 'collezione');
    const cedute = righe.filter(copia => copia.stato === 'ceduto');
    const escluse = righe.filter(copiaFuoriCatalogo);
    return {
        numero: inVendita.length,
        personali: personali.length,
        cedute: cedute.length,
        escluse: escluse.length,
        altriStati: righe.length - inVendita.length - personali.length - cedute.length - escluse.length,
        immobilizzato: totale(inVendita.map(copia => copia.costo)),
        personale: totale(personali.map(copia => copia.costo)),
        stimato: totale(inVendita.map(copia => copia.stima)),
        fasce: fasce.map(voce => {
            const gruppo = inVendita.filter(copia => copia.anzianita === voce.id);
            return { ...voce, numero: gruppo.length, capitale: totale(gruppo.map(copia => copia.costo)) };
        })
    };
}

export function selezionaCopieMagazzino(righe, filtro) {
    if (filtro.tipo === 'vendita') {
        const { gruppi } = gruppiVendite(righe, filtro.periodo);
        return gruppi.get(filtro.fascia).map(copia => copia.id);
    }
    const gruppo = righe.filter(copia => copia.stato === 'vendita' && copia.anzianita === filtro.fascia);
    if (filtro.tipo === 'capitale') {
        gruppo.sort((a, b) => (b.costo ?? -1) - (a.costo ?? -1));
    }
    return gruppo.map(copia => copia.id);
}
