import { isbnCanonico } from './isbn.mjs';

let libreria;
function caricaLettore() {
    if (!libreria) {
        libreria = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            const scadenza = setTimeout(() => fallita(), 10000);
            function fallita() {
                clearTimeout(scadenza);
                script.remove();
                reject(new Error('Lettore di codici a barre non disponibile.'));
            }
            script.src = new URL('./vendor/zxing-browser-0.1.5.min.js', import.meta.url).href;
            script.onload = () => {
                clearTimeout(scadenza);
                if (window.ZXingBrowser) resolve(window.ZXingBrowser);
                else fallita();
            };
            script.onerror = fallita;
            document.head.append(script);
        }).catch(errore => {
            libreria = null;
            throw errore;
        });
    }
    return libreria.then(({ BrowserMultiFormatReader, BarcodeFormat }) => {
        const lettore = new BrowserMultiFormatReader();
        lettore.possibleFormats = [BarcodeFormat.EAN_13];
        return lettore;
    });
}

const isbnLetto = risultato => {
    const codice = risultato?.getText();
    return /^97[89]\d{10}$/.test(codice ?? '') ? isbnCanonico(codice) : '';
};

export function collegaScannerIsbn(form, accettaIsbn) {
    const area = form.querySelector('[data-anteprima-isbn]');
    const video = area.querySelector('video');
    const avvia = form.querySelector('[data-avvia-isbn]');
    const foto = form.querySelector('[data-foto-isbn]');
    const stato = form.querySelector('[data-stato-isbn]');
    let lettura;

    function ferma() {
        const corrente = lettura;
        lettura = null;
        corrente?.controlli?.stop();
        corrente?.stream?.getTracks().forEach(traccia => traccia.stop());
        video.srcObject = null;
        area.hidden = true;
        avvia.disabled = false;
    }

    avvia.addEventListener('click', async () => {
        ferma();
        const corrente = {};
        lettura = corrente;
        avvia.disabled = true;
        area.hidden = false;
        stato.textContent = 'Avvio della fotocamera…';
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: false, video: { facingMode: { ideal: 'environment' } }
            });
            if (lettura !== corrente) {
                stream.getTracks().forEach(traccia => traccia.stop());
                return;
            }
            corrente.stream = stream;
            const lettore = await caricaLettore();
            if (lettura !== corrente) return;
            stato.textContent = 'Inquadra il codice a barre ISBN sul retro del libro.';
            const controlli = await lettore.decodeFromStream(stream, video, risultato => {
                const isbn = isbnLetto(risultato);
                if (!isbn || lettura !== corrente) return;
                ferma();
                accettaIsbn(isbn);
            });
            if (lettura === corrente) corrente.controlli = controlli;
            else controlli.stop();
        } catch {
            if (lettura !== corrente) return;
            ferma();
            stato.textContent = 'Impossibile avviare la scansione. Controlla il permesso della fotocamera, usa una foto o digita l’ISBN.';
        }
    });

    area.querySelector('button').addEventListener('click', () => {
        ferma();
        stato.textContent = 'Scansione interrotta.';
    });

    foto.addEventListener('change', async () => {
        const file = foto.files[0];
        foto.value = '';
        if (!file) return;
        ferma();
        const corrente = {};
        lettura = corrente;
        const url = URL.createObjectURL(file);
        stato.textContent = 'Lettura del codice dalla foto…';
        try {
            const lettore = await caricaLettore();
            if (lettura !== corrente) return;
            const isbn = isbnLetto(await lettore.decodeFromImageUrl(url));
            if (lettura !== corrente) return;
            if (isbn) {
                ferma();
                accettaIsbn(isbn);
                return;
            }
            stato.textContent = 'Nella foto non è stato trovato un ISBN valido.';
        } catch {
            if (lettura === corrente) stato.textContent = 'Codice illeggibile. Prova con una foto nitida del codice a barre.';
        } finally {
            URL.revokeObjectURL(url);
            if (lettura === corrente) ferma();
        }
    });

    return ferma;
}
