// Navigazione e selezione del periodo; nessun accesso diretto a Firestore.
import { aggiornaEconomia, azzeraPeriodiEconomia } from "./economia.mjs";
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
    controlli.hidden = corrente.pannello === 'opportunita';
    if (!controlli.hidden) {
        const primaDelPeriodo = corrente.pannello === 'magazzino' ? 'indicatori-magazzino' : 'titolo-economia';
        const elemento = document.getElementById(primaDelPeriodo);
        if (elemento.nextElementSibling !== controlli) elemento.after(controlli);
    }
    indietro.hidden = precedenti.length === 0;
}

function vaiA(destinazione) {
    if (destinazione.vista === corrente.vista && destinazione.pannello === corrente.pannello) return;
    precedenti.push(corrente);
    mostraDestinazione(destinazione);
}

viste.forEach(pulsante => pulsante.addEventListener('click', () => {
    vaiA({ ...corrente, vista: pulsante.dataset.vista });
    if (corrente.vista === 'cruscotto') document.getElementById('titolo-cruscotto').focus();
}));

sezioni.forEach(pulsante => pulsante.addEventListener('click', () => {
    vaiA({ ...corrente, pannello: pulsante.dataset.pannello });
}));

indietro.addEventListener('click', () => {
    if (!precedenti.length) return;
    mostraDestinazione(precedenti.pop());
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

document.getElementById('apri-ricavi').addEventListener('click', () => {
    periodo.value = 'mese';
    periodo.dispatchEvent(new Event('change'));
    vaiA({ vista: 'cruscotto', pannello: 'economia' });
    const ricavi = document.getElementById('ricavi-periodo') ?? document.getElementById('titolo-economia');
    ricavi.focus();
    ricavi.scrollIntoView({ block: 'center' });
});

aggiornaEconomia();
aggiornaMagazzino();
