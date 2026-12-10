import { dataCatalogo } from './dati-commerciali.mjs';

const stati = {
    collezione: 'In collezione',
    vendita: 'In vendita',
    ceduto: 'Ceduto',
    perso: 'Perso',
    danneggiato: 'Danneggiato · fuori catalogo'
};

export const statoCopia = copia => Object.hasOwn(stati, copia.stato) ? stati[copia.stato] : stati.collezione;
export const copiaFuoriCatalogo = copia => copia.stato === 'perso' || copia.stato === 'danneggiato';

export function patchStato(copia, stato, istante = new Date()) {
    const precedente = copia.stato || 'collezione';
    if (stato === precedente || !Object.hasOwn(stati, stato)) return {};
    return {
        storicoStati: [
            ...(Array.isArray(copia.storicoStati) ? copia.storicoStati : []),
            { da: precedente, a: stato, il: istante.toISOString() }
        ]
    };
}

export function permanenzaInVendita(copia, oggi, cessione) {
    if (!Array.isArray(copia.storicoStati)) return null;
    const cambio = copia.storicoStati.at(-1);
    if (!cambio || cambio.a !== copia.stato) return null;
    let inizio;
    let fine;
    if (copia.stato === 'vendita') {
        inizio = cambio;
        fine = oggi;
    } else if (copia.stato === 'ceduto' && cambio.da === 'vendita') {
        inizio = copia.storicoStati.at(-2);
        fine = cessione;
    }
    const da = inizio?.a === 'vendita' ? dataCatalogo(inizio.il) : null;
    return da && fine && da <= fine && fine <= oggi
        ? (Date.parse(fine) - Date.parse(da)) / 86400000
        : null;
}
