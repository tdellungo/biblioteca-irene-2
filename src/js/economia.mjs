import { movimenti, riepilogo, differenza, serie } from './motore-economico.mjs';
import { fasce, fasceVendita, preparaMagazzino, selezionaCopieMagazzino, tipiMagazzino } from './motore-magazzino.mjs';
import { etichettaPeriodo, navigazionePeriodo, periodoCruscotto, ripristinaFocusPeriodo, scorrimentoOrizzontale } from './periodo-grafico.mjs';
const $ = id => document.getElementById(id);
const nomi={ricavi:'Ricavi',acquisti:'Acquisti',margine:'Margine lordo realizzato',roi:'ROI',cassa:'Saldo di cassa'};
const numero = n => new Intl.NumberFormat('it-IT',{maximumFractionDigits:2}).format(n);
const formato=(n,k)=>n===null?'Non calcolabile':`${numero(n)} ${k==='roi'?'%':'€'}`;
let copie=null;
let filtro=null;
let dettaglio = null;
const scarti = new Map();
export function azzeraPeriodiEconomia() { scarti.clear(); }
function seleziona(inizio,fine,tipo) {
    filtro={inizio,fine,tipo};
    aggiornaFiltro();
    document.querySelector('[data-vista="catalogo"]').click();
    $('filtro-economico').scrollIntoView({block:'start'});
}
function aggiornaFiltro() {
    const area=$('filtro-economico');area.hidden=!filtro;
    if (filtro?.magazzino) {
        mostraControlliMagazzino(area);
    } else if(filtro) {
        area.innerHTML=`<h3>Filtro dal cruscotto</h3>
            <p>Copie con movimenti nel periodo, incluse date convenzionali. Si combina con ricerca e stato del catalogo. Tornando al Cruscotto l’analisi rimane conservata.</p>
            <label>Dal <input type="date" data-campo="inizio"></label>
            <label>Al <input type="date" data-campo="fine"></label>
            <label>Movimento <select data-campo="tipo"><option value="acquisto">Acquisti</option><option value="cessione">Cessioni</option><option value="entrambi">Acquisti e cessioni</option></select></label>
            <button type="button">Cancella filtro economico</button><p role="status"></p>`;
        area.querySelectorAll('[data-campo]').forEach(input=>{
            input.value=filtro[input.dataset.campo];
            input.addEventListener('change',()=>{
                const candidato={...filtro,[input.dataset.campo]:input.value};
                if(!candidato.inizio||!candidato.fine||candidato.inizio>candidato.fine) {
                    area.querySelector('[role="status"]').textContent='Intervallo non valido: rimane applicato il filtro precedente.';return;
                }
                filtro=candidato;area.querySelector('[role="status"]').textContent='Filtro aggiornato.';
                document.dispatchEvent(new CustomEvent('irenus:filtro-economico',{detail:filtro}));
            });
        });
        area.querySelector('button').addEventListener('click',()=>{filtro=null;aggiornaFiltro();});
    }
    applicaFiltro();
}

function applicaFiltro() {
    let detail = filtro;
    if (filtro?.magazzino) {
        const ids = selezionaCopieMagazzino(preparaMagazzino(copie ?? [], filtro.oggi), filtro);
        detail = { posizioni: new Map(ids.map((id, indice) => [id, indice])), ordina: filtro.tipo === 'capitale' };
    }
    document.dispatchEvent(new CustomEvent('irenus:filtro-economico', { detail }));
}

