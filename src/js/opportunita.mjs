import { oggiRoma } from './dati-commerciali.mjs';
import { filtraMagazzino } from './economia.mjs';
import { analizzaOpportunita } from './motore-opportunita.mjs';

const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const perPagina = 8;

function nodo(tag, testo) {
    const elemento = document.createElement(tag);
    if (testo !== undefined) elemento.textContent = testo;
    return elemento;
}

function pulsante(testo, seleziona) {
    const elemento = nodo('button', testo);
    elemento.type = 'button';
    elemento.addEventListener('click', seleziona);
    return elemento;
}

function distribuzione(contenitore, fasce, oggi) {
    const massimo = Math.max(1, ...fasce.map(fascia => fascia.numero));
    contenitore.replaceChildren(...fasce.map(fascia => {
        const barra = pulsante(undefined, () => filtraMagazzino('anzianita', fascia.id, undefined, oggi, { opportunita: true }));
        barra.className = 'barra-riga riga-magazzino';
        barra.dataset.fascia = fascia.id;
        barra.disabled = fascia.numero === 0;
        const pista = nodo('span');
        pista.className = 'pista-magazzino';
        pista.setAttribute('aria-hidden', 'true');
        pista.style.setProperty('--colore-fascia', fascia.id === 'ignota' ? '#535e6c' : '#176da1');
        pista.style.setProperty('--larghezza-fascia', `${fascia.numero / massimo * 100}%`);
        barra.append(nodo('span', fascia.nome), pista, nodo('strong', String(fascia.numero)));
        return barra;
    }));
}

function elenco(contenitore, righe, descrivi, vuoto, pagina = 0) {
    contenitore.replaceChildren();
    if (!righe.length) {
        contenitore.append(nodo('p', vuoto));
        return;
    }

    const lista = nodo('ul');
    lista.className = 'elenco-opportunita';
    const stato = nodo('p');
    stato.setAttribute('role', 'status');
    const controlli = nodo('div');
    controlli.className = 'pagine-opportunita';
    const precedente = pulsante('Precedente', () => cambiaPagina(-1));
    const successiva = pulsante('Successiva', () => cambiaPagina(1));
    controlli.append(precedente, successiva);
    contenitore.append(stato, lista);
    if (righe.length > perPagina) contenitore.append(controlli);

    function cambiaPagina(passo) {
        mostra(pagina + passo);
        if (contenitore.id === 'priorita-opportunita') {
            lista.querySelector('button').focus({ preventScroll: true });
            stato.scrollIntoView({ block: 'start' });
        } else {
            (passo > 0 ? (successiva.disabled ? precedente : successiva)
                : (precedente.disabled ? successiva : precedente)).focus();
        }
    }

    function mostra(indice) {
        pagina = Math.max(0, Math.min(indice, Math.ceil(righe.length / perPagina) - 1));
        const inizio = pagina * perPagina;
        const fine = Math.min(inizio + perPagina, righe.length);
        lista.replaceChildren(...righe.slice(inizio, fine).map(copia => {
            const riga = nodo('li');
            const scheda = pulsante(copia.titolo, () => window.mostraScheda(copia.id));
            scheda.className = 'scheda-opportunita';
            scheda.setAttribute('aria-label', `Apri scheda: ${copia.titolo}${copia.autore ? ' · ' + copia.autore : ''}`);
            riga.append(scheda);
            if (copia.autore) riga.append(nodo('span', copia.autore));
            riga.append(nodo('p', descrivi(copia)));
            return riga;
        }));
        stato.textContent = `Copie ${inizio + 1}–${fine} di ${righe.length}`;
        contenitore.dataset.pagina = pagina;
        precedente.disabled = pagina === 0;
        successiva.disabled = fine === righe.length;
    }

    mostra(pagina);
}

function aggiorna(copie) {
    const oggi = oggiRoma();
    const dati = analizzaOpportunita(copie, oggi);
    document.getElementById('stato-opportunita').textContent = `Copie attualmente in vendita: ${dati.inVendita.length}`;
    distribuzione(document.getElementById('invenduti-opportunita'), dati.fasce, oggi);
    const priorita = document.getElementById('priorita-opportunita');
    elenco(priorita, dati.priorita,
        copia => `Da esaminare: ${copia.giorni} giorni ${copia.convenzionale ? "dal caricamento nel catalogo" : "dall’acquisto"}. Costo di acquisto: ${copia.costo === null ? 'non disponibile' : euro.format(copia.costo)}.`,
        'Nessuna copia in vendita con almeno 90 giorni dall’acquisto o dal caricamento.', Number(priorita.dataset.pagina || 0));
    const prezzi = document.getElementById('prezzi-opportunita');
    elenco(prezzi, dati.inVendita,
        copia => copia.base === null ? 'Valore base non disponibile.'
            : `${copia.fonte} · Valore base: ${euro.format(copia.base)} · Prezzo suggerito: ${euro.format(copia.suggerito)}`,
        'Nessuna copia in vendita.', Number(prezzi.dataset.pagina || 0));
}

document.addEventListener('irenus:catalogo', evento => aggiorna(evento.detail));
if (window.irenusCopie) aggiorna(window.irenusCopie);
