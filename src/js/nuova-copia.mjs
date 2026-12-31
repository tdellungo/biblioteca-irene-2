import { importo, dataCatalogo, oggiRoma } from './dati-commerciali.mjs';
import { cercaIsbnNelCatalogo, cercaIsbnOnline, isbnCanonico } from './isbn.mjs';
import { collegaScannerIsbn } from './scanner-isbn.mjs';
import { sorgenteCopertina } from './copertina.mjs';
import { collegaSuggerimentiCopia } from './suggerimenti-copia.mjs';

export function datiNuovaCopia(form, istante = new Date()) {
    const valore = nome => form.elements.namedItem(nome).value.trim();
    const titolo = valore('titolo');
    if (!titolo) throw new Error('Inserisci il titolo.');
    const dataAcquisto = valore('dataAcquisto');
    if (!dataAcquisto || dataCatalogo(dataAcquisto) !== dataAcquisto) {
        throw new Error('Inserisci una data di acquisto valida.');
    }
    const prezzoTesto = valore('prezzoAcquisto');
    const prezzo = importo(prezzoTesto);
    if (prezzoTesto && (prezzo === null || prezzo < 0)) throw new Error('Inserisci un prezzo valido, anche zero.');
    const stato = valore('stato');
    if (!['vendita', 'collezione'].includes(stato)) throw new Error('Scegli lo stato della nuova copia.');
    return {
        titolo, autore: valore('autore'), isbn: valore('isbn'),
        stato, dataAcquisto,
        ...(valore('editore') ? { editore: valore('editore') } : {}),
        ...(valore('anno') ? { anno: valore('anno') } : {}),
        ...(prezzoTesto ? { prezzoAcquisto: prezzo } : {}),
        creato: istante.toISOString()
    };
}

function campoSuggerimenti(nome, etichetta, attributi = '') {
    return `
        <div class="campo-suggerimenti">
            <label for="nuova-${nome}">${etichetta}</label>
            <input id="nuova-${nome}" name="${nome}" autocomplete="off" role="combobox"
                aria-autocomplete="list" aria-expanded="false" aria-controls="suggerimenti-${nome}" ${attributi}>
            <ul id="suggerimenti-${nome}" class="suggerimenti-copia" role="listbox" aria-label="Suggerimenti per ${etichetta}" hidden></ul>
        </div>`;
}

