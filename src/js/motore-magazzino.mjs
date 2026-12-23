import { copiaFuoriCatalogo, permanenzaInVendita } from './stato-copia.mjs';
import { dataAcquistoEffettiva, dataCatalogo, importo, indicizzaVenditeComparabili, oggiRoma, stimaCommerciale } from './dati-commerciali.mjs';
import { distanza } from './motore-economico.mjs';

function fascePerGiorni(limiti) {
    return [...limiti, Infinity].map((limite, indice) => {
        const min = indice ? limiti[indice - 1] + 1 : 0;
        return limite === Infinity ? { id: `${min}+`, limite, nome: `Oltre ${min - 1} giorni` }
            : { id: `${min}-${limite}`, limite, nome: `${min}–${limite} giorni` };
    });
}

export const fasce = [
    ...fascePerGiorni([7, 15, 30, 60, 90, 180, 360]),
    { id: 'ignota', nome: 'Non determinabile' }
];

export const fasceVendita = fascePerGiorni([7, 15, 30, 60, 90, 180, 365]);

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
        const registrata = copia.stato === 'ceduto' ? dataCatalogo(copia.dataCessione) : null;
        const cessione = registrata && registrata <= oggi ? registrata : null;
        const permanenza = permanenzaInVendita(copia, oggi, cessione);
        const inserimento = cessione && dataCatalogo(copia.creato);
        const durata = cessione === null ? null : permanenza ??
            (inserimento && inserimento <= cessione ? distanza(inserimento, cessione) : 0);
        return {
            id: copia.id,
            titolo: copia.titolo || 'Senza titolo',
            autore: copia.autore,
            ricavo: copia.stato === 'ceduto' && (!registrata || cessione)
                ? importoNonNegativo(copia.prezzoCessione) : null,
            stato: copia.stato || 'collezione',
            costo: importoNonNegativo(copia.prezzoAcquisto),
            stima: copia.stato === 'vendita' ? stimaCommerciale(copia, comparabili).valore : null,
            anzianita: anzianitaAcquisto(copia, oggi).fascia,
            cessione,
            durata,
            fonteDurata: permanenza !== null ? 'storico' : inserimento && inserimento <= cessione ? 'inserimento' : 'cessione'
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
    const gruppi = new Map(fasceVendita.map(voce => [voce.id, []]));
    gruppi.set('senza-cessione', cedute.filter(copia => !copia.cessione));
    for (const copia of nelPeriodo) gruppi.get(fasceVendita.find(voce => copia.durata <= voce.limite).id).push(copia);
    return { nelPeriodo, gruppi };
}

export function analisiVendite(righe, periodo) {
    const { nelPeriodo, gruppi } = gruppiVendite(righe, periodo);
    const durate = nelPeriodo.filter(copia => copia.fonteDurata === 'storico').map(copia => copia.durata).sort((a, b) => a - b);
    const numero = durate.length;
    return {
        media: numero ? durate.reduce((somma, giorni) => somma + giorni, 0) / numero : null,
        mediana: numero ? (durate[Math.floor((numero - 1) / 2)] + durate[Math.floor(numero / 2)]) / 2 : null,
        numero,
        daInserimento: nelPeriodo.filter(copia => copia.fonteDurata === 'inserimento').length,
        zeroStimati: nelPeriodo.filter(copia => copia.fonteDurata === 'cessione').length,
        senzaCessione: gruppi.get('senza-cessione').length,
        fasce: fasceVendita.map(voce => ({
            ...voce, numero: gruppi.get(voce.id).length
        }))
    };
}

function conRoi(copia) {
    const roi = copia.costo > 0 ? (copia.ricavo - copia.costo) / copia.costo * 100 : null;
    return { ...copia, roi: Number.isFinite(roi) ? roi : null };
}

export function miglioriVenditePerRoi(righe, periodo, { limite = 5 } = {}) {
    const cedute = righe.filter(copia => copia.stato === 'ceduto' && copia.ricavo !== null);
    const vendite = periodo ? venditeNelPeriodo(cedute, periodo) : cedute;
    return vendite.map(conRoi)
        .filter(copia => copia.roi !== null)
        .sort((a, b) => b.roi - a.roi || (b.cessione ?? '').localeCompare(a.cessione ?? ''))
        .slice(0, limite);
}

export function miglioriVenditePerPrezzo(righe) {
    return righe.filter(copia => copia.stato === 'ceduto' && copia.ricavo !== null)
        .sort((a, b) => b.ricavo - a.ricavo || (b.cessione ?? '').localeCompare(a.cessione ?? ''))
        .slice(0, 3)
        .map(conRoi);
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
        return (gruppi.get(filtro.fascia) ?? []).map(copia => copia.id);
    }
    const gruppo = righe.filter(copia => copia.stato === 'vendita' && copia.anzianita === filtro.fascia);
    if (filtro.tipo === 'capitale') {
        gruppo.sort((a, b) => (b.costo ?? -1) - (a.costo ?? -1));
    }
    return gruppo.map(copia => copia.id);
}
