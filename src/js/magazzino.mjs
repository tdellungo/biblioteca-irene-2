import { oggiRoma } from './dati-commerciali.mjs';
import { azzeraFiltro, filtraMagazzino } from './economia.mjs';
import { navigazionePeriodo, periodoCruscotto, ripristinaFocusPeriodo } from './periodo-grafico.mjs';
import { analisiVendite, fotografiaMagazzino, miglioriVenditePerPrezzo, miglioriVenditePerRoi, preparaMagazzino, tipiMagazzino } from './motore-magazzino.mjs';

const $ = id => document.getElementById(id);
const numero = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 });
const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const colori = ['#176da1', '#247862', '#8e541e', '#744991', '#535e6c'];
let copie = window.irenusCopie ?? null;
let scartoVendite = 0;
let scartoClassifica = 0;
export function azzeraPeriodoVendite() { scartoVendite = 0; }

function elemento(tag, testo) {
    const nodo = document.createElement(tag);
    if (testo !== undefined) nodo.textContent = testo;
    return nodo;
}

function card(titolo) {
    const articolo = elemento('article');
    articolo.className = 'cruscotto-card';
    articolo.append(elemento('h4', titolo));
    return articolo;
}

function indicatore(contenitore, titolo, valore, nota) {
    const articolo = card(titolo);
    contenitore.append(articolo);
    articolo.append(elemento('strong', valore));
    if (nota) articolo.append(elemento('p', nota));
}

function denaro({ valore, mancanti }) {
    if (valore === null) return 'Non determinabile';
    return euro.format(valore) + (mancanti ? ' · totale parziale' : '');
}

function giorni(valore) {
    return valore === null ? 'Non determinabile' : numero.format(valore) + ' giorni';
}

function grafico(tipo, righe, periodo, oggi) {
    const articolo = card(tipiMagazzino[tipo]);
    const capitale = tipo === 'capitale';
    const valori = righe.map(riga => capitale ? riga.capitale.valore ?? 0 : riga.numero);
    const lista = elemento('div');
    lista.className = 'fasce-magazzino';
    const max = Math.max(1, ...valori);
    const totale = valori.reduce((somma, valore) => somma + valore, 0);
    if (capitale && totale > 0) {
        let inizio = 0;
        const segmenti = valori.flatMap((valore, indice) => {
            if (!valore) return [];
            const fine = inizio + valore / totale * 100;
            const segmento = `${colori[indice % colori.length]} ${inizio}% ${fine}%`;
            inizio = fine;
            return [segmento];
        });
        const anello = elemento('div');
        anello.className = 'anello-magazzino';
        anello.style.backgroundImage = `conic-gradient(${segmenti.join(',')})`;
        anello.setAttribute('aria-hidden', 'true');
        articolo.append(anello);
    }
    if (tipo === 'anzianita') articolo.append(elemento('p',
        'Si usa la data di acquisto. Se manca, si usa il caricamento nel catalogo. Le date non valide o future non sono conteggiate.'));
    if (capitale) {
        const nota = totale > 0 ? 'L’anello rappresenta i soli costi noti.' : 'Nessun costo positivo noto da rappresentare.';
        articolo.append(elemento('p', nota + ' Seleziona una voce per aprire il catalogo ordinato per costo.'));
    }
    righe.forEach((riga, indice) => {
        const rigaFiltro = elemento('button');
        rigaFiltro.type = 'button';
        rigaFiltro.className = 'barra-riga riga-magazzino';
        rigaFiltro.dataset.fascia = riga.id;
        rigaFiltro.disabled = riga.numero === 0;
        const valore = capitale ? denaro(riga.capitale) : numero.format(riga.numero);
        const colore = riga.id === 'ignota' || riga.id === 'senza-cessione' ? '#535e6c' : colori[indice % colori.length];
        rigaFiltro.append(elemento('span', riga.nome));
        const pista = elemento('span');
        pista.className = capitale ? 'campione-magazzino' : 'pista-magazzino';
        pista.setAttribute('aria-hidden', 'true');
        pista.style.setProperty('--colore-fascia', colore);
        pista.style.setProperty('--larghezza-fascia', `${valori[indice] / max * 100}%`);
        rigaFiltro.append(pista, elemento('strong', valore));
        if (capitale && riga.capitale.mancanti) {
            rigaFiltro.append(elemento('span', `Costi ignoti: ${riga.capitale.mancanti}`));
        }
        rigaFiltro.addEventListener('click', () => filtraMagazzino(tipo, riga.id, periodo, oggi));
        lista.append(rigaFiltro);
    });
    articolo.append(lista);
    return articolo;
}

