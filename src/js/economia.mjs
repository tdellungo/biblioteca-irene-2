import { graficoTemporale } from './grafico-temporale.mjs';
import { movimenti, riepilogo, differenza, serie } from './motore-economico.mjs';
import { fasce, fasceVendita, preparaMagazzino, selezionaCopieMagazzino, tipiMagazzino } from './motore-magazzino.mjs';
import { etichettaPeriodo, navigazionePeriodo, periodoCruscotto, ripristinaFocusPeriodo } from './periodo-grafico.mjs';
const $ = id => document.getElementById(id);
const nomi={ricavi:'Ricavi',acquisti:'Acquisti',margine:'Margine lordo realizzato',roi:'ROI',cassa:'Saldo di cassa'};
const numero = n => new Intl.NumberFormat('it-IT',{maximumFractionDigits:2}).format(n);
const formato=(n,k)=>n===null?'Non calcolabile':`${numero(n)} ${k==='roi'?'%':'€'}`;
let copie=null;
let filtro=null;
let metricaConfronto="ricavi";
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
    area.innerHTML = `<h3>Filtro dal cruscotto</h3>
        <p>Si combina con ricerca e stato del catalogo. Tornando al Cruscotto, l’analisi rimane conservata.</p>
        <label>Analisi <select data-campo="tipo"></select></label>
        <label>Fascia <select data-campo="fascia"></select></label>
        <p data-contesto-magazzino></p>
        <button type="button">Cancella filtro ${filtro.opportunita ? 'Opportunità' : 'Magazzino'}</button><p role="status"></p>`;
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
    area.querySelector('button').addEventListener('click', () => { filtro = null; aggiornaFiltro(); });
    aggiornaFasce();
}

export function filtraMagazzino(tipo, fascia, periodo, oggi, { opportunita = false } = {}) {
    filtro = { magazzino: true, tipo, fascia, periodo, oggi, opportunita };
    aggiornaFiltro();
    document.querySelector('[data-vista="catalogo"]').click();
    $('filtro-economico').querySelector('[data-campo="fascia"]').focus();
    $('filtro-economico').scrollIntoView({ block: 'start' });
}