function mostraControlliMagazzino(area) {
    area.innerHTML = `<button type="button" data-indietro-magazzino>← Indietro</button>
        <h3>Filtro dal cruscotto</h3>
        <p>Si combina con ricerca e stato del catalogo. Tornando al Cruscotto, l’analisi rimane conservata.</p>
        <label>Analisi <select data-campo="tipo"></select></label>
        <label>Fascia <select data-campo="fascia"></select></label>
        <p data-contesto-magazzino></p>
        <button type="button" data-cancella-magazzino>Cancella filtro ${filtro.opportunita ? 'Opportunità' : 'Magazzino'}</button><p role="status"></p>`;
    const tipo = area.querySelector('[data-campo="tipo"]');
    const fascia = area.querySelector('[data-campo="fascia"]');
    for (const [id, nome] of Object.entries(tipiMagazzino)) {
        if (id !== 'vendita' || filtro.periodo) tipo.add(new Option(nome, id));
    }
    tipo.value = filtro.tipo;
    tipo.closest('label').hidden = Boolean(filtro.opportunita);
    function aggiornaFasce() {
        const voci = filtro.tipo === 'vendita' ? fasceVendita : fasce;
        fascia.replaceChildren(...voci.map(voce => new Option(voce.nome, voce.id)));
        if (filtro.tipo === 'vendita') fascia.add(new Option('Data di cessione non determinabile', 'senza-cessione'));
        fascia.value = filtro.fascia;
        area.querySelector('[data-contesto-magazzino]').textContent = filtro.tipo === 'capitale'
            ? 'Ordine per costo di acquisto decrescente. Costi ignoti in fondo.'
            : filtro.tipo === 'vendita' && filtro.fascia !== 'senza-cessione'
                ? `Cessioni dal ${filtro.periodo.inizio} al ${filtro.periodo.fine}.` : '';
    }
    for (const controllo of [tipo, fascia]) {
        controllo.addEventListener('change', () => {
            const voci = tipo.value === 'vendita' ? fasceVendita : fasce;
            const scelta = fascia.value;
            filtro.tipo = tipo.value;
            filtro.fascia = voci.some(voce => voce.id === scelta) ||
                (tipo.value === 'vendita' && scelta === 'senza-cessione') ? scelta : voci[0].id;
            aggiornaFasce();
            area.querySelector('[role="status"]').textContent = 'Filtro aggiornato.';
            applicaFiltro();
        });
    }
    area.querySelector('[data-indietro-magazzino]').addEventListener('click', () => $('btn-indietro').click());
    area.querySelector('[data-cancella-magazzino]').addEventListener('click', () => { filtro = null; aggiornaFiltro(); });
    aggiornaFasce();
}

export function filtraMagazzino(tipo, fascia, periodo, oggi, { opportunita = false } = {}) {
    filtro = { magazzino: true, tipo, fascia, periodo, oggi, opportunita };
    aggiornaFiltro();
    document.querySelector('[data-vista="catalogo"]').click();
    $('filtro-economico').querySelector('[data-campo="fascia"]').focus();
    $('filtro-economico').scrollIntoView({ block: 'start' });
}

const tipoMovimento = k => k === 'acquisti' ? 'acquisto' : k === 'cassa' ? 'entrambi' : 'cessione';
const dataItaliana = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeZone: 'UTC' });

function nodo(tag, testo) {
    const elemento = document.createElement(tag);
    if (testo !== undefined) elemento.textContent = testo;
    return elemento;
}

function pulsante(testo) {
    const elemento = nodo('button', testo);
    elemento.type = 'button';
    return elemento;
}

function valorePeriodo(dati, metrica) {
    const valore = formato(dati[metrica], metrica);
    return dati[metrica] !== null && dati.mancanti[metrica] ? valore + ' · parziale' : valore;
}

export function mostraDettaglioEconomia(metrica) {
    dettaglio = metrica;
    const riepilogoRicavi = metrica === 'vendite';
    $('riepilogo-economia').hidden = Boolean(metrica);
    $('riepilogo-ricavi').hidden = !riepilogoRicavi;
    $('dettaglio-economia').hidden = !metrica || riepilogoRicavi;
    if (metrica && !riepilogoRicavi) $('titolo-dettaglio-economia').textContent = nomi[metrica];
    else $('andamento-economia').replaceChildren();
    if (metrica) aggiornaEconomia();
}