function confrontoGiacenze(periodi, righe, oggi) {
    const articolo = card('Confronto delle giacenze e andamento del capitale');
    $('grafici-magazzino').append(articolo);
    for (const [nome, periodo] of [['Periodo selezionato', periodi.attuale], ['Periodo di confronto', periodi.precedente]]) {
        const situazione = fotografiaMagazzino(righe, periodo.fine, oggi);
        const valore = situazione
            ? `${situazione.numero} copie in vendita, capitale immobilizzato ${denaro(situazione.immobilizzato)}`
            : 'consistenza e capitale immobilizzato non determinabili';
        articolo.append(elemento('p', `${nome} al ${periodo.fine}: ${valore}.`));
    }
    articolo.append(elemento('p', 'L’andamento e la variazione tra giacenze richiedono lo storico degli ingressi in vendita e delle uscite dalla vendita.'));
}

export function aggiornaMagazzino() {
    if (copie === null) return;
    $('indicatori-magazzino').replaceChildren();
    $('grafici-magazzino').replaceChildren();
    const oggi = oggiRoma();
    const righe = preparaMagazzino(copie, oggi);
    const attuale = fotografiaMagazzino(righe, oggi, oggi);
    const altri = attuale.altriStati ? ` Stati non riconosciuti: ${attuale.altriStati}.` : '';
    $('copertura-magazzino').textContent = `Situazione al ${oggi}: ${attuale.numero} in vendita, ${attuale.personali} in collezione personale, ${attuale.cedute} cedute, ${attuale.escluse} perse o danneggiate fuori catalogo.${altri}`;
    const indicatori = $('indicatori-magazzino');
    const copieInVendita = elemento('article');
    copieInVendita.className = 'cruscotto-card';
    const apriCopie = elemento('button');
    apriCopie.type = 'button';
    apriCopie.className = 'apri-copie-in-vendita';
    apriCopie.append(elemento('span', 'Copie in vendita'), elemento('strong', numero.format(attuale.numero)));
    apriCopie.addEventListener('click', () => {
        azzeraFiltro();
        document.querySelector('[data-vista="catalogo"]').click();
        const filtro = document.querySelector('[data-filter="vendita"]');
        filtro.click();
        filtro.focus();
    });
    copieInVendita.replaceChildren(apriCopie);
    indicatori.append(copieInVendita);
    indicatore(indicatori, 'Capitale immobilizzato', denaro(attuale.immobilizzato),
        attuale.immobilizzato.mancanti ? `${attuale.immobilizzato.mancanti} senza costo` : '');
    indicatore(indicatori, 'Valore commerciale stimato', denaro(attuale.stimato),
        attuale.stimato.mancanti ? `${attuale.stimato.mancanti} senza stima` : '');
    indicatore(indicatori, 'Capitale nella collezione', denaro(attuale.personale),
        attuale.personale.mancanti ? `${attuale.personale.mancanti} senza costo` : '');

    const periodi = periodoCruscotto(oggi);
    const grafici = $('grafici-magazzino');
    grafici.append(grafico('anzianita', attuale.fasce, periodi.attuale, oggi),
        grafico('capitale', attuale.fasce, periodi.attuale, oggi));
    indicatore(grafici, 'Indice di rotazione', 'Non determinabile',
        'Manca uno storico dello stato di vendita sufficiente per calcolare il capitale medio immobilizzato.');
    confrontoGiacenze(periodi, righe, oggi);
    $('tempi-vendita-analisi').replaceChildren(graficoVendite(righe, oggi));
    $('classifica-roi-analisi').replaceChildren(classificaRoi(righe, oggi));
    const storico = card('Top 10 per ROI di sempre');
    aggiungiClassifica(storico, miglioriVenditePerRoi(righe, null, { limite: 10 }),
        'Nel catalogo non ci sono vendite con prezzo noto e costo d’acquisto positivo.');
    $('classifica-roi-storica').replaceChildren(storico);
    const prezzi = card('Top 3 per prezzo di vendita di sempre');
    aggiungiClassifica(prezzi, miglioriVenditePerPrezzo(righe),
        'Nel catalogo non ci sono vendite con prezzo noto.', { perPrezzo: true });
    $('classifica-prezzi-storica').replaceChildren(prezzi);
}

