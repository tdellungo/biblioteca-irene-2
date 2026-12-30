import { isbnCanonico } from './isbn.mjs';

const librerie = new Map();
let cameraInAvvio = false;

function caricaLibreria(nome, file) {
    if (!librerie.has(nome)) {
        const caricamento = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            const scadenza = setTimeout(fallita, 10000);
            function fallita() {
                clearTimeout(scadenza);
                script.remove();
                reject(new Error('Lettore di codici a barre non disponibile.'));
            }
            script.src = new URL('./vendor/' + file, import.meta.url).href;
            script.onload = () => {
                clearTimeout(scadenza);
                if (window[nome]) resolve(window[nome]);
                else fallita();
            };
            script.onerror = fallita;
            document.head.append(script);
        }).catch(errore => {
            librerie.delete(nome);
            throw errore;
        });
        librerie.set(nome, caricamento);
    }
    return librerie.get(nome);
}

async function lettoreFoto() {
    const { BrowserMultiFormatReader, BarcodeFormat } = await caricaLibreria('ZXingBrowser', 'zxing-browser-0.1.5.min.js');
    const lettore = new BrowserMultiFormatReader();
    lettore.possibleFormats = [BarcodeFormat.EAN_13];
    return lettore;
}

const isbnLetto = risultato => {
    const codice = risultato?.getText();
    return /^97[89]\d{10}$/.test(codice ?? '') ? isbnCanonico(codice) : '';
};

export function collegaScannerIsbn(form, accettaIsbn) {
    const area = form.querySelector('[data-anteprima-isbn]');
    const inquadratura = area.querySelector('[data-inquadratura-isbn]');
    const avvia = form.querySelector('[data-avvia-isbn]');
    const foto = form.querySelector('[data-foto-isbn]');
    const stato = form.querySelector('[data-stato-isbn]');
    let lettura;

    function ferma() {
        const corrente = lettura;
        lettura = null;
        corrente?.fermaCamera?.();
        inquadratura.replaceChildren();
        area.hidden = true;
        avvia.disabled = false;
    }

    avvia.addEventListener('click', async () => {
        if (cameraInAvvio) {
            stato.textContent = 'Attendi la conclusione della richiesta della fotocamera e riprova.';
            return;
        }
        ferma();
        const corrente = {};
        lettura = corrente;
        avvia.disabled = true;
        area.hidden = false;
        stato.textContent = 'Avvio della fotocamera…';
        let quagga;
        try {
            quagga = await caricaLibreria('Quagga', 'quagga-0.12.1.min.js');
            if (lettura !== corrente) return;
            cameraInAvvio = true;
            try {
                await new Promise((resolve, reject) => quagga.init({
                    inputStream: {
                        name: 'Live', type: 'LiveStream', target: inquadratura,
                        constraints: {
                            facingMode: { ideal: 'environment' },
                            width: { ideal: 1920 }, height: { ideal: 1080 }
                        },
                        area: { top: '35%', right: '12%', left: '12%', bottom: '35%' }
                    },
                    locator: { patchSize: 'small', halfSample: false },
                    numOfWorkers: Math.max(1, Math.min(2, (navigator.hardwareConcurrency || 2) - 1)),
                    frequency: 12,
                    decoder: { readers: ['ean_reader'], multiple: false },
                    locate: true
                }, errore => errore ? reject(errore) : resolve()));
            } finally {
                cameraInAvvio = false;
            }
            if (lettura !== corrente) {
                quagga.stop();
                return;
            }
            let candidato, istante;
            const rileva = risultato => {
                const codice = risultato?.codeResult?.code ?? '';
                if (!/^97[89]\d{10}$/.test(codice)) return;
                const isbn = isbnCanonico(codice);
                if (!isbn || lettura !== corrente) return;
                const ora = Date.now();
                if (candidato === isbn && ora - istante < 3000) {
                    ferma();
                    accettaIsbn(isbn);
                    return;
                }
                candidato = isbn;
                istante = ora;
                stato.textContent = 'Codice rilevato. Mantieni fermo il libro per confermare.';
            };
            corrente.fermaCamera = () => {
                quagga.offDetected(rileva);
                quagga.stop();
            };
            quagga.onDetected(rileva);
            quagga.start();
            stato.textContent = 'Inquadra il codice a barre ISBN sul retro del libro.';
        } catch {
            quagga?.CameraAccess.release();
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
            const lettore = await lettoreFoto();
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
