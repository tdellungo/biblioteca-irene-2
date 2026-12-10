import { oggiRoma } from './dati-commerciali.mjs';
import { filtraMagazzino, periodoCruscotto } from './economia.mjs';
import { analisiVendite, fotografiaMagazzino, preparaMagazzino, tipiMagazzino } from './motore-magazzino.mjs';

const $ = id => document.getElementById(id);
const numero = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 });
const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const colori = ['#176da1', '#247862', '#8e541e', '#744991', '#535e6c'];
let copie = window.irenusCopie ?? null;

function elemento(tag, testo) {
    const nodo = document.createElement(tag);
    if (testo !== undefined) nodo.textContent = testo;
    return nodo;
}

function card(contenitore, titolo) {
    const articolo = elemento('article');
    articolo.className = 'cruscotto-card';
    articolo.append(elemento('h4', titolo));
    contenitore.append(articolo);
    return articolo;
}

function indicatore(titolo, valore, nota) {
    const articolo = card($('indicatori-magazzino'), titolo);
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
    const articolo = card($('grafici-magazzino'), tipiMagazzino[tipo]);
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
            const segmento = `${colori[indice]} ${inizio}% ${fine}%`;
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
        const colore = colori[Math.min(indice, colori.length - 1)];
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
}

function confrontoGiacenze(periodi, righe, oggi) {
    const articolo = card($('grafici-magazzino'), 'Confronto delle giacenze e andamento del capitale');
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
    indicatore('Copie attualmente in vendita', numero.format(attuale.numero));
    indicatore('Capitale immobilizzato', denaro(attuale.immobilizzato), `Copie in vendita con costo ignoto: ${attuale.immobilizzato.mancanti}.`);
    indicatore('Capitale nella collezione personale', denaro(attuale.personale), `Copie in collezione con costo ignoto: ${attuale.personale.mancanti}.`);
    indicatore('Valore commerciale stimato', denaro(attuale.stimato), `Valore storico da vendite comparabili o stima manuale registrata. Copie in vendita senza stima attendibile: ${attuale.stimato.mancanti}.`);
    indicatore('Indice di rotazione', 'Non determinabile', 'Manca uno storico dello stato di vendita sufficiente per calcolare il capitale medio immobilizzato.');

    let periodi = null;
    try {
        if (!$('controlli-periodo').checkValidity()) throw new Error('Correggi il periodo per confrontare vendite e giacenze.');
        periodi = periodoCruscotto(oggi);
    } catch (errore) {
        $('copertura-magazzino').textContent += ' ' + errore.message;
    }
    grafico('anzianita', attuale.fasce, periodi?.attuale, oggi);
    grafico('capitale', attuale.fasce, periodi?.attuale, oggi);
    if (!periodi) return;

    const vendite = analisiVendite(righe, periodi.attuale);
    const confronto = analisiVendite(righe, periodi.precedente);
    for (const [statistica, nome] of [['media', 'medio'], ['mediana', 'mediano']]) {
        indicatore(`Tempo ${nome} di vendita`, giorni(vendite[statistica]),
            `${vendite.numero} durate effettive nel periodo, ${vendite.mancanti} non determinabili. Confronto: ${giorni(confronto[statistica])} (${confronto.numero} durate effettive).`);
    }
    const notaDurata = $('indicatori-magazzino').lastElementChild;
    notaDurata.append(elemento('p', `Periodo misurato dall’acquisto alla cessione. Permanenza media in vendita: ${giorni(vendite.permanenzaMedia)} (${vendite.permanenze} copie con ingresso in vendita registrato).`));
    grafico('vendita', [...vendite.fasce, {
        id: 'senza-cessione', nome: 'Data di cessione non determinabile · fuori dal calcolo del periodo',
        numero: vendite.senzaCessione
    }], periodi.attuale, oggi);
    confrontoGiacenze(periodi, righe, oggi);
}

document.addEventListener('irenus:catalogo', evento => {
    copie = evento.detail;
    aggiornaMagazzino();
});