export function apriNuovaCopia(salva, { copie = () => [], signal } = {}) {
    if (signal?.aborted || document.querySelector('#nuova-copia')) return;
    const overlay = document.createElement('div');
    overlay.className = 'scheda-overlay';
    overlay.id = 'nuova-copia';
    overlay.innerHTML = `
        <form class="scheda" aria-label="Nuova copia">
            <h2>Nuova copia fisica</h2>
            <div class="isbn-nuova-copia">
                <label>ISBN <input name="isbn" autocomplete="off"></label>
                <div class="azioni-isbn">
                    <button type="button" data-avvia-isbn>Scansiona ISBN</button>
                    <button type="button" data-apri-foto-isbn>Leggi ISBN da una foto</button>
                    <button type="button" data-cerca-isbn>Cerca ISBN</button>
                    <input type="file" accept="image/*" aria-label="Foto del codice ISBN" data-foto-isbn hidden>
                </div>
                <div data-anteprima-isbn hidden>
                    <div data-inquadratura-isbn aria-label="Inquadratura del codice a barre"></div>
                    <button type="button">Ferma scansione</button>
                </div>
                <p data-stato-isbn role="status"></p>
            </div>
            <div class="form-grid">
                ${campoSuggerimenti('titolo', 'Titolo', 'required')}
                ${campoSuggerimenti('autore', 'Autore')}
                ${campoSuggerimenti('editore', 'Editore')}
                ${campoSuggerimenti('anno', 'Anno di edizione', 'inputmode="numeric"')}
                <label>Prezzo acquisto (€) <input name="prezzoAcquisto" type="number" min="0" step="0.01"></label>
                <label>Data acquisto <input name="dataAcquisto" type="date" value="${oggiRoma()}" required></label>
                <label><span id="etichetta-stato-nuova-copia">Stato</span>
                    <select name="stato" aria-labelledby="etichetta-stato-nuova-copia">
                        <option value="vendita">In vendita</option>
                        <option value="collezione">In collezione</option>
                    </select>
                </label>
            </div>
            <p>Potrai completare gli altri dati con Modifica copia.</p>
            <p role="alert" class="errore-inserimento"></p>
            <div class="scheda-actions">
                <button type="button" class="annulla">Annulla</button>
                <button type="submit" class="salva-nuova-copia">Salva nuova copia</button>
            </div>
        </form>`;
    const form = overlay.querySelector('form');
    collegaSuggerimentiCopia(form, copie);
    const campoIsbn = form.elements.namedItem('isbn');
    const stato = form.querySelector('[data-stato-isbn]');
    const cerca = form.querySelector('[data-cerca-isbn]');
    const auto = new Map();
    let richiesta;
    let isbnCompilato = '';
    let copertina;
    const ferma = collegaScannerIsbn(form, isbn => {
        campoIsbn.value = isbn;
        recupera();
    });
    function annullaRicerca() {
        richiesta?.abort();
        richiesta = null;
        cerca.disabled = false;
    }

    function svuotaDatiAutomatici(isbn) {
        if (isbnCompilato === isbn) return;
        for (const [campo, valore] of auto) {
            if (campo.value === valore) campo.value = '';
        }
        auto.clear();
        isbnCompilato = '';
        copertina = null;
    }

    async function recupera() {
        annullaRicerca();
        ferma();
        const isbn = isbnCanonico(campoIsbn.value);
        svuotaDatiAutomatici(isbn);
        if (!isbn) {
            stato.textContent = 'Inserisci un ISBN valido per la ricerca.';
            return;
        }
        campoIsbn.value = isbn;
        const corrente = new AbortController();
        richiesta = corrente;
        cerca.disabled = true;
        stato.textContent = 'Ricerca dei dati bibliografici…';
        try {
            const risultato = cercaIsbnNelCatalogo(isbn, copie()) ?? await cercaIsbnOnline(isbn, corrente.signal);
            if (richiesta !== corrente || !overlay.isConnected) return;
            if (!risultato) {
                stato.textContent = 'ISBN acquisito. Nessun dato trovato. Puoi completare la scheda a mano.';
                return;
            }
            isbnCompilato = isbn;
            for (const nome of ['titolo', 'autore', 'editore', 'anno']) {
                const campo = form.elements.namedItem(nome);
                const valore = String(risultato.dati[nome] ?? '').trim();
                if (campo.value.trim() || !valore) continue;
                campo.value = valore;
                auto.set(campo, valore);
            }
            copertina = sorgenteCopertina(risultato.dati.cover);
            stato.textContent = risultato.discordanti
                ? 'ISBN presente nel catalogo con dati diversi tra le copie. Controlla l’edizione e completa i campi.'
                : 'Dati proposti ' + (risultato.fonte === 'catalogo' ? 'dal catalogo' : 'da ' + risultato.fonte) + '. Controllali prima di salvare.';
        } catch (errore) {
            if (richiesta === corrente) stato.textContent = 'ISBN acquisito. ' + errore.message + ' Puoi compilare la scheda a mano.';
        } finally {
            if (richiesta === corrente) annullaRicerca();
        }
    }

    function chiudi() {
        ferma();
        annullaRicerca();
        signal?.removeEventListener('abort', chiudi);
        window.removeEventListener('pagehide', chiudi);
        overlay.remove();
    }
    campoIsbn.addEventListener('input', () => {
        annullaRicerca();
        svuotaDatiAutomatici(isbnCanonico(campoIsbn.value));
        stato.textContent = '';
    });
    campoIsbn.addEventListener('keydown', evento => {
        if (evento.key !== 'Enter') return;
        evento.preventDefault();
        recupera();
    });
    cerca.addEventListener('click', recupera);
    form.querySelector('[data-apri-foto-isbn]').addEventListener('click', () => form.querySelector('[data-foto-isbn]').click());
    overlay.querySelector('.annulla').addEventListener('click', chiudi);
    signal?.addEventListener('abort', chiudi, { once: true });
    window.addEventListener('pagehide', chiudi, { once: true });
    form.addEventListener('submit', async evento => {
        evento.preventDefault();
        if (!form.reportValidity()) return;
        const pulsante = form.querySelector('[type="submit"]');
        if (pulsante.disabled) return;
        pulsante.disabled = true;
        try {
            ferma();
            annullaRicerca();
            const dati = datiNuovaCopia(form);
            if (copertina && isbnCompilato === isbnCanonico(dati.isbn)) dati.cover = copertina;
            await salva(dati);
            chiudi();
        } catch (errore) {
            overlay.querySelector('.errore-inserimento').textContent =
                errore.message || 'Salvataggio non riuscito.';
        } finally {
            pulsante.disabled = false;
        }
    });
    document.body.appendChild(overlay);
}