const tipoMovimento=k=>k==='acquisti'?'acquisto':k==='cassa'?'entrambi':'cessione';
export function aggiornaEconomia() {
    if(copie===null) return;
    const indicatori=$('indicatori-economia'),grafici=$('grafici-economia');
    indicatori.replaceChildren();grafici.replaceChildren();
    const p = periodoCruscotto();
    const annuale=$('periodo-tipo').value==='anno';
    const opzioni={parziali:annuale,mensile:annuale};
    const {eventi,qualita}=movimenti(copie),a=riepilogo(eventi,p.attuale,opzioni),b=riepilogo(eventi,p.precedente,opzioni);
    $('stato-periodo').textContent=`${etichettaPeriodo(p.attuale)} · Periodo ${p.attuale.inizio} / ${p.attuale.fine}; confronto ${p.precedente.inizio} / ${p.precedente.fine}${p.inCorso?(annuale?' · Anno in corso — dati parziali (confronto alla stessa data dell’anno precedente)':' (periodo in corso)'):''}.`;
    $('copertura-economia').textContent=`${a.numero} movimenti nel periodo, ${a.convenzionali} con data convenzionale da creato. Copertura catalogo: ${qualita.dateMancanti} movimenti senza data utilizzabile, ${qualita.convenzionali} date convenzionali, ${qualita.importiMancanti} importi mancanti/non validi. ${qualita.dateMancanti?'Totali con copertura storica incompleta: movimenti non databili esclusi.':'La copertura descrive solo i documenti presenti; non certifica lo storico reale.'} Gli importi ignoti non diventano zero.`;
    for(const k of Object.keys(nomi)) {
        const card=document.createElement('article');card.className='cruscotto-card';
        const titolo=document.createElement('h4');titolo.textContent=nomi[k];
        if (k === 'ricavi') {
            card.id = 'ricavi-periodo';
            card.tabIndex = -1;
        }
        const valore=document.createElement('strong');valore.textContent=formato(a[k],k)+(annuale&&a[k]!==null&&a.mancanti[k]?' · Totale parziale noto':'');
        const delta=differenza(annuale&&a.mancanti[k]?null:a[k],annuale&&b.mancanti[k]?null:b[k]);
        const confronto=document.createElement('p');
        confronto.textContent=`Confronto: ${formato(b[k],k)}${annuale&&b.mancanti[k]?' (dati incompleti)':''}. Differenza: ${delta.assoluta===null?'non calcolabile':numero(delta.assoluta)+(k==='roi'?' punti percentuali':' €')}; variazione: ${delta.percentuale===null?'non calcolabile (base zero o dato incompleto)':numero(delta.percentuale)+'%'}.`;
        card.append(titolo,valore,confronto);
        if(annuale&&a.mancanti[k]) {const nota=document.createElement('p');nota.textContent=`${a.mancanti[k]} movimenti con ${k==='margine'||k==='roi'?'prezzo di cessione o costo di acquisto':'importo'} mancante/non valido. ${a[k]===null?'Nessun contributo sufficiente per determinare l’indicatore.':'Calcolo limitato ai contributi noti; confronto numerico sospeso.'}`;card.append(nota);}
        if(!annuale&&k!=='roi'&&a[k]===null) {const nota=document.createElement('p');nota.textContent=`Totale parziale noto: ${formato(a.noti[k],k)}. Dati mancanti: il totale completo non è determinabile.`;card.append(nota);}
        if(k==='roi'&&a.roi===null){const nota=document.createElement('p');nota.textContent='ROI non definito con costo totale nullo, nessuna vendita o dati incompleti.';card.append(nota);}
        indicatori.append(card);
    }
    const azioni = { formato, seleziona: (dal, al, k) => seleziona(dal, al, tipoMovimento(k)) };
    function serieGrafico(chiave, periodo, nome = nomi[chiave]) {
        const cumulativa = chiave === 'cassa' || chiave === 'roi';
        return { nome, chiave, righe: serie(eventi, periodo, opzioni).map(riga => {
            const dati = cumulativa ? riepilogo(eventi, { inizio: periodo.inizio, fine: riga.fine }, opzioni) : riga;
            return { ...riga, valore: dati[chiave], parziale: annuale && dati.mancanti[chiave] > 0,
                filtroDa: cumulativa ? periodo.inizio : riga.inizio };
        }) };
    }

    function grafico(id, titolo, metrica, gruppi) {
        const scarto = scarti.get(id) ?? 0;
        const periodi = periodoCruscotto(undefined, scarto);
        const card = graficoTemporale(titolo, gruppi(periodi), metrica, azioni);
        card.id = id;
        navigazionePeriodo(card, card.querySelector('.andamento-temporale'), periodi.attuale, scarto, (passo, tastiera) => {
            scarti.set(id, scarto + passo);
            const aggiornato = id === 'grafico-confronto' ? graficoConfronto() : grafico(id, titolo, metrica, gruppi);
            card.replaceWith(aggiornato);
            if (tastiera) ripristinaFocusPeriodo(aggiornato, passo);
        });
        return card;
    }

    function graficoConfronto() {
        const k = metricaConfronto;
        const confronto = grafico('grafico-confronto', 'Confronto temporale', k, ({ attuale, precedente }) => [
            serieGrafico(k, attuale, 'Periodo attuale'),
            serieGrafico(k, precedente, 'Periodo di confronto')
        ]);
        const etichetta = document.createElement('label');
        etichetta.textContent = 'Indicatore da confrontare ';
        const selettore = document.createElement('select');
        selettore.id = 'metrica-confronto';
        for (const [chiave, nome] of Object.entries(nomi)) selettore.add(new Option(nome, chiave));
        selettore.value = k;
        selettore.addEventListener('change', () => {
            metricaConfronto = selettore.value;
            confronto.replaceWith(graficoConfronto());
            $('metrica-confronto').focus({ preventScroll: true });
        });
        etichetta.append(selettore);
        confronto.insertBefore(etichetta, confronto.querySelector('.legenda-temporale'));
        return confronto;
    }

    grafici.append(
        grafico('grafico-acquisti', 'Acquisti e ricavi nel tempo', 'ricavi', ({ attuale }) =>
            [serieGrafico('acquisti', attuale), serieGrafico('ricavi', attuale)]),
        grafico('grafico-margine', 'Ricavi e margine lordo', 'ricavi', ({ attuale }) =>
            [serieGrafico('ricavi', attuale), serieGrafico('margine', attuale)]),
        grafico('grafico-cassa', 'Saldo di cassa cumulativo', 'cassa', ({ attuale }) => [serieGrafico('cassa', attuale)]),
        grafico('grafico-roi', 'ROI cumulativo realizzato', 'roi', ({ attuale }) => [serieGrafico('roi', attuale)]),
        graficoConfronto()
    );

}
function azzeraFiltro() {
    filtro = null;
    $('filtro-economico').replaceChildren();
    aggiornaFiltro();
}
document.addEventListener('irenus:torna-inizio', azzeraFiltro);
document.addEventListener('irenus:azzera-sessione', () => {
    metricaConfronto = 'ricavi';
    azzeraFiltro();
});
document.addEventListener('irenus:catalogo', e => {
    copie = e.detail;
    aggiornaEconomia();
    if (filtro?.magazzino) applicaFiltro();
});
if(window.irenusCopie){copie=window.irenusCopie;aggiornaEconomia();}
