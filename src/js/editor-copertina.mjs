// Il dato JPEG base64 ha un tetto di 180 KiB, lasciando spazio agli altri campi del documento.
const massimoCover = 180 * 1024;
const massimoFile = 20 * 1024 * 1024;
const bozze = new Map();

async function tipoRaster(file) {
    const bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    const testo = String.fromCharCode(...bytes);
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
    if (testo.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
    if (testo.startsWith('RIFF') && testo.slice(8, 12) === 'WEBP') return 'image/webp';
    if (testo.slice(4, 8) === 'ftyp') {
        const marche = [testo.slice(8, 12), ...(testo.slice(16).match(/.{4}/gs) ?? [])];
        if (marche.some(marca => ['avif', 'avis'].includes(marca))) return 'image/avif';
        if (marche.some(marca => ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(marca))) return 'image/heic';
    }
    return null;
}

async function preparaFoto(file) {
    if (file.size > massimoFile) throw new Error('Scegli una foto di massimo 20 MB.');
    const tipo = await tipoRaster(file);
    if (!tipo) throw new Error('Formato non riconosciuto. Scegli una foto JPEG, PNG, WebP, AVIF o HEIC.');
    const url = URL.createObjectURL(new Blob([file], { type: tipo }));
    try {
        const immagine = new Image();
        immagine.src = url;
        try {
            await immagine.decode();
        } catch {
            throw new Error('Impossibile leggere la foto. Prova a scegliere un file JPEG.');
        }
        const lato = Math.max(immagine.naturalWidth, immagine.naturalHeight);
        if (lato === 0) throw new Error('La foto non ha dimensioni valide.');
        const tela = document.createElement('canvas');
        const contesto = tela.getContext('2d');
        for (const limite of [960, 720, 480]) {
            const scala = Math.min(1, limite / lato);
            tela.width = Math.max(1, Math.round(immagine.naturalWidth * scala));
            tela.height = Math.max(1, Math.round(immagine.naturalHeight * scala));
            contesto.fillStyle = '#fff';
            contesto.fillRect(0, 0, tela.width, tela.height);
            contesto.drawImage(immagine, 0, 0, tela.width, tela.height);
            for (const qualita of [0.84, 0.68, 0.5]) {
                const jpeg = tela.toDataURL('image/jpeg', qualita);
                if (jpeg.startsWith('data:image/jpeg;base64,') && jpeg.length <= massimoCover) return jpeg;
            }
        }
        throw new Error('Non è stato possibile ridurre la foto entro il limite consentito.');
    } finally {
        URL.revokeObjectURL(url);
    }
}

export function cancellaBozzeCopertina() {
    for (const editor of bozze.values()) editor.azzera();
    bozze.clear();
}

export function haBozzaCopertina(id) {
    return bozze.has(id);
}

export function editorCopertina(id, salva, completato, opzioni = {}) {
    if (bozze.has(id)) return bozze.get(id).collega(opzioni);

    const pannello = document.createElement('section');
    pannello.className = 'editor-copertina';
    pannello.innerHTML = `
        <h3></h3>
        <label>Scegli una foto <input type="file" accept="image/*"></label>
        <label class="editor-copertina-camera">Scatta una foto
            <input type="file" accept="image/*" capture="environment">
        </label>
        <div class="editor-copertina-confronto" hidden>
            <figure data-attuale hidden><figcaption>Copertina attuale</figcaption></figure>
            <figure>
                <figcaption data-nuova hidden>Nuova copertina</figcaption>
                <img alt="Anteprima della nuova copertina">
            </figure>
        </div>
        <p role="status"></p>
        <div class="editor-copertina-azioni">
            <button type="button" data-annulla hidden>Annulla</button>
            <button type="button" data-salva hidden>Salva copertina</button>
        </div>
    `;
    const ingressi = pannello.querySelectorAll('input');
    const anteprima = pannello.querySelector('img');
    const confronto = pannello.querySelector('.editor-copertina-confronto');
    const attuale = pannello.querySelector('[data-attuale]');
    const collegamento = { collega, azzera };
    let vista = {};
    const stato = pannello.querySelector('[role="status"]');
    const annulla = pannello.querySelector('[data-annulla]');
    const conferma = pannello.querySelector('[data-salva]');
    let bozza = null;
    let selezione = 0;
    let decodifica = false;
    let salvataggio = false;

    function collega(nuovaVista) {
        if (attuale.contains(vista.copertina ?? null)) vista.copertina.remove();
        vista = nuovaVista;
        const titolo = vista.copertina ? 'Sostituisci copertina' : 'Aggiungi copertina';
        pannello.setAttribute('aria-label', titolo);
        pannello.querySelector('h3').textContent = titolo;
        pannello.querySelector('[data-nuova]').hidden = !vista.copertina;
        aggiorna();
        return pannello;
    }

    function aggiorna() {
        confronto.hidden = !bozza;
        attuale.hidden = !vista.copertina;
        if (vista.copertina) {
            if (bozza) attuale.append(vista.copertina);
            else if (attuale.contains(vista.copertina)) vista.ripristina();
        }
        annulla.hidden = !vista.esci && !bozza && !decodifica;
        conferma.hidden = !bozza;
        conferma.disabled = decodifica || salvataggio;
        annulla.disabled = salvataggio;
        ingressi.forEach(ingresso => { ingresso.disabled = salvataggio; });
    }

    for (const ingresso of ingressi) {
        ingresso.addEventListener('change', async () => {
            const foto = ingresso.files[0];
            ingresso.value = '';
            if (!foto || salvataggio) return;
            bozze.set(id, collegamento);
            const corrente = ++selezione;
            decodifica = true;
            stato.textContent = 'Preparazione dell’anteprima…';
            aggiorna();
            try {
                const jpeg = await preparaFoto(foto);
                if (corrente !== selezione) return;
                bozza = jpeg;
                anteprima.src = bozza;
                stato.textContent = 'Anteprima pronta. Conferma per salvare la copertina.';
            } catch (errore) {
                if (corrente !== selezione) return;
                stato.textContent = errore.message + (bozza ? ' L’anteprima precedente è ancora disponibile.' : '');
            } finally {
                if (corrente === selezione) {
                    decodifica = false;
                    if (!bozza) bozze.delete(id);
                    aggiorna();
                }
            }
        });
    }

    function azzera() {
        selezione++;
        decodifica = false;
        bozza = null;
        anteprima.removeAttribute('src');
    }

    annulla.addEventListener('click', () => {
        azzera();
        bozze.delete(id);
        stato.textContent = 'Foto annullata.';
        aggiorna();
        if (vista.esci) vista.esci(pannello);
        else ingressi[0].focus();
    });

    conferma.addEventListener('click', async () => {
        if (!bozza || decodifica || salvataggio) return;
        salvataggio = true;
        stato.textContent = 'Salvataggio in corso…';
        aggiorna();
        try {
            if (!await salva(bozza)) {
                stato.textContent = 'La copia o la sua copertina è cambiata. Ricarica la pagina, riapri la scheda e controlla la copertina già presente.';
                salvataggio = false;
                aggiorna();
                return;
            }
        } catch {
            stato.textContent = 'Salvataggio non riuscito. L’anteprima è ancora disponibile: puoi riprovare.';
            salvataggio = false;
            aggiorna();
            return;
        }
        if (bozze.get(id) !== collegamento) return;
        bozze.delete(id);
        completato(pannello);
    });

    return collega(opzioni);
}
