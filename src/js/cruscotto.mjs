// Navigazione e selezione del periodo; nessun accesso diretto a Firestore.
import { aggiornaEconomia, azzeraPeriodiEconomia, mostraDettaglioEconomia } from "./economia.mjs";
import { aggiornaMagazzino, azzeraPeriodoVendite } from './magazzino.mjs';
import './opportunita.mjs';

const viste = document.querySelectorAll('[data-vista]');
const sezioni = document.querySelectorAll('[data-pannello]');
const indietro = document.getElementById('btn-indietro');
const controlli = document.querySelector('.controlli-periodo');
const inizio = { vista: 'catalogo', pannello: 'economia' };
const precedenti = [];
let corrente = inizio;

function mostraSelezione(pulsanti, attiva) {
    pulsanti.forEach(pulsante => {
        const selezionato = pulsante === attiva;
        pulsante.setAttribute('aria-pressed', String(selezionato));
        document.getElementById(pulsante.getAttribute('aria-controls')).hidden = !selezionato;
    });
}

function mostraDestinazione(destinazione) {
    corrente = destinazione;
    mostraSelezione(viste, [...viste].find(pulsante => pulsante.dataset.vista === corrente.vista));
    mostraSelezione(sezioni, [...sezioni].find(pulsante => pulsante.dataset.pannello === corrente.pannello));
    document.body.classList.toggle('vista-cruscotto-attiva', corrente.vista === 'cruscotto');
    controlli.hidden = corrente.pannello === 'opportunita' || corrente.dettaglio === 'vendite';
    if (!controlli.hidden) {
        const primaDelPeriodo = corrente.pannello === 'magazzino' ? 'indicatori-magazzino' : `titolo-${corrente.pannello}`;
        const elemento = document.getElementById(primaDelPeriodo);
        if (elemento.nextElementSibling !== controlli) elemento.after(controlli);
    }
    mostraDettaglioEconomia(corrente.dettaglio ?? null);
    indietro.hidden = precedenti.length === 0;
}

function vaiA(destinazione) {
    if (destinazione.vista === corrente.vista && destinazione.pannello === corrente.pannello && destinazione.dettaglio === corrente.dettaglio) return;
    precedenti.push(corrente);
    mostraDestinazione(destinazione);
}

viste.forEach(pulsante => pulsante.addEventListener('click', () => {
    vaiA({ ...corrente, vista: pulsante.dataset.vista });
    if (corrente.vista === 'cruscotto') document.getElementById('titolo-cruscotto').focus();
}));

sezioni.forEach(pulsante => pulsante.addEventListener('click', () => {
    vaiA({ vista: corrente.vista, pannello: pulsante.dataset.pannello });
}));

indietro.addEventListener('click', () => {
    if (!precedenti.length) return;
    const dettaglioChiuso = corrente.dettaglio;
    mostraDestinazione(precedenti.pop());
    if (corrente.vista === 'cruscotto' && corrente.pannello === 'economia') {
        const destinazione = corrente.dettaglio === 'vendite' ? 'apri-tabella-ricavi'
            : corrente.dettaglio ? 'titolo-dettaglio-economia' : `${dettaglioChiuso}-periodo`;
        const elemento = document.getElementById(destinazione);
        if (elemento) {
            elemento.focus();
            return;
        }
    }
    const selettore = corrente.vista === 'cruscotto' ? '[data-pannello]' : '[data-vista]';
    document.querySelector(selettore + '[aria-pressed="true"]').focus();
});

function tornaAllInizio() {
    precedenti.length = 0;
    mostraDestinazione(inizio);
    periodo.value = 'mese';
    periodo.dispatchEvent(new Event('change'));
}

document.getElementById('btn-inizio').addEventListener('click', () => {
    tornaAllInizio();
    document.dispatchEvent(new Event('irenus:torna-inizio'));
    window.scrollTo(0, 0);
});
document.addEventListener('irenus:azzera-sessione', tornaAllInizio);

const periodo = document.getElementById('periodo-tipo');
periodo.addEventListener('change', () => {
    azzeraPeriodiEconomia();
    azzeraPeriodoVendite();
    aggiornaEconomia();
    aggiornaMagazzino();
});

function apriDettaglio(dettaglio) {
    vaiA({ vista: 'cruscotto', pannello: 'economia', dettaglio });
    const titolo = document.getElementById('titolo-dettaglio-economia');
    titolo.focus({ preventScroll: true });
    titolo.scrollIntoView({ block: 'start' });
}

document.addEventListener('irenus:dettaglio-economia', evento => apriDettaglio(evento.detail));
document.getElementById('apri-ricavi').addEventListener('click', () => {
    periodo.value = 'mese';
    periodo.dispatchEvent(new Event('change'));
    vaiA({ vista: 'cruscotto', pannello: 'economia', dettaglio: 'vendite' });
    const titolo = document.getElementById('titolo-riepilogo-ricavi');
    titolo?.focus();
});

aggiornaEconomia();
aggiornaMagazzino();