function graficoVendite(righe, oggi) {
    const { attuale, precedente } = periodoCruscotto(oggi, scartoVendite);
    const vendite = analisiVendite(righe, attuale);
    const confronto = analisiVendite(righe, precedente);
    const articolo = grafico('vendita', [...vendite.fasce, {
        id: 'senza-cessione', nome: 'Data di cessione non determinabile · fuori dal calcolo del periodo',
        numero: vendite.senzaCessione
    }], attuale, oggi);
    const lista = articolo.querySelector('.fasce-magazzino');
    articolo.insertBefore(elemento('p', `Durate registrate: ${vendite.numero}. Media: ${giorni(vendite.media)}. Mediana: ${giorni(vendite.mediana)}. Media del periodo precedente: ${giorni(confronto.media)}.`), lista);
    articolo.insertBefore(elemento('p', `Stime incluse nelle fasce: ${vendite.daInserimento} dalla data di inserimento, ${vendite.zeroStimati} a 0 giorni (dalla data di cessione). Media e mediana usano le sole durate registrate.`), lista);
    navigazionePeriodo(articolo, null, attuale, scartoVendite, (passo, tastiera) => {
        scartoVendite += passo;
        const aggiornato = graficoVendite(righe, oggi);
        articolo.replaceWith(aggiornato);
        if (tastiera) ripristinaFocusPeriodo(aggiornato, passo);
    });
    return articolo;
}

function classificaRoi(righe, oggi) {
    const { attuale } = periodoCruscotto(oggi, scartoClassifica, 'mese');
    const copie = miglioriVenditePerRoi(righe, attuale);
    const articolo = card('Le cinque copie con il ROI più alto');
    navigazionePeriodo(articolo, articolo, attuale, scartoClassifica, (passo, tastiera) => {
        scartoClassifica += passo;
        const aggiornato = classificaRoi(righe, oggi);
        articolo.replaceWith(aggiornato);
        if (tastiera) ripristinaFocusPeriodo(aggiornato, passo);
    }, { tipo: 'mese', precedenteVersoSinistra: true });
    aggiungiClassifica(articolo, copie, 'Nel periodo non ci sono vendite con prezzo noto e costo d’acquisto positivo.');
    return articolo;
}

function aggiungiClassifica(articolo, copie, messaggioVuoto, { perPrezzo = false } = {}) {
    if (!copie.length) {
        articolo.append(elemento('p', messaggioVuoto));
        return;
    }
    const lista = elemento('ol');
    lista.className = 'classifica-roi';
    for (const copia of copie) {
        const riga = elemento('li');
        const scheda = elemento('button', copia.titolo);
        scheda.type = 'button';
        scheda.className = 'scheda-opportunita';
        scheda.setAttribute('aria-label', `Apri scheda: ${copia.titolo}${copia.autore ? ' · ' + copia.autore : ''}`);
        scheda.addEventListener('click', () => window.mostraScheda(copia.id));
        const dati = elemento('div');
        dati.append(scheda);
        if (copia.autore) dati.append(elemento('span', copia.autore));
        const costo = copia.costo === null ? 'non disponibile' : euro.format(copia.costo);
        const roi = copia.roi === null ? 'non calcolabile' : numero.format(copia.roi) + ' %';
        const vendita = euro.format(copia.ricavo);
        dati.append(elemento('span', perPrezzo ? `Acquisto ${costo} · ROI ${roi}` : `Costo ${costo} · Vendita ${vendita}`));
        riga.append(dati, elemento('strong', perPrezzo ? `Vendita ${vendita}` : roi));
        lista.append(riga);
    }
    articolo.append(lista);
}

document.addEventListener('irenus:azzera-sessione', () => { scartoClassifica = 0; });
document.addEventListener('irenus:catalogo', evento => {
    copie = evento.detail;
    aggiornaMagazzino();
});
