import { chiaveGoogleBooks } from './isbn-config.mjs';

function cifraEAN(base) {
    const totale = [...base].reduce((somma, cifra, i) => somma + Number(cifra) * (i % 2 ? 3 : 1), 0);
    return String((10 - totale % 10) % 10);
}

export function isbnCanonico(valore) {
    const codice = String(valore ?? '').trim().toUpperCase()
        .replace(/^ISBN(?:-1[03])?\s*:?\s*/, '').replace(/[\s-]/g, '');
    if (/^97[89]\d{10}$/.test(codice)) {
        return cifraEAN(codice.slice(0, -1)) === codice.at(-1) ? codice : '';
    }
    if (!/^\d{9}[\dX]$/.test(codice)) return '';
    const somma = [...codice].reduce((totale, cifra, i) => totale + (cifra === 'X' ? 10 : Number(cifra)) * (10 - i), 0);
    const base = '978' + codice.slice(0, -1);
    return somma % 11 === 0 ? base + cifraEAN(base) : '';
}

export function cercaIsbnNelCatalogo(isbn, copie) {
    const corrispondenze = copie.filter(copia => isbnCanonico(copia.isbn) === isbn);
    if (!corrispondenze.length) return null;
    const dati = {};
    let discordanti = false;
    for (const campo of ['titolo', 'autore', 'editore', 'anno', 'cover']) {
        const valori = new Set(corrispondenze.map(copia => String(copia[campo] ?? '').trim()).filter(Boolean));
        if (valori.size === 1) dati[campo] = valori.values().next().value;
        else if (valori.size > 1 && campo !== 'cover') discordanti = true;
    }
    return { dati, fonte: 'catalogo', discordanti };
}

async function scaricaJson(url, signal, referrerPolicy = 'no-referrer') {
    const richiesta = new AbortController();
    const interrompi = () => richiesta.abort();
    signal.addEventListener('abort', interrompi, { once: true });
    const limite = setTimeout(interrompi, 5000);
    try {
        if (signal.aborted) throw new DOMException('Ricerca annullata', 'AbortError');
        const risposta = await fetch(url, { signal: richiesta.signal, referrerPolicy });
        if (!risposta.ok) throw new Error('Fonte bibliografica non disponibile');
        return await risposta.json();
    } finally {
        clearTimeout(limite);
        signal.removeEventListener('abort', interrompi);
    }
}

export async function cercaIsbnOnline(isbn, signal) {
    let googleDisponibile = false;
    let openLibraryDisponibile = false;
    try {
        const url = new URL('https://www.googleapis.com/books/v1/volumes');
        url.searchParams.set('q', 'isbn:' + isbn);
        url.searchParams.set('printType', 'books');
        if (chiaveGoogleBooks) url.searchParams.set('key', chiaveGoogleBooks);
        const { items } = await scaricaJson(url, signal, 'strict-origin-when-cross-origin');
        googleDisponibile = true;
        const volume = items?.map(item => item.volumeInfo).find(info =>
            info?.industryIdentifiers?.some(({ identifier }) => isbnCanonico(identifier) === isbn));
        if (volume?.title) {
            return { fonte: 'Google Books', dati: {
                titolo: volume.title, autore: volume.authors?.join(', '), editore: volume.publisher,
                anno: volume.publishedDate?.match(/^\d{4}/)?.[0],
                cover: (volume.imageLinks?.thumbnail || volume.imageLinks?.smallThumbnail)?.replace(/^http:/, 'https:')
            } };
        }
    } catch (errore) {
        if (signal.aborted) throw errore;
    }

    try {
        const chiave = 'ISBN:' + isbn;
        const dati = await scaricaJson('https://openlibrary.org/api/books?bibkeys=' + chiave + '&format=json&jscmd=data', signal);
        openLibraryDisponibile = true;
        const libro = dati[chiave];
        if (libro?.title) {
            return { fonte: 'Open Library', dati: {
                titolo: libro.title, autore: libro.authors?.map(autore => autore.name).join(', '),
                editore: libro.publishers?.map(editore => editore.name).join(', '),
                anno: libro.publish_date?.match(/\b\d{4}\b/)?.[0],
                cover: libro.cover?.medium || libro.cover?.small
            } };
        }
    } catch (errore) {
        if (signal.aborted) throw errore;
    }
    if (!googleDisponibile && !openLibraryDisponibile) {
        throw new Error('Google Books e Open Library non sono disponibili.');
    }
    if (!googleDisponibile) throw new Error('Google Books non è disponibile. Nessuna corrispondenza in Open Library.');
    if (!openLibraryDisponibile) throw new Error('Nessuna corrispondenza in Google Books. Open Library non è disponibile.');
    return null;
}
