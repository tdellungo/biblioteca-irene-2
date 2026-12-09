const uid = 'amministratore-simulato';

async function intercettaAccesso(route, { iniziale = uid, configurato = uid } = {}) {
    const url = new URL(route.request().url());
    const config = ['localhost', 'irenus.test'].includes(url.hostname) && url.pathname.endsWith('/src/js/accesso-config.mjs');
    const sdk = url.hostname === 'www.gstatic.com' && url.pathname.endsWith('/firebase-auth.js');
    if (!config && !sdk) return false;
    const body = config ? `export const uidAmministratore = ${JSON.stringify(configurato)};` : `
        export class GoogleAuthProvider {}
        export const inMemoryPersistence = {}, browserPopupRedirectResolver = {};
        const creaUtente = (uid, signInProvider) => uid === null ? null : ({
            uid,
            getIdTokenResult: async () => ({ signInProvider }),
            getIdToken: async () => 'token-simulato-' + uid
        });
        const auth = { currentUser: creaUtente(${JSON.stringify(iniziale)}, 'google.com') };
        let osserva;
        export const initializeAuth = () => auth;
        export const onAuthStateChanged = (_, callback) => {
            osserva = callback;
            queueMicrotask(() => callback(auth.currentUser));
        };
        window.cambiaUtenteSimulato = (id, provider = 'google.com') => {
            auth.currentUser = creaUtente(id, provider);
            return osserva(auth.currentUser);
        };
        export const signInWithPopup = () => window.cambiaUtenteSimulato(${JSON.stringify(uid)});
        export const signOut = () => window.cambiaUtenteSimulato(null);
    `;
    await route.fulfill({ contentType: 'text/javascript', body });
    return true;
}

module.exports = { intercettaAccesso, uid };
