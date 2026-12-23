export function sorgenteCopertina(valore) {
    if (typeof valore !== "string") return null;
    const sorgente = valore.trim();
    if (!sorgente || /[\x00-\x1f\x7f\\]/.test(sorgente)) return null;

    // Le copertine possono essere riferimenti Web oppure immagini raster incorporate.
    if (/^data:/i.test(sorgente)) {
        const dati = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon);base64,([a-z0-9+/]+={0,2})$/i.exec(sorgente);
        return dati && dati[1].replace(/=+$/, "").length % 4 !== 1 &&
            (!dati[1].includes("=") || dati[1].length % 4 === 0) ? sorgente : null;
    }

    const assoluta = /^https?:\/\//i.test(sorgente);
    const relativa = !/^[a-z][a-z0-9+.-]*:/i.test(sorgente) &&
        /[/.]/.test(sorgente.split(/[?#]/, 1)[0]) && !/^[?#]/.test(sorgente);
    if (!assoluta && !relativa) return null;

    try {
        const url = new URL(sorgente, document.baseURI);
        return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
            ? url.href : null;
    } catch {
        return null;
    }
}

export function aggiungiCopertina(contenitore, sorgente, { miniatura = false, suErrore, suCaricamento } = {}) {
    if (!sorgente) return;

    const immagine = document.createElement("img");
    immagine.alt = "";
    immagine.referrerPolicy = "no-referrer";
    if (miniatura) {
        immagine.loading = "lazy";
        immagine.decoding = "async";
        immagine.width = 48;
        immagine.height = 64;
        immagine.addEventListener("load", () => immagine.classList.add("caricata"), { once: true });
    }
    immagine.addEventListener("error", () => {
        if (miniatura) immagine.remove();
        else {
            contenitore.remove();
            suErrore?.();
        }
    }, { once: true });
    if (suCaricamento) immagine.addEventListener("load", suCaricamento, { once: true });
    immagine.src = sorgente;
    contenitore.append(immagine);
}