export function aggiornaEconomia() {
    if (copie === null) return;
    const { eventi, qualita } = movimenti(copie);
    const annuale = $('periodo-tipo').value === 'anno';
    const opzioni = { parziali: annuale, mensile: annuale };
    const indicatori = $('indicatori-economia');
    indicatori.replaceChildren(...Object.keys(nomi).map(riquadro));
    if (dettaglio === 'vendite') $('riepilogo-ricavi').replaceChildren(riquadroVendite());
    else if (dettaglio) mostraAndamento(dettaglio);

    function riquadroVendite() {
        const scarto = scarti.get('ricavi') ?? 0;
        const { attuale } = periodoCruscotto(undefined, scarto, 'mese');
        const totali = riepilogo(eventi, attuale);
        const card = nodo('article');
        card.className = 'cruscotto-card riquadro-vendite';
        const titolo = nodo('h4', 'Ricavi');
        titolo.id = 'titolo-riepilogo-ricavi';
        titolo.tabIndex = -1;
        const apri = pulsante();
        apri.id = 'apri-tabella-ricavi';
        apri.className = 'apri-dettaglio-economia';
        const quantita = totali.numeroVendite;
        apri.append(nodo('strong', `Hai venduto ${numero(quantita)} ${quantita === 1 ? 'copia' : 'copie'}`));
        const dati = nodo('span');
        dati.className = 'totali-vendite';
        for (const metrica of ['ricavi', 'roi']) {
            const dato = nodo('span', nomi[metrica]);
            dato.append(nodo('b', valorePeriodo(totali, metrica)));
            dati.append(dato);
        }
        apri.append(dati, nodo('small', 'Apri andamento e confronti'));
        apri.addEventListener('click', () => document.dispatchEvent(new CustomEvent('irenus:dettaglio-economia', { detail: 'ricavi' })));
        card.append(titolo, apri);
        navigazionePeriodo(card, card, attuale, scarto, (passo, tastiera) => {
            scarti.set('ricavi', scarto + passo);
            const aggiornato = riquadroVendite();
            card.replaceWith(aggiornato);
            if (tastiera) ripristinaFocusPeriodo(aggiornato, passo);
        }, { tipo: 'mese', precedenteVersoSinistra: true });
        return card;
    }

    function riquadro(metrica) {
        const scarto = scarti.get(metrica) ?? 0;
        const { attuale } = periodoCruscotto(undefined, scarto);
        const card = nodo('article');
        card.className = 'cruscotto-card indicatore-economia';
        card.dataset.indicatore = metrica;

        const apri = pulsante();
        apri.id = metrica + '-periodo';
        apri.className = 'apri-dettaglio-economia';
        const totali = riepilogo(eventi, attuale, opzioni);
        apri.append(nodo('span', nomi[metrica]), nodo('strong', valorePeriodo(totali, metrica)));
        if (metrica === 'ricavi' || metrica === 'acquisti') {
            const vendite = metrica === 'ricavi';
            const quantita = vendite ? totali.numeroVendite : totali.numeroAcquisti;
            const nome = vendite ? (quantita === 1 ? 'copia venduta' : 'copie vendute')
                : (quantita === 1 ? 'copia acquistata' : 'copie acquistate');
            apri.append(nodo('small', `${numero(quantita)} ${nome}`));
        }
        apri.addEventListener('click', () => document.dispatchEvent(new CustomEvent('irenus:dettaglio-economia', { detail: metrica })));
        const periodo = nodo('div');
        periodo.className = 'periodo-grafico';
        const nome = nodo('span', etichettaPeriodo(attuale));
        nome.id = metrica + '-data-periodo';
        nome.setAttribute('aria-live', 'polite');
        apri.setAttribute('aria-describedby', nome.id);

        const naviga = (passo, simbolo, etichetta) => {
            const button = pulsante(simbolo);
            button.dataset.passo = passo;
            button.setAttribute('aria-label', `${etichetta} per ${nomi[metrica]}`);
            button.disabled = passo === 1 && scarto === 0;
            button.addEventListener('click', () => cambia(passo, true));
            return button;
        };
        periodo.append(naviga(-1, '‹', 'Periodo precedente'), nome, naviga(1, '›', 'Periodo successivo'));
        card.append(apri, periodo);
        scorrimentoOrizzontale(card, passo => {
            if (passo < 0 || scarto < 0) cambia(passo, false);
        });
        return card;

        function cambia(passo, mantieniFocus) {
            scarti.set(metrica, scarto + passo);
            const aggiornato = riquadro(metrica);
            card.replaceWith(aggiornato);
            if (mantieniFocus) {
                (aggiornato.querySelector(`[data-passo="${passo}"]:enabled`) ?? aggiornato.querySelector('[data-passo]:enabled'))
                    ?.focus({ preventScroll: true });
            }
        }
    }

    function mostraAndamento(metrica) {
        const { attuale, precedente } = periodoCruscotto(undefined, scarti.get(metrica) ?? 0);
        const area = $('andamento-economia');
        const a = riepilogo(eventi, attuale, opzioni);
        const b = riepilogo(eventi, precedente, opzioni);
        const delta = differenza(a.mancanti[metrica] ? null : a[metrica], b.mancanti[metrica] ? null : b[metrica]);
        const unita = metrica === 'roi' ? ' punti percentuali' : ' €';
        area.replaceChildren(
            nodo('p', `${etichettaPeriodo(attuale)} · ${valorePeriodo(a, metrica)}. Periodo precedente: ${etichettaPeriodo(precedente)} · ${valorePeriodo(b, metrica)}.`),
            nodo('p', `Differenza: ${delta.assoluta === null ? 'non calcolabile' : numero(delta.assoluta) + unita}. Variazione: ${delta.percentuale === null ? 'non calcolabile' : numero(delta.percentuale) + '%'}.`)
        );
        if (a.mancanti[metrica] || b.mancanti[metrica] || qualita.dateMancanti || a.convenzionali || b.convenzionali) {
            area.append(nodo('p', `Movimenti con importi mancanti per l’indicatore: ${a.mancanti[metrica]} nel periodo e ${b.mancanti[metrica]} nel precedente. Date convenzionali: ${a.convenzionali} nel periodo e ${b.convenzionali} nel precedente. Movimenti senza data nel catalogo: ${qualita.dateMancanti}.`));
        }
        if (metrica === 'roi') area.append(nodo('p', 'Il ROI è il rapporto tra margine e costo delle copie cedute. Serve un costo complessivo positivo.'));
        if (metrica === 'cassa') area.append(nodo('p', 'Il saldo di cassa è la differenza tra ricavi e acquisti registrati nel periodo.'));

        const tabella = nodo('table');
        tabella.append(nodo('caption', 'Valori cumulati dall’inizio di ciascun periodo'));
        const testa = tabella.createTHead().insertRow();
        for (const nome of ['Fino al', 'Totale', 'Confronto fino al', 'Totale precedente']) {
            const colonna = nodo('th', nome);
            colonna.scope = 'col';
            testa.append(colonna);
        }
        const attuali = serie(eventi, attuale, opzioni);
        const precedenti = serie(eventi, precedente, opzioni);
        const corpo = tabella.createTBody();
        for (let i = 0; i < Math.max(attuali.length, precedenti.length); i++) {
            const riga = corpo.insertRow();
            aggiungiValore(riga, attuale, attuali[i]);
            aggiungiValore(riga, precedente, precedenti[i]);
        }
        const contenitore = nodo('div');
        contenitore.className = 'tabella-economia';
        contenitore.append(tabella);
        area.append(contenitore);

        function aggiungiValore(riga, periodo, fineFascia) {
            const data = riga.insertCell();
            const valore = riga.insertCell();
            if (!fineFascia) {
                data.textContent = '—';
                valore.textContent = '—';
                return;
            }
            const { fine } = fineFascia;
            const dataFormattata = dataItaliana.format(new Date(fine));
            data.textContent = dataFormattata;
            const cumulato = riepilogo(eventi, { inizio: periodo.inizio, fine }, opzioni);
            const collegamento = pulsante(valorePeriodo(cumulato, metrica));
            collegamento.setAttribute('aria-label', `${collegamento.textContent}. Apri il catalogo fino al ${dataFormattata}`);
            collegamento.addEventListener('click', () => seleziona(periodo.inizio, fine, tipoMovimento(metrica)));
            valore.append(collegamento);
        }
    }
}

export function azzeraFiltro() {
    filtro = null;
    $('filtro-economico').replaceChildren();
    aggiornaFiltro();
}
document.addEventListener('irenus:torna-inizio', azzeraFiltro);
document.addEventListener('irenus:azzera-sessione', azzeraFiltro);
document.addEventListener('irenus:catalogo', e => {
    copie = e.detail;
    aggiornaEconomia();
    if (filtro?.magazzino) applicaFiltro();
});
if(window.irenusCopie){copie=window.irenusCopie;aggiornaEconomia();}
