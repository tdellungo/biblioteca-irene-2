import * as configurazione from "./accesso-config.mjs";
import { editorCopertina, haBozzaCopertina, cancellaBozzeCopertina } from "./editor-copertina.mjs";
import { aggiungiCopertina, sorgenteCopertina } from "./copertina.mjs";
import { corrisponde } from "./motore-economico.mjs";
import { apriNuovaCopia } from "./nuova-copia.mjs";
import { importo, oggiRoma, dataCatalogo, dataAcquistoEffettiva, dataCessioneEffettiva, descriviData, indicizzaVenditeComparabili, stimaCommerciale, suggerisciPrezzo } from "./dati-commerciali.mjs";
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import * as firestore from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { statoCopia, copiaFuoriCatalogo, patchStato } from "./stato-copia.mjs";

const { getFirestore, collection, getDocsFromServer, doc, onSnapshot } = firestore;
const prova = new URLSearchParams(location.search).get("prova") === "1";
const solaLettura = configurazione.solaLettura === true && !prova;
const { uidAmministratore, hashUidAmministratore } = configurazione;


const escapeHTML = valore => String(valore ?? "").replace(/[&<>"']/g, carattere => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[carattere]);

const firebaseConfig = {
    apiKey: "AIzaSyDAoZMono0jmwgPI16uug6L_JjJwYNR8HY",
    authDomain: "biblioteca-famiglia.firebaseapp.com",
    projectId: "biblioteca-famiglia",
    storageBucket: "biblioteca-famiglia.firebasestorage.app",
    messagingSenderId: "943828854447",
    appId: "1:943828854447:web:50ce6c11402886ccc5565a"
};


const fbApp = prova ? null : initializeApp(firebaseConfig);
const db = prova ? null : getFirestore(fbApp);
const libriCol = prova ? null : collection(db, "libri");

async function aggiornaCopia(id, dati, originale) {
    if (solaLettura) throw new Error("Il catalogo è in sola lettura.");
    const prepara = copia => dati.stato === undefined ? dati : { ...dati, ...patchStato(copia, dati.stato) };
    if (prova) return prepara(originale);
    const riferimento = doc(db, "libri", id);
    if (dati.stato !== undefined && firestore.runTransaction) {
        const corrente = sessione;
        return firestore.runTransaction(db, async transazione => {
            const copia = await transazione.get(riferimento);
            if (!sessioneValida(corrente)) throw new Error("La sessione non è più attiva.");
            if (!copia.exists() || (copia.data().stato || 'collezione') !== (originale.stato || 'collezione')) {
                throw new Error("Lo stato della copia è cambiato. Riapri la scheda prima di salvare.");
            }
            const modifiche = prepara(copia.data());
            transazione.update(riferimento, modifiche);
            return modifiche;
        });
    }
    const modifiche = prepara(originale);
    await firestore.updateDoc(riferimento, modifiche);
    return modifiche;
}

let libri = [];
let filtro = "all";
let filtroEconomico = null;
let auth;
let sessione = null;
let revisioneAccesso = 0;

function sessioneValida(corrente) {
    return Boolean(corrente && corrente === sessione && auth?.currentUser === corrente.utente);
}

function pulisciSessione() {
    const precedente = sessione;
    sessione = null;
    precedente?.annulla.abort();
    precedente?.sgancia?.();
    document.querySelector("#area-riservata").hidden = true;
    const badge = document.querySelector("#sync-badge");
    badge.hidden = true;
    badge.textContent = "● Connessione";
    badge.classList.remove("online", "offline");
    libri = [];
    filtro = "all";
    filtroEconomico = null;
    document.querySelector("#dettaglio-riepilogo")?.close();
    delete window.datiEdizioneDaUniformare;
    cancellaBozzeCopertina();
    document.querySelectorAll(".scheda-overlay, #pannello-coerenza").forEach(nodo => nodo.remove());
    document.querySelector(".catalogo").replaceChildren();
    document.querySelector("#search-filter").value = "";
    document.querySelector("#stato-backup").textContent = "";
    document.querySelector("#btn-esporta-catalogo").disabled = false;
    const file = document.querySelector("#file-verifica-backup");
    file.value = "";
    file.disabled = false;
    document.querySelectorAll(".filter-btn").forEach(btn => btn.classList.toggle("active", btn.dataset.filter === "all"));
    document.querySelector('[data-vista="catalogo"]').click();
    document.dispatchEvent(new Event('irenus:azzera-sessione'));
    aggiornaStatistiche();
}

async function avviaAccesso() {
    const stato = document.querySelector("#stato-accesso");
    const accedi = document.querySelector("#btn-accedi");
    const esci = document.querySelector("#btn-esci");
    const ricorda = document.querySelector("#ricorda-browser");
    document.querySelector("#link-prova").hidden = !solaLettura || prova;
    document.querySelector("#link-fine-prova").hidden = !prova;
    if (prova) {
        const utente = {};
        auth = { currentUser: utente };
        sessione = { utente, annulla: new AbortController() };
        libri = [
            { id: 'prova-1', titolo: 'Copia di esempio', stato: 'collezione' },
            { id: 'prova-2', titolo: 'Seconda copia di esempio', stato: 'vendita' }
        ];
        stato.textContent = "Catalogo di prova. Le modifiche si perdono ricaricando la pagina.";
        document.querySelector("#area-riservata").hidden = false;
        document.querySelector("#btn-esporta-catalogo").hidden = true;
        await mostraCatalogoCorrente();
        return;
    }
    const usaHash = /^[a-f0-9]{64}$/.test(hashUidAmministratore ?? "");
    if (!usaHash && !uidAmministratore?.trim()) {
        stato.textContent = "Accesso riservato: amministratore non configurato.";
        return;
    }
    try {
        const { initializeAuth, inMemoryPersistence, browserLocalPersistence, setPersistence, browserPopupRedirectResolver,
            onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } =
            await import("https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js");
        auth = initializeAuth(fbApp, { persistence: [browserLocalPersistence, inMemoryPersistence].filter(Boolean),
            popupRedirectResolver: browserPopupRedirectResolver });
        async function scegliPersistenza() {
            if (!setPersistence) return;
            accedi.disabled = true;
            ricorda.disabled = true;
            let pronta = false;
            try {
                await setPersistence(auth, ricorda.checked ? browserLocalPersistence : inMemoryPersistence);
                pronta = true;
            } catch {
                ricorda.checked = false;
                try {
                    await setPersistence(auth, inMemoryPersistence);
                    pronta = true;
                    stato.textContent = "La sessione potrà restare aperta solo in questa pagina.";
                } catch {
                    stato.textContent = "Impossibile impostare la sessione. Ricarica la pagina.";
                }
            } finally {
                ricorda.disabled = false;
                accedi.disabled = !pronta;
            }
        }
        ricorda.addEventListener("change", scegliPersistenza);
        onAuthStateChanged(auth, async utente => {
            const revisione = ++revisioneAccesso;
            pulisciSessione();
            accedi.hidden = Boolean(utente);
            esci.hidden = !utente;
            ricorda.closest("label").hidden = Boolean(utente);
            if (!utente) {
                stato.textContent = "Catalogo riservato. Accedi con il tuo account autorizzato.";
                ricorda.checked = false;
                await scegliPersistenza();
                return;
            }
            stato.textContent = "Verifica dell’accesso…";
            try {
                let autorizzato = utente.uid === uidAmministratore;
                if (usaHash) {
                    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(utente.uid));
                    autorizzato = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("") === hashUidAmministratore;
                }
                if (revisione !== revisioneAccesso || auth.currentUser !== utente) return;
                if (!autorizzato) {
                    stato.textContent = "Accesso negato: questo account non è autorizzato.";
                    return;
                }
                const { signInProvider } = await utente.getIdTokenResult();
                if (revisione !== revisioneAccesso || auth.currentUser !== utente) return;
                if (signInProvider !== "google.com") {
                    stato.textContent = "Accesso negato: è necessario accedere con Google.";
                    return;
                }
                sessione = { utente, annulla: new AbortController() };
                stato.textContent = solaLettura ? "Catalogo in sola lettura." : "Accesso amministratore attivo.";
                document.querySelector("#area-riservata").hidden = false;
                document.querySelector("#sync-badge").hidden = false;
                await caricaLibri(sessione);
            } catch {
                if (revisione === revisioneAccesso) stato.textContent = "Impossibile verificare l’accesso. Esci e riprova.";
            }
        }, () => {
            ++revisioneAccesso;
            pulisciSessione();
            accedi.hidden = true;
            esci.hidden = !auth.currentUser;
            stato.textContent = "Servizio di accesso non disponibile. Ricarica la pagina.";
        });
        accedi.addEventListener("click", async () => {
            accedi.disabled = true;
            stato.textContent = "Apertura dell’accesso Google…";
            try {
                const provider = new GoogleAuthProvider();
                provider.setCustomParameters?.({ prompt: "select_account" });
                await signInWithPopup(auth, provider);
            } catch {
                if (!auth.currentUser) stato.textContent = "Accesso Google non completato. Riprova.";
            } finally {
                accedi.disabled = false;
            }
        });
        esci.addEventListener("click", async () => {
            ++revisioneAccesso;
            pulisciSessione();
            esci.disabled = true;
            stato.textContent = "Uscita in corso…";
            try {
                await signOut(auth);
            } catch {
                stato.textContent = "Uscita non completata. Riprova o chiudi la pagina.";
            } finally {
                esci.disabled = false;
            }
        });
    } catch {
        stato.textContent = "Impossibile avviare l’accesso Google. Ricarica la pagina.";
    }
}

document.addEventListener('irenus:filtro-economico', evento => {
    if (!sessioneValida(sessione)) return;
    filtroEconomico = evento.detail;
    mostraLibri();
});

document.addEventListener('irenus:torna-inizio', () => {
    if (!sessioneValida(sessione)) return;
    document.querySelector('#search-filter').value = '';
    document.querySelector('[data-filter="all"]').click();
});

function mostraCatalogoCorrente() {
    aggiornaStatistiche();
    mostraLibri();
}

async function caricaLibri(corrente) {
    if (!sessioneValida(corrente)) return;
    const catalogo = document.querySelector(".catalogo");
    const badge = document.querySelector("#sync-badge");
    function ricevi(snapshot) {
        if (!sessioneValida(corrente)) return;
        if (snapshot.metadata?.fromCache) {
            badge.textContent = "● In attesa del server";
            badge.classList.remove("online");
            return;
        }
        if (snapshot.metadata?.hasPendingWrites) return;
        libri = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
        badge.textContent = "● Sincronizzato";
        badge.classList.remove("offline");
        badge.classList.add("online");
        mostraCatalogoCorrente();
    }
    function fallita(errore) {
        if (!sessioneValida(corrente)) return;
        console.error("Errore nel caricamento:", errore);
        if (errore.code === "permission-denied") {
            pulisciSessione();
            document.querySelector("#stato-accesso").textContent = "Accesso al catalogo revocato. Esci e accedi di nuovo.";
            return;
        }
        badge.textContent = "● Errore connessione";
        badge.classList.remove("online");
        badge.classList.add("offline");
        if (!libri.length) catalogo.textContent = "Impossibile caricare il catalogo. Controlla la connessione e riprova.";
    }
    if (onSnapshot) {
        corrente.sgancia = onSnapshot(libriCol, { includeMetadataChanges: true }, ricevi, fallita);
    } else {
        try { ricevi(await getDocsFromServer(libriCol)); } catch (errore) { fallita(errore); }
    }
}

// Il backup usa l’identità della sessione e le regole Firestore.
async function esportaCatalogoJSON(evento) {
    const corrente = sessione;
    if (prova || !sessioneValida(corrente)) return;
    const pulsante = evento.currentTarget;
    const stato = document.querySelector("#stato-backup");
    pulsante.disabled = true;
    stato.textContent = "Lettura integrale della collezione libri…";
    try {
        const { leggiBackupLibri, serializzaBackup } = await import("./backup-libri.mjs");
        const token = await corrente.utente.getIdToken();
        if (!sessioneValida(corrente)) return;
        const backup = await leggiBackupLibri({ progetto: firebaseConfig.projectId, chiaveApi: firebaseConfig.apiKey,
            token, signal: corrente.annulla.signal });
        if (!sessioneValida(corrente)) return;
        const blob = new Blob([serializzaBackup(backup)], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `irenus-backup-${backup.esportatoIl.replace(/[:.]/g, "-")}.json`;
        document.body.append(link);
        link.click();
        link.remove();
        const revoca = () => URL.revokeObjectURL(url);
        corrente.annulla.signal.addEventListener("abort", revoca, { once: true });
        setTimeout(() => {
            corrente.annulla.signal.removeEventListener("abort", revoca);
            revoca();
        }, 60000);
        stato.textContent = `Download avviato: ${backup.numeroDocumenti} documenti. Seleziona il file scaricato per verificarlo.`;
    } catch (errore) {
        if (sessioneValida(corrente)) stato.textContent = `Backup non riuscito: ${errore.message}`;
    } finally {
        if (sessioneValida(corrente)) pulsante.disabled = false;
    }
}

document.querySelector("#btn-esporta-catalogo")?.addEventListener("click", esportaCatalogoJSON);
document.querySelector("#file-verifica-backup")?.addEventListener("change", async evento => {
    const corrente = sessione;
    if (!sessioneValida(corrente)) return;
    const input = evento.currentTarget;
    const file = input.files[0];
    if (!file) return;
    const stato = document.querySelector("#stato-backup");
    input.disabled = true;
    stato.textContent = "Verifica locale del file…";
    try {
        const { verificaBackup } = await import("./backup-libri.mjs");
        const { numeroDocumenti, progetto, lettoIl } = await verificaBackup(await file.text());
        if (sessioneValida(corrente)) stato.textContent = `Backup integro: ${numeroDocumenti} documenti da ${progetto}, letti il ${lettoIl}.`;
    } catch (errore) {
        if (sessioneValida(corrente)) stato.textContent = `Verifica non riuscita: ${errore.message}`;
    } finally {
        if (sessioneValida(corrente)) {
            input.value = "";
            input.disabled = false;
        }
    }
});

// TASK 7A — Diagnostica economica di sola lettura.
// Non deduce date mancanti e non scrive su Firestore.
function diagnosticaDatiEconomici() {
    const campiData = [...new Set(libri.flatMap(libro =>
        Object.keys(libro).filter(chiave =>
            /data|date|created|timestamp|inseriment|acquist/i.test(chiave)
        )
    ))].sort();

    const presente = valore => valore !== undefined && valore !== null &&
        String(valore).trim() !== "";
    const conta = campo => libri.filter(libro => presente(libro[campo])).length;
    const date = Object.fromEntries(campiData.map(campo => [campo, conta(campo)]));
    const ceduti = libri.filter(libro => libro.stato === "ceduto");
    const validi = valore => Number.isFinite(Number(valore)) && presente(valore);
    const riepilogo = {
        copieTotali: libri.length,
        copieCedute: ceduti.length,
        costoAcquistoPresente: libri.filter(l => validi(l.prezzoAcquisto)).length,
        prezzoCessioneCedutiPresente: ceduti.filter(l => validi(l.prezzoCessione)).length,
        dataCessioneCedutiPresente: ceduti.filter(l => presente(l.dataCessione)).length,
        campiTemporaliRilevati: date
    };
    console.group("IRENUS — Task 7A: disponibilità dati economici (sola lettura)");
    console.table({
        "Copie totali": riepilogo.copieTotali,
        "Copie cedute": riepilogo.copieCedute,
        "Copie con costo": riepilogo.costoAcquistoPresente,
        "Cedute con prezzo": riepilogo.prezzoCessioneCedutiPresente,
        "Cedute con data cessione": riepilogo.dataCessioneCedutiPresente
    });
    console.table(date);
    console.info("I campi data rilevati non sono automaticamente validati come date di inserimento.");
    console.groupEnd();
    return riepilogo;
}
window.diagnosticaDatiEconomici = diagnosticaDatiEconomici;


function aggiornaStatistiche() {
    window.irenusCopie = libri;
    document.dispatchEvent(new CustomEvent('irenus:catalogo', { detail: libri }));

    const attivi = libri.filter(libro => !copiaFuoriCatalogo(libro));
    const totale = attivi.length;

    const titoli = new Set(
        attivi.map(chiaveTitolo)
    );

    const investito = libri.reduce(
        (totale, libro) =>
            totale + (costoRiepilogo(libro, "prezzoAcquisto") ?? 0),
        0
    );

    const ceduti = libri.filter(
        libro => libro.stato === "ceduto"
    );

    const ricavi = ceduti.reduce(
        (totale, libro) =>
            totale + (costoRiepilogo(libro, "prezzoCessione") ?? 0),
        0
    );


    document.querySelector("#stat-total").textContent = totale;

    document.querySelector("#stat-titoli").textContent =
        titoli.size;

    document.querySelector("#stat-invest").textContent =
        "€" + investito.toFixed(0);

    document.querySelector("#stat-sold").textContent =
        ceduti.length;

    document.querySelector("#stat-out").textContent =
        "€" + ricavi.toFixed(0);
}


const ordineTitoliRiepilogo = new Intl.Collator('it-IT', { sensitivity: 'base', numeric: true });
const euroRiepilogo = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const chiaveTitolo = libro => String(libro.titolo || '').trim().toLocaleLowerCase('it');
const giornoItaliano = data => data.split('-').reverse().join('/');
function costoRiepilogo(libro, campo) {
    const costo = importo(libro[campo]);
    return costo !== null && costo >= 0 ? costo : null;
}

function pulsanteSchedaRiepilogo(dialogo, id, testo) {
    const apri = document.createElement('button');
    apri.type = 'button';
    apri.textContent = testo;
    apri.addEventListener('click', () => { dialogo.close(); mostraScheda(id); });
    return apri;
}

function mostraRiepilogoCeduti(dialogo, vendite) {
    const contenitore = document.getElementById('ceduti-riepilogo');
    contenitore.replaceChildren();
    if (!vendite.length) {
        const vuoto = document.createElement('p');
        vuoto.textContent = 'Nessuna copia ceduta da mostrare.';
        contenitore.append(vuoto);
        return;
    }
    const dati = vendite.map(copia => ({
        id: copia.id,
        titolo: copia.titolo || 'Senza titolo',
        data: dataCatalogo(copia.dataCessione),
        prezzo: costoRiepilogo(copia, 'prezzoCessione')
    }));
    const tabella = document.createElement('table');
    tabella.setAttribute('aria-label', 'Copie cedute');
    const testa = tabella.createTHead().insertRow();
    const corpo = tabella.createTBody();
    let colonna = 'data';
    let crescente = false;
    const intestazioni = new Map();
    for (const [chiave, nome] of [['titolo', 'Titolo'], ['data', 'Data'], ['prezzo', 'Prezzo']]) {
        const cella = document.createElement('th');
        cella.scope = 'col';
        const ordina = document.createElement('button');
        ordina.type = 'button';
        ordina.textContent = nome;
        ordina.addEventListener('click', () => {
            crescente = chiave === colonna ? !crescente : chiave === 'titolo';
            colonna = chiave;
            mostraRighe();
        });
        cella.append(ordina);
        testa.append(cella);
        intestazioni.set(chiave, cella);
    }
    contenitore.append(tabella);
    mostraRighe();

    function mostraRighe() {
        for (const [chiave, cella] of intestazioni) {
            if (chiave === colonna) cella.setAttribute('aria-sort', crescente ? 'ascending' : 'descending');
            else cella.removeAttribute('aria-sort');
        }
        dati.sort((a, b) => {
            const primo = a[colonna];
            const secondo = b[colonna];
            if (primo === null && secondo !== null) return 1;
            if (secondo === null && primo !== null) return -1;
            const confronto = colonna === 'prezzo' && primo !== null && secondo !== null
                ? primo - secondo : ordineTitoliRiepilogo.compare(primo ?? '', secondo ?? '');
            return (crescente ? confronto : -confronto) || ordineTitoliRiepilogo.compare(a.titolo, b.titolo);
        });
        corpo.replaceChildren();
        for (const { id, titolo, data, prezzo } of dati) {
            const riga = corpo.insertRow();
            riga.insertCell().append(pulsanteSchedaRiepilogo(dialogo, id, titolo));
            riga.insertCell().textContent = data ? giornoItaliano(data) : '—';
            riga.insertCell().textContent = prezzo === null ? '—' : euroRiepilogo.format(prezzo);
        }
    }
}

document.querySelectorAll('[data-riepilogo]').forEach(pulsante => pulsante.addEventListener('click', () => {
    if (!sessioneValida(sessione)) return;
    const dialogo = document.getElementById('dettaglio-riepilogo');
    const righe = document.getElementById('righe-riepilogo');
    const id = pulsante.querySelector('strong').id;
    const mostraCeduti = id === 'stat-sold';
    const mostraTitoli = id === 'stat-titoli';
    const ordineTitoli = document.getElementById('ordine-titoli-riepilogo');
    document.getElementById('controlli-titoli-riepilogo').hidden = !mostraTitoli;
    ordineTitoli.onchange = null;
    righe.hidden = mostraCeduti;
    document.getElementById('ceduti-riepilogo').hidden = !mostraCeduti;
    dialogo.scrollTop = 0;
    document.getElementById('titolo-riepilogo').textContent = pulsante.querySelector('span').textContent;
    if (mostraCeduti) {
        mostraRiepilogoCeduti(dialogo, libri.filter(libro => libro.stato === 'ceduto'));
        dialogo.showModal();
        return;
    }
    const campo = { 'stat-invest': 'prezzoAcquisto', 'stat-out': 'prezzoCessione' }[id];
    const cedute = id === 'stat-out';
    const selezionate = libri.filter(libro => {
        if (cedute && libro.stato !== 'ceduto') return false;
        return campo ? costoRiepilogo(libro, campo) !== null : !copiaFuoriCatalogo(libro);
    });
    if (id === 'stat-total' || id === 'stat-invest') {
        const perTitolo = (a, b) => ordineTitoliRiepilogo.compare(a.titolo || 'Senza titolo', b.titolo || 'Senza titolo');
        selezionate.sort(id === 'stat-total' ? perTitolo
            : (a, b) => costoRiepilogo(b, campo) - costoRiepilogo(a, campo) || perTitolo(a, b));
    }
    const titoli = new Map();
    righe.replaceChildren();
    for (const libro of selezionate) {
        const titolo = libro.titolo || 'Senza titolo';
        if (mostraTitoli) {
            const chiave = chiaveTitolo(libro);
            const gruppo = titoli.get(chiave) ?? { titolo, possedute: 0, inVendita: 0, cedute: 0 };
            if (libro.stato === 'ceduto') {
                gruppo.cedute++;
            } else {
                gruppo.possedute++;
                if (libro.stato === 'vendita') gruppo.inVendita++;
            }
            titoli.set(chiave, gruppo);
            continue;
        }
        const riga = document.createElement('li');
        const testo = campo ? `${titolo} · ${euroRiepilogo.format(costoRiepilogo(libro, campo))}` : titolo;
        riga.append(pulsanteSchedaRiepilogo(dialogo, libro.id, testo));
        righe.append(riga);
    }
    if (mostraTitoli && titoli.size) {
        ordineTitoli.value = 'possedute';
        ordineTitoli.onchange = mostraTitoliOrdinati;
        mostraTitoliOrdinati();
    }
    ordineTitoli.disabled = mostraTitoli && !titoli.size;

    function mostraTitoliOrdinati() {
        const criterio = ordineTitoli.value;
        const ordinati = [...titoli.values()].sort((a, b) =>
            b[criterio] - a[criterio] || ordineTitoliRiepilogo.compare(a.titolo, b.titolo));
        righe.replaceChildren(...ordinati.map(({ titolo, possedute, inVendita, cedute }) => {
            const riga = document.createElement('li');
            const nome = document.createElement('strong');
            nome.textContent = titolo;
            const numeroCopie = possedute === 1 ? 'copia posseduta' : 'copie possedute';
            riga.append(nome, ` · ${possedute} ${numeroCopie}, di cui ${inVendita} in vendita · ${cedute} ${cedute === 1 ? 'ceduta' : 'cedute'}`);
            return riga;
        }));
    }
    if (!righe.childElementCount) {
        const riga = document.createElement('li');
        riga.textContent = 'Nessuna copia da mostrare.';
        righe.append(riga);
    }
    dialogo.showModal();
}));

function mostraLibri() {

    const catalogo = document.querySelector(".catalogo");

    const ricerca =
        document.querySelector("#search-filter").value
            .toLowerCase()
            .trim();


    const filtrati = libri.filter(libro => {

        const stato = libro.stato || "collezione";

        const passaFiltro =
            (filtro === "all" && !copiaFuoriCatalogo(libro)) ||
            (filtro === "escluse" && copiaFuoriCatalogo(libro)) ||
            (filtro === "in" && stato === "collezione") ||
            (filtro === "vendita" && stato === "vendita") ||
            (filtro === "out" && stato === "ceduto");


        const testo = [
            libro.titolo,
            libro.autore,
            libro.editore,
            libro.collana,
            libro.isbn
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();


        return passaFiltro && testo.includes(ricerca) && (filtroEconomico?.posizioni
            ? filtroEconomico.posizioni.has(libro.id)
            : corrisponde(libro, filtroEconomico));
    });


    if (filtroEconomico?.ordina) {
        const posizioni = filtroEconomico.posizioni;
        filtrati.sort((a, b) => posizioni.get(a.id) - posizioni.get(b.id));
    }

    if (!filtrati.length) {

        catalogo.innerHTML = `
            <div class="empty-state">
                <h2>Nessun libro trovato</h2>
                <p>Prova a modificare la ricerca.</p>
            </div>
        `;

        return;
    }


    const schede = document.createDocumentFragment();
    for (const libro of filtrati) {

        const stato = libro.stato || "collezione";

        let etichettaStato = "";

        if (stato === "ceduto") {
            const cessione = dataCatalogo(libro.dataCessione);
            const data = cessione ? ` · <time datetime="${cessione}">${giornoItaliano(cessione)}</time>` : "";
            etichettaStato = `<span class="tag ceduto">Ceduto${data}</span>`;
        }

        if (stato === "vendita") {
            etichettaStato =
                `<span class="tag vendita">In vendita</span>`;
        }
        if (copiaFuoriCatalogo(libro)) etichettaStato = `<span class="tag">${statoCopia(libro)}</span>`;


        const tipoCopertina = String(libro.copertinaRigida ?? '').trim();
        const scheda = document.createElement("article");
        scheda.className = "libro";
        scheda.innerHTML = `
            <div class="libro-intestazione">
                <div class="libro-miniatura" aria-hidden="true"></div>
                <div class="libro-info">

                    <h3>
                        ${escapeHTML(libro.titolo || "Senza titolo")}
                    </h3>

                    <p class="autore">
                        ${escapeHTML(libro.autore || "Autore non indicato")}
                    </p>

                    <p>
                        ${escapeHTML(libro.editore || "Editore non indicato")}
                        ${escapeHTML(libro.anno ? " · " + libro.anno : "")}
                    </p>

                    <p>
                        ISBN: ${escapeHTML(libro.isbn || "—")} ${tipoCopertina ? `· <span class="tipo-copertina">Copertina: ${escapeHTML(tipoCopertina)}</span>` : ""}
                    </p>

                    <div class="tags">
                        ${etichettaStato}
                    </div>

                </div>
            </div>


                <div class="libro-commerciale">

                    ${
                        libro.prezzoAcquisto
                            ? `<span>Acquisto €${parseFloat(libro.prezzoAcquisto).toFixed(2)}</span>`
                            : ""
                    }

                    ${
                        libro.prezzoCessione
                            ? `<span>Cessione €${parseFloat(libro.prezzoCessione).toFixed(2)}</span>`
                            : ""
                    }

                    ${!solaLettura && stato === 'vendita' ? `
                        <button type="button" class="cedi-anteprima" data-azione="cedi-anteprima">Cedi</button>
                    ` : ''}
                    <button
                        class="scheda-btn"
                        data-azione="scheda-btn">
                        👁 Scheda
                    </button>

                </div>

        `;
        scheda.querySelector('[data-azione="scheda-btn"]').addEventListener("click", () => mostraScheda(libro.id));
        scheda.querySelector('[data-azione="cedi-anteprima"]')?.addEventListener('click', () =>
            apriAzioneVendita(scheda, libro, 'ceduto', sessione, { riapriScheda: false }));
        aggiungiCopertina(scheda.querySelector(".libro-miniatura"), sorgenteCopertina(libro.cover), { miniatura: true });
        schede.append(scheda);
    }
    catalogo.replaceChildren(schede);
}

window.chiudiScheda = function() {
    const overlay = document.querySelector("#scheda-copia");

    if (overlay) {
        overlay.remove();
    }
};
// Un solo pannello della copia attivo; gli altri dialoghi restano indipendenti.
function chiudiFinestreCopia() {
    document.querySelectorAll('#scheda-copia, #modifica-copia').forEach(finestra => finestra.remove());
}
function apriAzioneVendita(scheda, libro, nuovoStato, corrente, { riapriScheda = true } = {}) {
    if (solaLettura || !sessioneValida(corrente) || !scheda.isConnected) return;
    if (libri.find(copia => copia.id === libro.id)?.stato !== 'vendita') {
        if (riapriScheda) mostraScheda(libro.id);
        else mostraLibri();
        return;
    }
    const cessione = nuovoStato === 'ceduto';
    const oggi = oggiRoma();
    const dialogo = document.createElement('dialog');
    dialogo.className = 'azione-vendita';
    dialogo.setAttribute('aria-labelledby', 'titolo-azione-vendita');
    const canalePrecedente = libro.canaleCessione || '';
    const canali = [...new Set(['eBay', 'Vinted', 'Subito.it', 'Facebook Marketplace', 'Privato',
        ...libri.map(copia => copia.canaleCessione).filter(canale => canale && canale !== 'Altro')])];
    dialogo.innerHTML = `
        <form>
            <h3 id="titolo-azione-vendita">${cessione ? 'Registra cessione' : 'Segnala come perso'}</h3>
            <p>${escapeHTML(libro.titolo || 'Senza titolo')}</p>
            ${cessione ? `
                <label>Prezzo di cessione (€)
                    <input name="prezzo" type="number" min="0" step="0.01"
                        value="${importo(libro.prezzoCessione) ?? ''}">
                </label>
                <label>Data di cessione
                    <input name="data" type="date" value="${oggi}" max="${oggi}" required>
                </label>
                <label><span id="etichetta-canale-cessione">Canale di vendita</span>
                    <select name="canale" aria-labelledby="etichetta-canale-cessione">
                        <option value="">Seleziona un canale</option>
                        ${canali.map(canale => `<option value="${escapeHTML(canale)}"${canale === canalePrecedente ? ' selected' : ''}>${escapeHTML(canale)}</option>`).join('')}
                        <option value="Altro"${canalePrecedente === 'Altro' ? ' selected' : ''}>Altro</option>
                    </select>
                </label>
                <label data-altro-canale hidden>Nome del canale
                    <input name="altroCanale" disabled>
                </label>
            ` : '<p>La copia sarà visibile nel filtro Perse e danneggiate.</p>'}
            <p class="errore-azione-vendita" role="alert" hidden></p>
            <div class="controlli-azione-vendita">
                <button type="button" class="scheda-chiudi-btn">Annulla</button>
                <button type="submit" class="scheda-modifica">${cessione ? 'Conferma cessione' : 'Conferma smarrimento'}</button>
            </div>
        </form>`;

    const form = dialogo.querySelector('form');
    if (cessione) {
        const scelta = form.elements.namedItem('canale');
        const etichetta = form.querySelector('[data-altro-canale]');
        const campo = form.elements.namedItem('altroCanale');
        function aggiornaAltroCanale() {
            etichetta.hidden = campo.disabled = scelta.value !== 'Altro';
        }
        scelta.addEventListener('change', aggiornaAltroCanale);
        aggiornaAltroCanale();
    }
    const conferma = form.querySelector('[type="submit"]');
    const annulla = form.querySelector('[type="button"]');
    const errore = form.querySelector('[role="alert"]');
    annulla.addEventListener('click', () => dialogo.close());
    dialogo.addEventListener('cancel', evento => {
        if (conferma.disabled) evento.preventDefault();
    });
    dialogo.addEventListener('close', () => dialogo.remove(), { once: true });
    form.addEventListener('submit', async evento => {
        evento.preventDefault();
        if (conferma.disabled || !sessioneValida(corrente)) return;
        const dati = { stato: nuovoStato };
        if (cessione) {
            const campi = new FormData(form);
            dati.prezzoCessione = campi.get('prezzo');
            dati.dataCessione = campi.get('data');
            dati.canaleCessione = campi.get('altroCanale')?.trim() || campi.get('canale').trim();
        }
        conferma.disabled = true;
        annulla.disabled = true;
        errore.hidden = true;
        try {
            if (libri.find(copia => copia.id === libro.id)?.stato !== 'vendita') {
                throw new Error('Lo stato della copia è cambiato.');
            }
            const modifiche = await aggiornaCopia(libro.id, dati, libro);
            if (!sessioneValida(corrente)) return;
            const indice = libri.findIndex(copia => copia.id === libro.id);
            if (indice !== -1) libri[indice] = { ...libri[indice], ...modifiche };
            const ancoraAperta = scheda.isConnected;
            dialogo.close();
            aggiornaStatistiche();
            mostraLibri();
            if (ancoraAperta && riapriScheda) mostraScheda(libro.id);
        } catch (causa) {
            if (!sessioneValida(corrente)) return;
            console.error('Errore nella modifica dello stato:', causa);
            errore.textContent = 'Impossibile salvare. Verifica che la copia sia ancora in vendita e riprova.';
            errore.hidden = false;
        } finally {
            conferma.disabled = false;
            annulla.disabled = false;
        }
    });
    scheda.append(dialogo);
    dialogo.showModal();
}

window.mostraScheda = function(id, { focusCopertina = false } = {}) {
    const corrente = sessione;
    if (!sessioneValida(corrente)) return;

    const libro = libri.find(libro => libro.id === id);

    if (!libro) {
        return;
    }
    const stato = libro.stato || "collezione";

    const altreCopie = libro.isbn
        ? libri.filter(l =>
            l.id !== libro.id &&
            l.isbn &&
            l.isbn === libro.isbn
        )
        : [];

    const prezzoAcquisto =
        importo(libro.prezzoAcquisto);

    const prezzoCessione =
        importo(libro.prezzoCessione);

    const margine =
        libro.stato === "ceduto" && prezzoCessione !== null && prezzoAcquisto !== null
            ? prezzoCessione - prezzoAcquisto
            : null;

// ===== STORICO COMMERCIALE =====


    const { storico: valoreStorico, manuale: stimaManuale, valore: valoreBase, comparabili } =
        stimaCommerciale(libro, indicizzaVenditeComparabili(libri));

    const prezzoSuggerito = suggerisciPrezzo(valoreBase);
let spiegazioneValore = "";

if (valoreStorico !== null) {

    spiegazioneValore = `
        <div class="valore-spiegazione">
            📊 Basato su ${comparabili}
            ${comparabili === 1 ? "vendita comparabile" : "vendite comparabili"}.
        </div>
    `;

} else if (stimaManuale !== null) {

    spiegazioneValore = `
        <div class="valore-spiegazione">
            ✏️ Valore inserito manualmente.
        </div>
    `;

} else {

    spiegazioneValore = `
        <div class="valore-spiegazione">
            Il valore commerciale non è determinato.
        </div>
    `;
}

        const statoLabel = statoCopia(libro);


    const scheda = document.createElement("div");

    chiudiFinestreCopia();
    scheda.id = "scheda-copia";
    scheda.className = "scheda-overlay";


    scheda.innerHTML = `

        <div class="scheda">

            <div class="scheda-navigazione">
                <button type="button" class="scheda-chiudi" onclick="chiudiScheda()" aria-label="Indietro">
                    <span aria-hidden="true">←</span><span class="scheda-chiudi-testo" aria-hidden="true"> Indietro</span>
                </button>
            </div>

            <div class="scheda-header">

                <div class="scheda-titolo">

                    <div class="scheda-stato">
                        ${statoLabel}
                    </div>

                    <h2>
                        ${escapeHTML(libro.titolo || "Senza titolo")}
                    </h2>

                    <p class="scheda-autore">
                        ${escapeHTML(libro.autore || "Autore non indicato")}
                    </p>
                    <p>Data acquisto: ${descriviData(dataAcquistoEffettiva(libro))}</p>

                    ${
                        libro.isbn
                            ? `<p class="scheda-isbn">ISBN ${escapeHTML(libro.isbn)}</p>`
                            : ""
                    }

                </div>

            </div>

            ${!solaLettura && stato === 'vendita' ? `
                <div class="azioni-copia-in-vendita">
                    <button type="button" class="scheda-modifica" data-stato-vendita="ceduto">Cedi</button>
                    <button type="button" class="scheda-chiudi-btn" data-stato-vendita="perso">Segnala come perso</button>
                </div>
            ` : ''}

            ${
                altreCopie.length
                    ? `
                        <div class="avviso-copie">

                            <strong>⚠ Attenzione: stesso ISBN</strong>

                            <span>
                                Nel catalogo esistono altre
                                ${altreCopie.length}
                                ${altreCopie.length === 1 ? "copia" : "copie"}
                                con questo ISBN.
                            </span>

                            <small>
                                L'ISBN non identifica necessariamente
                                questa specifica edizione o variante.
                            </small>

                        </div>
                    `
                    : ""
            }


                        <section>

                <h3>Identificazione bibliografica</h3>

                <div class="form-grid">

                    <div>
                        <strong>ISBN</strong>
                        <span>${escapeHTML(libro.isbn || "—")}</span>
                    </div>

                    <div>
                        <strong>Editore</strong>
                        <span>${escapeHTML(libro.editore || "—")}</span>
                    </div>

                    <div>
                        <strong>Anno</strong>
                        <span>${escapeHTML(libro.anno || "—")}</span>
                    </div>

                    <div>
                        <strong>Edizione</strong>
                        <span>${escapeHTML(libro.edizione || "—")}</span>
                    </div>

                    <div>
                        <strong>Ristampa</strong>
                        <span>${escapeHTML(libro.ristampa || "—")}</span>
                    </div>

                    <div>
                        <strong>Collana</strong>
                        <span>${escapeHTML(libro.collana || "—")}</span>
                    </div>

                    <div>
                        <strong>Lingua</strong>
                        <span>${escapeHTML(libro.lingua || "—")}</span>
                    </div>

                </div>

            </section>


            <section>

                <h3>Dati della copia</h3>

                <div class="scheda-grid">

                    <div>
                        <strong>Numero copia</strong>
                        <span>${escapeHTML(libro.numeroCopia || "1")}</span>
                    </div>

                    <div>
                        <strong>Copertina</strong>
                        <span>${escapeHTML(libro.copertinaRigida || "—")}</span>
                    </div>

                    <div>
                        <strong>Sovracoperta</strong>
                        <span>${escapeHTML(libro.sovracoperta || "—")}</span>
                    </div>

                    <div>
                        <strong>Fascia d'età</strong>
                        <span>${escapeHTML(libro.fasciaEta || "—")}</span>
                    </div>

                    <div>
                        <strong>Condizioni</strong>
                        <span>${escapeHTML(libro.condizioni || "—")}</span>
                    </div>

                </div>


                <div class="scheda-variante">

                    <strong>Caratteristiche / variante della copia</strong>

                    <p>
                        ${
                            escapeHTML(libro.variante || libro.caratteristiche || libro.note ||
                            "Nessuna caratteristica specifica registrata.")
                        }
                    </p>

                </div>

            </section>


            <section>

    <h3>Dati commerciali</h3>

    <div class="scheda-commerciale">

        ${
            valoreStorico !== null
                ? `
                    <div>
                        <strong>📊 Valore storico</strong>
                        <span>
                            €${valoreStorico.toFixed(2)}
                        </span>
                    </div>
                `
                : stimaManuale !== null
                    ? `
                        <div>
                            <strong>✏️ Stima manuale</strong>
                            <span>
                                €${stimaManuale.toFixed(2)}
                            </span>
                        </div>
                    `
                    : `
                        <div>
                            <strong>Valore commerciale</strong>
                            <span>
                                Non determinato
                            </span>
                        </div>
                    `
        }

        ${spiegazioneValore}

        ${
            prezzoSuggerito !== null
                ? `
                    <div class="prezzo-suggerito">
                        <strong>💰 Prezzo suggerito</strong>
                        <span>
                            €${prezzoSuggerito.toFixed(2)}
                        </span>
                    </div>
                `
                : ""
        }

        <div>
            <strong>Prezzo di acquisto</strong>
            <span>
                ${
                    prezzoAcquisto !== null
                        ? "€" + prezzoAcquisto.toFixed(2)
                        : "—"
                }
            </span>
        </div>

        <div>
            <strong>Stato</strong>
            <span>${statoLabel}</span>
        </div>

        <div>
            <strong>Prezzo di cessione</strong>
            <span>
                ${
                    prezzoCessione !== null
                        ? "€" + prezzoCessione.toFixed(2)
                        : "—"
                }
            </span>
        </div>

        ${
            margine !== null
                ? `
                    <div class="margine">
                        <strong>Margine lordo</strong>
                        <span>
                            €${margine.toFixed(2)}
                        </span>
                    </div>
                `
                : ""
        }

    </div>

</section>


            <section>

                <h3>Movimenti</h3>

                <div class="scheda-grid">

                    <div>
                        <strong>Data inserimento</strong>
                        <span>${dataCatalogo(libro.creato)?.split('-').reverse().join('/') || '—'}</span>
                    </div>

                    <div>
                        <strong>Data acquisto</strong>
                        <span>
                            ${descriviData(dataAcquistoEffettiva(libro))}
                        </span>
                    </div>

                    <div>
                        <strong>Data cessione</strong>
                        <span>
                            ${descriviData(dataCessioneEffettiva(libro))}
                        </span>
                    </div>

                    <div>
                        <strong>Canale di vendita</strong>
                        <span>
                            ${escapeHTML(libro.canaleCessione || "—")}
                        </span>
                    </div>

                </div>

            </section>


            <section>

                <h3>Note</h3>

                <div class="scheda-note">

                    ${
                        escapeHTML(libro.note || "Nessuna nota.")
                    }

                </div>

            </section>


            <div class="scheda-actions">

                <button
                    class="scheda-modifica"
                    data-azione="scheda-modifica">
                    ✏️ Modifica copia
                </button>

                <button
                    type="button"
                    class="scheda-chiudi-btn"
                    onclick="chiudiScheda()">
                    Chiudi
                </button>

            </div>


            <div class="scheda-id">
                ID copia: ${escapeHTML(libro.id)}
            </div>

        </div>
    `;


    const modifica = scheda.querySelector('[data-azione="scheda-modifica"]');
    modifica.hidden = solaLettura;
    modifica.addEventListener("click", () => modificaLibro(libro.id));
    if (!solaLettura && stato === 'vendita') {
        scheda.querySelectorAll('[data-stato-vendita]').forEach(pulsante => {
            pulsante.addEventListener('click', () => apriAzioneVendita(scheda, libro, pulsante.dataset.statoVendita, corrente));
        });
    }
    const intestazione = scheda.querySelector(".scheda-header");

    function mostraEditorCopertina(opzioni) {
        const coverVista = libro.cover;
        const editor = editorCopertina(id, async cover => {
            if (solaLettura || !sessioneValida(corrente)) return false;
            if (prova) {
                const copia = libri.find(libro => libro.id === id);
                if (!copia || !Object.is(copia.cover, coverVista)) return false;
                copia.cover = cover;
                return true;
            }
            const { runTransaction } = firestore;
            const riferimento = doc(db, "libri", id);
            const salvata = await runTransaction(db, async transazione => {
                if (!sessioneValida(corrente)) return false;
                const copia = await transazione.get(riferimento);
                if (!sessioneValida(corrente) || !copia.exists() || !Object.is(copia.data().cover, coverVista)) return false;
                transazione.update(riferimento, { cover });
                return true;
            });
            if (!salvata || !sessioneValida(corrente)) return false;
            const indice = libri.findIndex(copia => copia.id === id);
            if (indice !== -1) libri[indice] = { ...libri[indice], cover };
            return true;
        }, pannello => {
            if (!sessioneValida(corrente)) return;
            mostraLibri();
            if (pannello.isConnected) mostraScheda(id, { focusCopertina: true });
        }, opzioni);
        intestazione.after(editor);
        return editor;
    }

    const sorgente = sorgenteCopertina(libro.cover);
    if (sorgente) {
        const copertina = document.createElement("div");
        copertina.className = "scheda-cover";
        const sostituisci = document.createElement("button");
        sostituisci.type = "button";
        sostituisci.className = "scheda-sostituisci-cover";
        sostituisci.textContent = "Sostituisci copertina";
        sostituisci.hidden = true;
        intestazione.querySelector(".scheda-titolo").append(sostituisci);

        function apriSostituzione(daiFocus) {
            sostituisci.hidden = true;
            const editor = mostraEditorCopertina({
                copertina,
                ripristina: () => intestazione.prepend(copertina),
                esci: pannello => {
                    pannello.remove();
                    sostituisci.hidden = false;
                    sostituisci.focus();
                }
            });
            if (daiFocus) editor.querySelector("input").focus();
        }

        sostituisci.addEventListener("click", () => {
            if (!solaLettura) apriSostituzione(true);
        });
        aggiungiCopertina(copertina, sorgente, {
            suErrore: () => {
                if (scheda.isConnected && !solaLettura) mostraEditorCopertina();
            },
            suCaricamento: () => {
                if (!scheda.isConnected || solaLettura) return;
                if (haBozzaCopertina(id)) apriSostituzione(false);
                else {
                    sostituisci.hidden = false;
                    if (focusCopertina) sostituisci.focus();
                }
            }
        });
        intestazione.prepend(copertina);
    } else if (!solaLettura) {
        mostraEditorCopertina();
    }

    document.body.appendChild(scheda);
};

window.modificaLibro = function(id) {
    if (solaLettura) return;

    const libro = libri.find(libro => libro.id === id);

    if (!libro) {
        return;
    }


    const overlay = document.createElement("div");

    chiudiFinestreCopia();
    overlay.id = "modifica-copia";
    overlay.className = "scheda-overlay";

    // TASK 6 - controlla se esistono discrepanze bibliografiche
    // tra copie con lo stesso ISBN

    const campiEdizione = [
        "editore",
        "anno",
        "edizione",
        "ristampa",
        "collana"
    ];

    const copieStessoISBN = libri.filter(l =>
        l.id !== libro.id &&
        (l.isbn || "").trim() === (libro.isbn || "").trim() &&
        (libro.isbn || "").trim() !== ""
    );

    const haDiscrepanzeEdizione = copieStessoISBN.some(copia =>
        campiEdizione.some(campo => {
            const valoreCorrente = String(libro[campo] || "").trim();
            const valoreAltraCopia = String(copia[campo] || "").trim();

            return valoreCorrente !== valoreAltraCopia;
        })
    );
    overlay.innerHTML = `

        <div class="scheda">

            <button
                type="button"
                class="scheda-chiudi"
                aria-label="Indietro"
                data-azione="torna-da-modifica">
                <span aria-hidden="true">←</span>
            </button>


            <h2>Modifica copia</h2>

            <p class="scheda-autore">
                ${escapeHTML(libro.titolo || "Senza titolo")}
                ${escapeHTML(libro.autore ? " · " + libro.autore : "")}
            </p>


                        <section>

               <h3>Identificazione bibliografica</h3>

${
    haDiscrepanzeEdizione
        ? `
            <div style="margin-bottom: 16px;">
                <button
                    type="button"
                    class="scheda-modifica"
                    data-azione="btn-verifica-edizione">
                    🔎 Verifica edizione
                </button>
            </div>

            <div id="verifica-edizione-risultato"></div>
        `
        : copieStessoISBN.length > 0
            ? `
                <div style="margin-bottom: 16px;">
                    <small>
                        ✓ Edizione coerente con
                        ${copieStessoISBN.length}
                        ${copieStessoISBN.length === 1
                            ? "altra copia"
                            : "altre copie"}.
                    </small>
                </div>
            `
            : ""
}

<div class="form-grid">

                    <label>
                        Titolo
                        <input
                            id="edit-titolo"
                            value="${escapeHTML(libro.titolo || "")}">
                    </label>

                    <label>
                        Autore
                        <input
                            id="edit-autore"
                            value="${escapeHTML(libro.autore || "")}">
                    </label>

                    <label>
                        ISBN
                        <input
                            id="edit-isbn"
                            value="${escapeHTML(libro.isbn || "")}">
                    </label>

                    <label>
                        Editore
                        <input
                            id="edit-editore"
                            value="${escapeHTML(libro.editore || "")}">
                    </label>

                    <label>
                        Anno
                        <input
                            id="edit-anno"
                            value="${escapeHTML(libro.anno || "")}">
                    </label>

                    <label>
                        Edizione
                        <input
                            id="edit-edizione"
                            value="${escapeHTML(libro.edizione || "")}">
                    </label>

                    <label>
                        Ristampa
                        <input
                            id="edit-ristampa"
                            value="${escapeHTML(libro.ristampa || "")}">
                    </label>

                    <label>
                        Collana
                        <input
                            id="edit-collana"
                            value="${escapeHTML(libro.collana || "")}">
                    </label>

                    <label>
                        Lingua
                        <input
                            id="edit-lingua"
                            value="${escapeHTML(libro.lingua || "")}">
                    </label>

                </div>

            </section>


            <section>

                <h3>Dati della copia</h3>

                <div class="form-grid">

                    <label>
                        Numero copia
                        <input
                            type="number"
                            min="1"
                            id="edit-numeroCopia"
                            value="${escapeHTML(libro.numeroCopia || 1)}">
                    </label>

                    <label>
                        Copertina
                        <input
                            id="edit-copertina"
                            value="${escapeHTML(libro.copertinaRigida || "")}">
                    </label>

                    <label>
                        Sovracoperta
                        <input
                            id="edit-sovracoperta"
                            value="${escapeHTML(libro.sovracoperta || "")}">
                    </label>

                    <label>
                        Fascia d'età
                        <input
                            id="edit-fasciaEta"
                            value="${escapeHTML(libro.fasciaEta || "")}">
                    </label>

                    <label>
                        Condizioni
                        <input
                            id="edit-condizioni"
                            value="${escapeHTML(libro.condizioni || "")}">
                    </label>

                </div>


                <label class="form-full">
                    Caratteristiche / variante della copia

                    <textarea
                        id="edit-variante"
                        rows="4"
                        placeholder="Elementi che distinguono questa copia dalle altre...">${escapeHTML(libro.variante || libro.caratteristiche || "")}</textarea>

                </label>
                <label>
    Stima del valore commerciale (€)

    <input
        type="number"
        id="edit-stimaValore"
        min="0"
        step="0.50"
        value="${importo(libro.stimaValore) ?? ""}"
        placeholder="Lascia vuoto se non vuoi stimare">
</label>


                <label class="form-full">
                    Note

                    <textarea
                        id="edit-note"
                        rows="4">${escapeHTML(libro.note || "")}</textarea>

                </label>

            </section>


            <section>

                <h3>Dati commerciali</h3>

                <div class="form-grid">

                    <label>
                        Data acquisto
                        <input type="date" id="edit-dataAcquisto"
                            value="${dataCatalogo(libro.dataAcquisto) || ""}">
                        <small>${descriviData(dataAcquistoEffettiva(libro))}. La data viene registrata solo se la imposti e salvi.</small>
                    </label>

                    <label>
                        Prezzo acquisto (€)

                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            id="edit-prezzoAcquisto"
                            value="${importo(libro.prezzoAcquisto) ?? ""}">
                    </label>


                    <label>
                        Stato

                        <select id="edit-stato">

                            <option
                                value="collezione"
                                ${libro.stato === "collezione" ? "selected" : ""}>
                                In collezione
                            </option>

                            <option
                                value="vendita"
                                ${libro.stato === "vendita" ? "selected" : ""}>
                                In vendita
                            </option>

                            <option
                                value="ceduto"
                                ${libro.stato === "ceduto" ? "selected" : ""}>
                                Ceduto
                            </option>
                            ${libro.stato !== "ceduto" ? ["perso", "danneggiato"].map(stato =>
                                `<option value="${stato}" ${libro.stato === stato ? 'selected' : ''}>${statoCopia({ stato })}</option>`).join("") : ""}
                        </select>

                    </label>


                    <label>
                        Prezzo cessione (€)

                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            id="edit-prezzoCessione"
                            value="${importo(libro.prezzoCessione) ?? ""}">
                    </label>


                    <label>
                        Data cessione

                        <input
                            type="date"
                            id="edit-dataCessione"
                            value="${dataCatalogo(libro.dataCessione) || ""}">
                        <small>${descriviData(dataCessioneEffettiva(libro))}</small>
                    </label>


                    <label>
                        Canale di vendita

                        <input
                            id="edit-canaleCessione"
                            value="${escapeHTML(libro.canaleCessione || "")}">
                    </label>

                </div>

            </section>


            <div class="scheda-actions">

                <button
                    class="scheda-chiudi-btn"
                    onclick="this.closest('.scheda-overlay').remove()">
                    Annulla
                </button>

                <button
                    class="scheda-modifica"
                    data-azione="btn-salva-modifica">
                    💾 Salva modifiche
                </button>

            </div>

        </div>
    `;


    overlay.querySelector('[data-azione="btn-verifica-edizione"]')?.addEventListener("click", () => verificaEdizione(libro.id));
    overlay.querySelector('[data-azione="torna-da-modifica"]').addEventListener("click", () => mostraScheda(libro.id));
    const stato = overlay.querySelector('#edit-stato');
    const dataCessione = overlay.querySelector('#edit-dataCessione');
    stato.addEventListener('change', () => {
        if (stato.value === 'ceduto' && !dataCessione.value) dataCessione.value = oggiRoma();
    });
    overlay.querySelector('[data-azione="btn-salva-modifica"]').addEventListener("click", () => salvaModificaLibro(libro.id));
    document.body.appendChild(overlay);
};
window.verificaEdizione = function(id) {

    const libro = libri.find(l => l.id === id);
    if (!libro) return;

    const isbn = (
        document.querySelector("#edit-isbn")?.value ||
        libro.isbn ||
        ""
    ).trim();

    const risultato =
        document.querySelector("#verifica-edizione-risultato");

    if (!isbn) {
        risultato.innerHTML = `
            <div class="avviso-copie">
                <strong>ISBN non presente</strong>
                <span>
                    Non è possibile verificare l'edizione senza un ISBN.
                </span>
            </div>
        `;
        return;
    }

    const copieStessoISBN = libri.filter(l =>
        l.id !== id &&
        (l.isbn || "").trim() === isbn
    );

    if (!copieStessoISBN.length) {
        risultato.innerHTML = `
            <div class="avviso-copie">
                <strong>✓ Nessun'altra copia trovata</strong>
                <span>
                    Nel catalogo non risultano altre copie
                    con ISBN ${escapeHTML(isbn)}.
                </span>
            </div>
        `;
        return;
    }

    const tutteLeCopie = [libro, ...copieStessoISBN];

    function raccogliValori(campo) {

        const conteggio = new Map();
        let mancanti = 0;

        tutteLeCopie.forEach(copia => {

            const valore = String(copia[campo] || "").trim();

            if (!valore) {
                mancanti++;
                return;
            }

            const esistente = conteggio.get(valore) || 0;
            conteggio.set(valore, esistente + 1);
        });

        return {
            valori: [...conteggio.entries()]
                .sort((a, b) => b[1] - a[1]),
            mancanti
        };
    }

    function mostraCampo(etichetta, campo) {

        const dati = raccogliValori(campo);

        let html = `
            <div style="margin-top: 16px;">
                <strong>${etichetta}</strong>
        `;

        if (dati.valori.length) {

            html += `
                <div style="margin-top: 6px;">
            `;

            dati.valori.forEach(([valore, numero]) => {

                html += `
                    <label style="
                        display:block;
                        margin:6px 0;
                        cursor:pointer;
                    ">
                        <input
                            type="radio"
                            name="verifica-${campo}"
                            value="${encodeURIComponent(valore)}">

                        ${escapeHTML(valore)}

                        <small>
                            (${numero}
                            ${numero === 1 ? "copia" : "copie"})
                        </small>
                    </label>
                `;
            });

            html += `</div>`;
        }

        if (dati.mancanti > 0) {
            html += `
                <div style="
                    margin-top:5px;
                    font-size:0.9em;
                    opacity:0.75;
                ">
                    ${dati.mancanti}
                    ${dati.mancanti === 1
                        ? "copia senza indicazione"
                        : "copie senza indicazione"}
                </div>
            `;
        }

        html += `</div>`;

        return html;
    }

    risultato.innerHTML = `
        <div class="avviso-copie">

            <strong>🔎 Verifica edizione</strong>

            <span>
                Nel catalogo risultano
                ${copieStessoISBN.length}
                ${copieStessoISBN.length === 1
                    ? "altra copia"
                    : "altre copie"}
                con ISBN ${escapeHTML(isbn)}.
            </span>

            ${mostraCampo("Editore", "editore")}
            ${mostraCampo("Anno", "anno")}
            ${mostraCampo("Edizione", "edizione")}
            ${mostraCampo("Ristampa", "ristampa")}
            ${mostraCampo("Collana", "collana")}

            <div style="margin-top:18px;">
                <button
                    type="button"
                    class="scheda-modifica"
                    onclick="applicaDatiEdizione()">
                    ✓ Applica alla copia corrente
                </button>
            </div>

            <small style="display:block; margin-top:10px;">
                I valori selezionati verranno riportati nel modulo.
                Il database non sarà modificato finché non premi
                "Salva modifiche".
            </small>

        </div>
    `;
};window.applicaDatiEdizione = function() {

    const associazioni = [
        ["editore", "edit-editore"],
        ["anno", "edit-anno"],
        ["edizione", "edit-edizione"],
        ["ristampa", "edit-ristampa"],
        ["collana", "edit-collana"]
    ];

    let modifiche = 0;
    const datiSelezionati = {};

    associazioni.forEach(([campo, idInput]) => {

        const radio = document.querySelector(
            `input[name="verifica-${campo}"]:checked`
        );

        if (!radio) return;

        const input = document.getElementById(idInput);

        if (!input) {
            console.warn(`Campo non trovato: ${idInput}`);
            return;
        }

        const valore = decodeURIComponent(radio.value);

        input.value = valore;
        datiSelezionati[campo] = valore;

        modifiche++;
    });

    if (modifiche === 0) {
        alert("Seleziona almeno un dato bibliografico da applicare.");
        return;
    }

    // Memorizza temporaneamente i dati scelti.
    // NON modifica ancora le altre copie.
    window.datiEdizioneDaUniformare = datiSelezionati;

    const risultato = document.getElementById(
        "verifica-edizione-risultato"
    );

    if (risultato) {

        let areaUniforma = document.getElementById(
            "uniforma-edizione-area"
        );

        if (!areaUniforma) {
            areaUniforma = document.createElement("div");
            areaUniforma.id = "uniforma-edizione-area";
            areaUniforma.style.marginTop = "18px";

            risultato.appendChild(areaUniforma);
        }

        areaUniforma.innerHTML = `
            <div class="avviso-copie">

                <strong>🔄 Uniforma tutte le copie</strong>

                <span>
                    I dati bibliografici selezionati possono essere
                    applicati anche alle altre copie con lo stesso ISBN.
                </span>

                <div style="margin-top:12px;">
                    <button
                        type="button"
                        class="scheda-modifica"
                        onclick="anteprimaUniformazioneEdizione()">
                        🔄 Uniforma tutte le copie
                    </button>
                </div>

                <small style="display:block; margin-top:10px;">
                    Prima della modifica verrà mostrato un riepilogo.
                    Nessun'altra copia viene modificata in questa fase.
                </small>

            </div>
        `;
    }

    alert(
        `${modifiche} ${
            modifiche === 1 ? "dato aggiornato" : "dati aggiornati"
        } nel modulo.\n\nControllali e poi premi Salva modifiche.`
    );
};
window.anteprimaUniformazioneEdizione = async function() {
    const corrente = sessione;
    if (!sessioneValida(corrente)) return;

    const modulo = document.querySelector('#modifica-copia');
    if (!modulo) return;
    const dati = window.datiEdizioneDaUniformare;

    if (!dati || Object.keys(dati).length === 0) {
        alert("Non ci sono dati bibliografici selezionati da uniformare.");
        return;
    }

    const isbnInput = document.querySelector("#edit-isbn");

    if (!isbnInput) {
        alert("ISBN della copia corrente non trovato.");
        return;
    }

    const isbn = isbnInput.value.trim();

    if (!isbn) {
        alert("Non è possibile uniformare le copie senza ISBN.");
        return;
    }

    const copieDaUniformare = libri.filter(libro =>
        (libro.isbn || "").trim() === isbn
    );

    if (copieDaUniformare.length < 2) {
        alert("Non risultano altre copie con questo ISBN.");
        return;
    }

    const nomiCampi = {
        editore: "Editore",
        anno: "Anno",
        edizione: "Edizione",
        ristampa: "Ristampa",
        collana: "Collana"
    };

    let riepilogo = `UNIFORMA EDIZIONE\n\n`;
    riepilogo += `ISBN: ${isbn}\n`;
    riepilogo += `Copie interessate: ${copieDaUniformare.length}\n\n`;

    Object.entries(dati).forEach(([campo, valore]) => {
        riepilogo += `${nomiCampi[campo] || campo}: ${valore || "—"}\n`;
    });

    riepilogo +=
        `\nVerranno modificati esclusivamente i dati bibliografici indicati.` +
        `\nTutti gli altri dati delle singole copie resteranno invariati.` +
        `\n\nProcedere con l'uniformazione?`;

    const conferma = confirm(riepilogo);

    if (!conferma) {
        return;
    }

    try {

        for (const copia of copieDaUniformare) {
            if (!sessioneValida(corrente)) return;
            await aggiornaCopia(copia.id, dati);

            if (!sessioneValida(corrente)) return;
            const indice = libri.findIndex(
                libro => libro.id === copia.id
            );

            if (indice !== -1) {
                libri[indice] = {
                    ...libri[indice],
                    ...dati
                };
            }
        }

        aggiornaStatistiche();
        mostraLibri();

        window.datiEdizioneDaUniformare = null;

        alert(
            `${copieDaUniformare.length} copie uniformate correttamente.`
        );

        modulo.remove();

    } catch (errore) {
        if (!sessioneValida(corrente)) return;
        console.error(
            "Errore durante l'uniformazione dell'edizione:",
            errore
        );

        alert(
            "Si è verificato un errore durante l'uniformazione. " +
            "Controlla i dati prima di riprovare."
        );
    }
};

function controllaCoerenzaEdizioni() {

    const campi = [
        "editore",
        "anno",
        "edizione",
        "ristampa",
        "collana"
    ];

    const gruppiISBN = new Map();

    libri.forEach(libro => {
        const isbn = String(libro.isbn || "").trim();

        if (!isbn) return;

        if (!gruppiISBN.has(isbn)) {
            gruppiISBN.set(isbn, []);
        }

        gruppiISBN.get(isbn).push(libro);
    });

    const anomalie = [];

    gruppiISBN.forEach((copie, isbn) => {

        if (copie.length < 2) return;

        const discrepanze = [];

        campi.forEach(campo => {

            const valori = copie.map(copia =>
                String(copia[campo] || "").trim()
            );

            const valoriPresenti = [
                ...new Set(valori.filter(Boolean))
            ];

            const ciSonoVuoti = valori.some(v => !v);

            if (valoriPresenti.length > 1) {
                discrepanze.push({
                    campo,
                    tipo: "discordante",
                    valori: valoriPresenti
                });
            } else if (
                valoriPresenti.length === 1 &&
                ciSonoVuoti
            ) {
                discrepanze.push({
                    campo,
                    tipo: "incompleto",
                    valori: valoriPresenti
                });
            }
        });

        if (discrepanze.length > 0) {
            anomalie.push({
                isbn,
                titolo: copie[0].titolo || "Senza titolo",
                numeroCopie: copie.length,
                idCopie: copie.map(copia => copia.id),
                discrepanze
            });
        }
    });

    return anomalie;
}
window.controllaCoerenzaEdizioni = controllaCoerenzaEdizioni;

// TASK 6C.2 — Pannello diagnostico, in sola lettura.
function mostraControlloCoerenza() {
    document.querySelector("#pannello-coerenza")?.remove();

    const anomalie = controllaCoerenzaEdizioni();


    const overlay = document.createElement("div");
    overlay.id = "pannello-coerenza";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Controllo coerenza edizioni");
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:10000;overflow:auto;padding:24px 12px;box-sizing:border-box";

    const righe = anomalie.map(anomalia => `
        <article style="border:1px solid #ddd;border-radius:10px;padding:14px;margin:12px 0">
            <strong>${escapeHTML(anomalia.titolo)}</strong>
            <div style="font-size:.9em;margin:6px 0">ISBN: ${escapeHTML(anomalia.isbn)} · ${anomalia.numeroCopie} copie</div>
            <ul style="padding-left:20px;margin:8px 0">
                ${anomalia.discrepanze.map(d => `<li><strong>${escapeHTML(d.campo)}</strong> — ${d.tipo === "discordante" ? "Valori discordanti" : "Dati incompleti"}: ${escapeHTML(d.valori.join(" / "))}${d.tipo === "incompleto" ? " (altre copie senza dato)" : ""}</li>`).join("")}
            </ul>
            <button type="button" class="verifica-anomalia" data-id="${escapeHTML(anomalia.idCopie[0])}" style="margin-top:8px;padding:9px 14px;cursor:pointer">${solaLettura ? "Apri scheda" : "🔎 Verifica edizione"}</button>
        </article>
    `).join("");

    overlay.innerHTML = `
        <div style="max-width:760px;margin:0 auto;background:white;color:#222;border-radius:14px;padding:20px;box-sizing:border-box">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px">
                <h2 style="margin:0">🔎 Controllo coerenza edizioni</h2>
                <button type="button" id="chiudi-controllo-coerenza" aria-label="Chiudi controllo">✕ Chiudi</button>
            </div>
            <p>${anomalie.length} ISBN con anomalie. Analisi in sola lettura: nessun dato viene modificato.</p>
            ${righe || "<p>✓ Nessuna discrepanza rilevata tra le copie con lo stesso ISBN.</p>"}
        </div>
    `;

    document.body.appendChild(overlay);
    // TASK 6C.3: riutilizza la modifica e la verifica del Task 6B.
    overlay.querySelectorAll(".verifica-anomalia").forEach(pulsante => {
        pulsante.addEventListener("click", () => {
            const id = pulsante.dataset.id;
            overlay.remove();
            if (solaLettura) window.mostraScheda(id);
            else {
                window.modificaLibro(id);
                window.verificaEdizione(id);
            }
        });
    });
    overlay.querySelector("#chiudi-controllo-coerenza").addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", evento => {
        if (evento.target === overlay) overlay.remove();
    });
}

// Il pulsante è esterno ai filtri del catalogo.
document.querySelector("#btn-controllo-coerenza")?.addEventListener("click", mostraControlloCoerenza);

window.salvaModificaLibro = async function(id) {
    const corrente = sessione;
    if (!sessioneValida(corrente)) return;

    const modulo = document.querySelector('#modifica-copia');
    if (!modulo) return;
    const originale = libri.find(libro => libro.id === id);
    if (!originale) return;
    const dati = {

        titolo: modulo.querySelector("#edit-titolo").value.trim(),

        autore: modulo.querySelector("#edit-autore").value.trim(),

        isbn: modulo.querySelector("#edit-isbn").value.trim(),

        editore: modulo.querySelector("#edit-editore").value.trim(),

        anno: modulo.querySelector("#edit-anno").value.trim(),

        edizione: modulo.querySelector("#edit-edizione").value.trim(),

        ristampa: modulo.querySelector("#edit-ristampa").value.trim(),

        collana: modulo.querySelector("#edit-collana").value.trim(),

        lingua: modulo.querySelector("#edit-lingua").value.trim(),

        numeroCopia:
            parseInt(
                modulo.querySelector("#edit-numeroCopia").value
            ) || 1,

        copertinaRigida:
            modulo.querySelector("#edit-copertina").value.trim(),

        sovracoperta:
            modulo.querySelector("#edit-sovracoperta").value.trim(),

        fasciaEta:
            modulo.querySelector("#edit-fasciaEta").value.trim(),

        condizioni:
            modulo.querySelector("#edit-condizioni").value.trim(),

        variante:
            modulo.querySelector("#edit-variante").value.trim(),
            stimaValore:
    importo(modulo.querySelector("#edit-stimaValore").value),

        note:
            modulo.querySelector("#edit-note").value.trim(),

        prezzoAcquisto:
            modulo.querySelector("#edit-prezzoAcquisto").value,

        stato:
            modulo.querySelector("#edit-stato").value,

        prezzoCessione:
            modulo.querySelector("#edit-prezzoCessione").value,

        dataCessione:
            modulo.querySelector("#edit-dataCessione").value,

        canaleCessione:
            modulo.querySelector("#edit-canaleCessione").value.trim()
    };


    for (const campo of ['prezzoAcquisto', 'prezzoCessione', 'dataCessione', 'stimaValore']) {
        const input = modulo.querySelector(`#edit-${campo}`);
        const iniziale = campo === 'dataCessione'
            ? dataCatalogo(originale[campo]) || ''
            : String(importo(originale[campo]) ?? '');
        if (input.value === iniziale) delete dati[campo];
    }
    const inputData = modulo.querySelector('#edit-dataAcquisto');
    const nuovaData = inputData.value;
    if (!inputData.validity.valid || (nuovaData && !dataCatalogo(nuovaData))) {
        alert('Inserisci una data di acquisto valida.');
        return;
    }
    if (nuovaData !== (dataCatalogo(originale.dataAcquisto) || '')) {
        dati.dataAcquisto = nuovaData;
    }


    try {

        if (!dati.stato || dati.stato === (originale.stato || 'collezione')) delete dati.stato;
        const modifiche = await aggiornaCopia(id, dati, originale);


        if (!sessioneValida(corrente)) return;
        const indice = libri.findIndex(
            libro => libro.id === id
        );


        if (indice !== -1) {

            libri[indice] = {
                ...libri[indice],
                ...modifiche
            };

        }


        const ancoraAperto = modulo.isConnected;
        modulo.remove();


        aggiornaStatistiche();

        mostraLibri();


        if (ancoraAperto) mostraScheda(id);


        console.log(
            "Copia aggiornata:",
            id
        );


    } catch (errore) {
        if (!sessioneValida(corrente)) return;
        console.error(
            "Errore nel salvataggio:",
            errore
        );

        alert(
            "Non è stato possibile salvare le modifiche."
        );
    }
};
document
    .querySelector("#search-filter")
    .addEventListener("input", mostraLibri);


document
    .querySelectorAll(".filter-btn")
    .forEach(pulsante => {

        pulsante.addEventListener("click", () => {

            document
                .querySelectorAll(".filter-btn")
                .forEach(b =>
                    b.classList.remove("active")
                );

            pulsante.classList.add("active");

            filtro = pulsante.dataset.filter;

            mostraLibri();
        });

    });


document.querySelector("#btn-nuova-copia").hidden = solaLettura;
avviaAccesso();

// Nessuna scrittura all'apertura: addDoc è raggiunto solo dall'invio esplicito del modulo.
document.querySelector('#btn-nuova-copia')?.addEventListener('click', () => {
    const corrente = sessione;
    if (solaLettura || !sessioneValida(corrente)) return;
    apriNuovaCopia(async dati => {
        if (!sessioneValida(corrente)) return;
        const riferimento = prova ? { id: crypto.randomUUID() } : await firestore.addDoc(libriCol, dati);
        if (!sessioneValida(corrente)) return;
        if (!libri.some(libro => libro.id === riferimento.id)) libri.push({ ...dati, id: riferimento.id });
        aggiornaStatistiche();
        mostraLibri();
    }, { copie: () => libri, signal: corrente.annulla.signal });
});
