import { oggiRoma } from './dati-commerciali.mjs';
import { filtraMagazzino } from './economia.mjs';
import { analizzaOpportunita } from './motore-opportunita.mjs';

import { aggiungiCopertina, sorgenteCopertina } from './copertina.mjs';
import { scorrimentoOrizzontale } from './periodo-grafico.mjs';

const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });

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

function mostraCopie(contenitore, copie, descrivi, vuoto) {
    contenitore.replaceChildren();
    if (!copie.length) {
        delete contenitore.dataset.copia;
        delete contenitore.dataset.indice;
        contenitore.append(nodo('p', vuoto));
        return;
    }

    const riquadro = nodo('div');
    riquadro.className = 'copie-opportunita';
    const stato = nodo('p');
    stato.setAttribute('role', 'status');
    const finestra = nodo('div');
    finestra.className = 'finestra-copie-opportunita';
    const scheda = nodo('div');
    scheda.className = 'copia-opportunita';
    finestra.append(scheda);
    const controlli = nodo('div');
    controlli.className = 'pagine-opportunita';
    const precedente = pulsante('Precedente', () => cambia(-1, true));
    const successiva = pulsante('Successiva', () => cambia(1, true));
    controlli.append(precedente, successiva);
    contenitore.append(riquadro);
    riquadro.append(stato, finestra);
    if (copie.length > 1) {
        riquadro.append(controlli);
        scorrimentoOrizzontale(riquadro, direzione => cambia(-direzione, false), {
            durante: trascina, annulla: azzeraSpostamento
        });
    }

    const selezionata = copie.findIndex(copia => copia.id === contenitore.dataset.copia);
    let indice = selezionata >= 0 ? selezionata : Math.min(Number(contenitore.dataset.indice ?? 0), copie.length - 1);
    const movimentoRidotto = window.matchMedia('(prefers-reduced-motion: reduce)');
    let animazione;
    let spostamento = 0;
    mostra();

    function trascina(x) {
        if (movimentoRidotto.matches) return;
        animazione?.cancel();
        const oltreEstremo = (x > 0 && indice === 0) || (x < 0 && indice === copie.length - 1);
        const limite = finestra.clientWidth * 0.9;
        spostamento = Math.max(-limite, Math.min(limite, oltreEstremo ? x * 0.2 : x));
        scheda.style.transform = `translateX(${spostamento}px)`;
    }

    function animaEntrata(da, durata) {
        animazione?.cancel();
        scheda.style.removeProperty('transform');
        spostamento = 0;
        if (!movimentoRidotto.matches && da) {
            animazione = scheda.animate(
                [{ transform: `translateX(${da}px)` }, { transform: 'translateX(0)' }],
                { duration: durata, easing: 'ease-out' }
            );
        }
    }

    function azzeraSpostamento() {
        animaEntrata(spostamento, 150);
    }

    function cambia(passo, daPulsante) {
        const prossimo = indice + passo;
        if (prossimo < 0 || prossimo >= copie.length) {
            azzeraSpostamento();
            return;
        }
        indice = prossimo;
        mostra();
        animaEntrata(passo * finestra.clientWidth * 0.8, 220);
        if (!daPulsante) return;
        if (contenitore.id === 'priorita-opportunita') {
            scheda.querySelector('button').focus({ preventScroll: true });
            stato.scrollIntoView({ block: 'start' });
        } else if (document.activeElement?.disabled) {
            (passo > 0 ? precedente : successiva).focus();
        }
    }

    function mostra() {
        const copia = copie[indice];
        const copertina = nodo('div');
        copertina.className = 'libro-miniatura';
        copertina.setAttribute('aria-hidden', 'true');
        aggiungiCopertina(copertina, sorgenteCopertina(copia.cover), { miniatura: true });
        if (copertina.firstElementChild) copertina.firstElementChild.draggable = false;
        const dati = nodo('div');
        const apri = pulsante(copia.titolo, () => window.mostraScheda(copia.id));
        apri.className = 'scheda-opportunita';
        apri.setAttribute('aria-label', `Apri scheda: ${copia.titolo}${copia.autore ? ' · ' + copia.autore : ''}`);
        dati.append(apri);
        if (copia.autore) dati.append(nodo('span', copia.autore));
        dati.append(nodo('p', descrivi(copia)));
        scheda.replaceChildren(copertina, dati);
        stato.textContent = `Copia ${indice + 1} di ${copie.length}`;
        contenitore.dataset.indice = indice;
        contenitore.dataset.copia = copia.id;
        precedente.disabled = indice === 0;
        successiva.disabled = indice === copie.length - 1;
    }
}

function aggiorna(copie) {
    const oggi = oggiRoma();
    const dati = analizzaOpportunita(copie, oggi);
    document.getElementById('stato-opportunita').textContent = `Copie attualmente in vendita: ${dati.inVendita.length}`;
    distribuzione(document.getElementById('invenduti-opportunita'), dati.fasce, oggi);
    const priorita = document.getElementById('priorita-opportunita');
    mostraCopie(priorita, dati.priorita,
        copia => `Da esaminare: ${copia.giorni} giorni ${copia.convenzionale ? "dal caricamento nel catalogo" : "dall’acquisto"}. Costo di acquisto: ${copia.costo === null ? 'non disponibile' : euro.format(copia.costo)}.`,
        'Nessuna copia in vendita con almeno 90 giorni dall’acquisto o dal caricamento.');
    const prezzi = document.getElementById('prezzi-opportunita');
    mostraCopie(prezzi, dati.inVendita,
        copia => copia.base === null ? 'Valore base non disponibile.'
            : `${copia.fonte} · Valore base: ${euro.format(copia.base)} · Prezzo suggerito: ${euro.format(copia.suggerito)}`,
        'Nessuna copia in vendita.');
}

document.addEventListener('irenus:catalogo', evento => aggiorna(evento.detail));
if (window.irenusCopie) aggiorna(window.irenusCopie);
