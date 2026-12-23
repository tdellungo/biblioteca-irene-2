import { oggiRoma } from './dati-commerciali.mjs';
import { periodi, sposta } from './motore-economico.mjs';

export function periodoCruscotto(oggi = oggiRoma(), scarto = 0, tipo = document.getElementById('periodo-tipo').value) {
    let valore;
    if (tipo === 'settimana') {
        const giovedi = new Date(sposta(oggi, scarto * 7) + 'T00:00:00Z');
        giovedi.setUTCDate(giovedi.getUTCDate() + 4 - (giovedi.getUTCDay() || 7));
        const anno = giovedi.getUTCFullYear();
        const settimana = Math.ceil(((giovedi - Date.UTC(anno, 0, 1)) / 86400000 + 1) / 7);
        valore = `${anno}-W${settimana}`;
    } else {
        const [anno, mese] = oggi.split('-').map(Number);
        valore = tipo === 'anno' ? String(anno + scarto)
            : new Date(Date.UTC(anno, mese - 1 + scarto, 1)).toISOString().slice(0, 7);
    }

    return periodi({ tipo, valore, includiFinoAOggi: true }, oggi);
}

export function etichettaPeriodo({ inizio }, tipo = document.getElementById('periodo-tipo').value) {
    const formato = { timeZone: 'UTC' };
    if (tipo !== 'settimana') {
        formato.year = 'numeric';
        if (tipo === 'mese') formato.month = 'long';
        return new Intl.DateTimeFormat('it-IT', formato).format(new Date(inizio));
    }
    const data = new Intl.DateTimeFormat('it-IT', { ...formato, dateStyle: 'medium' });
    return data.formatRange(new Date(inizio), new Date(sposta(inizio, 6)));
}

export function navigazionePeriodo(card, superficie, periodo, scarto, cambia, { tipo, precedenteVersoSinistra = false } = {}) {
    const nav = document.createElement('div');
    nav.className = 'periodo-grafico';
    const nome = document.createElement('span');
    nome.setAttribute('aria-live', 'polite');
    nome.textContent = etichettaPeriodo(periodo, tipo);
    const pulsante = (passo, testo, simbolo) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.passo = passo;
        button.textContent = simbolo;
        button.setAttribute('aria-label', testo);
        button.disabled = passo > 0 && scarto === 0;
        button.addEventListener('click', () => cambia(passo, true));
        return button;
    };
    nav.append(pulsante(-1, 'Periodo precedente', '‹'), nome, pulsante(1, 'Periodo successivo', '›'));
    card.querySelector('h4').after(nav);

    if (!superficie) return;
    scorrimentoOrizzontale(superficie, direzione => {
        const passo = precedenteVersoSinistra ? direzione : -direzione;
        if (passo < 0 || scarto < 0) cambia(passo, false);
    });
}

export function scorrimentoOrizzontale(superficie, scorri, { durante, annulla } = {}) {
    superficie.classList.add('scorrimento-periodo');
    let inizio;
    let completato = false;
    superficie.addEventListener('click', evento => {
        if (!completato) return;
        completato = false;
        evento.preventDefault();
        evento.stopImmediatePropagation();
    }, true);
    superficie.addEventListener('pointerdown', evento => {
        completato = false;
        if (evento.isPrimary && evento.pointerType !== 'mouse') {
            inizio = { id: evento.pointerId, x: evento.clientX, y: evento.clientY };
            evento.target.setPointerCapture(evento.pointerId);
        }
    });
    if (durante) {
        superficie.addEventListener('pointermove', evento => {
            if (inizio?.id !== evento.pointerId) return;
            const x = evento.clientX - inizio.x;
            const y = evento.clientY - inizio.y;
            durante(Math.abs(x) > 8 && Math.abs(x) > Math.abs(y) * 1.4 ? x : 0);
        });
    }
    superficie.addEventListener('pointercancel', evento => {
        if (inizio?.id !== evento.pointerId) return;
        inizio = null;
        annulla?.();
    });
    superficie.addEventListener('pointerup', evento => {
        if (inizio?.id !== evento.pointerId) return;
        const x = evento.clientX - inizio.x;
        const y = evento.clientY - inizio.y;
        inizio = null;
        const orizzontale = Math.abs(x) > Math.abs(y) * 1.4;
        if (!orizzontale || Math.abs(x) < 45) {
            completato = Boolean(durante && orizzontale && Math.abs(x) > 8);
            annulla?.();
            return;
        }
        completato = true;
        scorri(Math.sign(x));
    });
}

export function ripristinaFocusPeriodo(card, passo) {
    const selettore = `[data-passo="${passo}"]:enabled`;
    (card.querySelector(selettore) ?? card.querySelector('[data-passo]:enabled'))?.focus({ preventScroll: true });
}
