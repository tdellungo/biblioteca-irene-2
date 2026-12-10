// Navigazione e selezione del periodo; nessun accesso diretto a Firestore.
import { aggiornaEconomia } from "./economia.mjs";
import { aggiornaMagazzino } from './magazzino.mjs';
import './opportunita.mjs';
import { oggiRoma } from './dati-commerciali.mjs';

const viste = document.querySelectorAll('[data-vista]');
const sezioni = document.querySelectorAll('[data-pannello]');
const indietro = document.getElementById('btn-indietro');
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
}

document.getElementById('btn-inizio').addEventListener('click', () => {
    tornaAllInizio();
    document.dispatchEvent(new Event('irenus:torna-inizio'));
    window.scrollTo(0, 0);
});
document.addEventListener('irenus:azzera-sessione', tornaAllInizio);

const oggi = oggiRoma();
document.getElementById('periodo-mese').value = oggi.slice(0, 7);
document.getElementById('periodo-anno').value = oggi.slice(0, 4);
document.getElementById('periodo-dal').value = oggi;
document.getElementById('periodo-al').value = oggi;
// Settimana ISO: usa solo la data civile di Roma, evitando slittamenti di fuso.
const giovedi = new Date(`${oggi}T00:00:00Z`);
giovedi.setUTCDate(giovedi.getUTCDate() + 4 - (giovedi.getUTCDay() || 7));
const annoISO = giovedi.getUTCFullYear();
const settimana = Math.ceil(((giovedi - new Date(Date.UTC(annoISO, 0, 1))) / 86400000 + 1) / 7);
document.getElementById('periodo-settimana').value = `${annoISO}-W${String(settimana).padStart(2, '0')}`;

const form = document.getElementById('controlli-periodo');
function aggiornaControlli() {
    const tipo = document.getElementById('periodo-tipo').value;
    document.querySelectorAll('[data-periodo]').forEach(etichetta => {
        etichetta.hidden = etichetta.dataset.periodo !== tipo;
        etichetta.querySelector('input').disabled = etichetta.hidden;
    });
    const dal = document.getElementById('periodo-dal');
    const al = document.getElementById('periodo-al');
    al.setCustomValidity(tipo === 'personalizzato' && dal.value && al.value && dal.value > al.value
        ? 'La data finale deve seguire o coincidere con quella iniziale.' : '');
    document.getElementById('stato-periodo').textContent = form.checkValidity()
        ? 'Selezione memorizzata nella pagina. Filtri, confronti e calcoli non ancora attivi.'
        : 'Completa il periodo con valori validi e una data finale non precedente a quella iniziale. Nessun filtro applicato.';
}
form.addEventListener('submit', evento => evento.preventDefault());
function aggiornaAnalisi() {
    aggiornaControlli();
    aggiornaEconomia();
    aggiornaMagazzino();
}
form.addEventListener('input', aggiornaAnalisi);
form.addEventListener('change', aggiornaAnalisi);

aggiornaEconomia();
aggiornaMagazzino();
