const ns = 'http://www.w3.org/2000/svg';
const colori = ['#176298', '#a04713'];
const larghezza = 480;
const altezza = 194;
const margine = { sinistra: 61, destra: 18, alto: 16, basso: 34 };

function nodo(tag, attributi = {}, contenuto) {
    const elemento = document.createElementNS(ns, tag);
    for (const [nome, valore] of Object.entries(attributi)) elemento.setAttribute(nome, valore);
    if (contenuto !== undefined) elemento.textContent = contenuto;
    return elemento;
}

export function graficoTemporale(titolo, serie, metrica, { formato, seleziona }) {
    const card = document.createElement('article');
    card.className = 'cruscotto-card grafico-economico';
    const nome = document.createElement('h4');
    nome.textContent = titolo;
    card.append(nome);
    const valori = serie.flatMap(({ righe }) => righe.map(r => r.valore)).filter(Number.isFinite);
    if (!valori.length) {
        const messaggio = document.createElement('p');
        messaggio.textContent = 'Nessun valore calcolabile nel periodo.';
        card.append(messaggio);
    }
    const min = Math.min(0, ...valori);
    const max = Math.max(0, ...valori);
    const estensione = max - min || 1;
    const numeroPunti = Math.max(...serie.map(({ righe }) => righe.length));
    const base = altezza - margine.basso;
    const ampiezza = larghezza - margine.sinistra - margine.destra;
    const x = i => margine.sinistra + (numeroPunti === 1 ? ampiezza / 2 : ampiezza * i / (numeroPunti - 1));
    const y = valore => base - (valore - min) / estensione * (base - margine.alto);
    const grafico = nodo('svg', { viewBox: `0 0 ${larghezza} ${altezza}`, role: 'img', 'aria-label': titolo });
    grafico.classList.add('andamento-temporale');
    for (const valore of new Set([min, (min + max) / 2, max, 0])) {
        const quota = y(valore);
        grafico.append(nodo('line', { x1: margine.sinistra, x2: larghezza - margine.destra, y1: quota, y2: quota,
            stroke: valore === 0 ? '#515e6b' : '#dfe4ea' }));
        grafico.append(nodo('text', { x: margine.sinistra - 6, y: quota + 4, 'text-anchor': 'end' }, formato(valore, metrica)));
    }
    const righeAsse = serie[0].righe;
    const ultimi = Math.max(0, righeAsse.length - 1);
    const passo = Math.max(1, Math.ceil(ultimi / 3));
    const etichetteAsse = new Set([0, ...righeAsse.keys()].filter(i => i % passo === 0 || i === ultimi));
    for (const i of etichetteAsse) {
        const dato = righeAsse[i];
        if (!dato) continue;
        const [anno, mese, giorno] = dato.inizio.split('-');
        const etichetta = dato.inizio === dato.fine ? `${giorno}/${mese}` : (dato.fine.startsWith(`${anno}-${mese}`) ? `${mese}/${anno.slice(2)}` : anno);
        grafico.append(nodo('text', { x: x(i), y: base + 20, 'text-anchor': 'middle' }, etichetta));
    }
    const legenda = document.createElement('div');
    legenda.className = 'legenda-temporale';
    serie.forEach(({ nome, righe }, indice) => {
        const colore = colori[indice];
        const voce = document.createElement('span');
        voce.style.setProperty('--serie', colore);
        voce.textContent = nome;
        legenda.append(voce);
        let percorso = '';
        let interrotto = true;
        righe.forEach((riga, i) => {
            if (!Number.isFinite(riga.valore)) { interrotto = true; return; }
            percorso += `${interrotto ? 'M' : 'L'}${x(i)} ${y(riga.valore)} `;
            interrotto = false;
        });
        grafico.append(nodo('path', { d: percorso, stroke: colore, fill: 'none', 'stroke-width': 2.5 }));
        righe.forEach((riga, i) => {
            if (Number.isFinite(riga.valore)) grafico.append(nodo('circle', {
                cx: x(i), cy: y(riga.valore), r: 2.5, fill: riga.parziale ? '#fff' : colore, stroke: colore
            }));
        });
    });
    const cursore = nodo('line', { y1: margine.alto, y2: base, stroke: '#515e6b', 'stroke-dasharray': '3 3' });
    grafico.append(cursore);
    const controllo = document.createElement('input');
    controllo.type = 'range';
    controllo.min = 0;
    controllo.max = Math.max(0, numeroPunti - 1);
    controllo.value = controllo.max;
    controllo.setAttribute('aria-label', `Seleziona un punto: ${titolo}`);
    const dettagli = document.createElement('div');
    dettagli.className = 'dettagli-temporali';
    function mostra(indice) {
        cursore.setAttribute('x1', x(indice));
        cursore.setAttribute('x2', x(indice));
        dettagli.replaceChildren();
        for (const { nome, righe, chiave } of serie) {
            const riga = righe[indice];
            if (!riga) continue;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'barra-riga';
            const periodo = riga.inizio === riga.fine ? riga.inizio : `${riga.inizio} / ${riga.fine}`;
            button.textContent = `${nome} · ${periodo} · ${formato(riga.valore, chiave)}${riga.parziale ? ' · parziale' : ''}`;
            button.addEventListener('click', () => seleziona(riga.filtroDa || riga.inizio, riga.fine, chiave));
            dettagli.append(button);
        }
    }
    controllo.addEventListener('input', () => mostra(Number(controllo.value)));
    grafico.addEventListener('click', evento => {
        const riquadro = grafico.getBoundingClientRect();
        const posizione = ((evento.clientX - riquadro.left) * larghezza / riquadro.width - margine.sinistra) / ampiezza;
        controllo.value = Math.max(0, Math.min(numeroPunti - 1, Math.round(posizione * (numeroPunti - 1))));
        mostra(Number(controllo.value));
    });
    mostra(Number(controllo.value));
    card.append(legenda, grafico, controllo, dettagli);
    return card;
}
