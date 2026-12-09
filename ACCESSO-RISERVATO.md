# Attivazione dell’accesso riservato

Questa versione parte chiusa. Il sito rende visibile il catalogo solo dopo un accesso Google con l’UID Firebase configurato. La sessione vive in memoria e richiede un nuovo accesso al ricaricamento. Le regole candidate applicano lo stesso controllo lato server all’accesso applicativo a Firestore. Nascondere il catalogo nell’interfaccia da solo non sarebbe sufficiente.

## Unica identità da approvare

Il proprietario dovrà approvare **un solo account Google**, il proprio. L’identificativo da usare è l’**UID Firebase** di quell’account nella schermata **Authentication → Utenti** del progetto, non l’indirizzo email. Dovrà rimanere fuori da Git. Nessuno deve fornire credenziali o token in chat.

Per una futura attivazione autorizzata, il proprietario o il suo amministratore abiliterà Google in **Authentication → Metodo di accesso**. In **Domini autorizzati** verificherà il dominio effettivo della versione 2.0 e, solo per il collaudo locale, `localhost` se assente. Un progetto recente può non averlo nell’elenco. Si può registrare il proprietario con un primo login Google mentre Firestore resta chiuso, da una pagina temporanea sul dominio autorizzato che inizializza solo Firebase Authentication. Il prototipo qui consegnato, con UID vuoto, resta chiuso anche nell’interfaccia e non esegue quel primo login.

Dopo aver individuato l’UID, usare **lo stesso valore** in due punti della copia privata da attivare: `uidAmministratore` in `src/js/accesso-config.mjs`, e `uidConfigurato` nelle regole candidate. Lasciare entrambi vuoti nella sorgente condivisa. La configurazione client serve a scegliere chi può usare l’interfaccia. Le regole sul server sono il controllo decisivo. Pubblicazione delle regole effettive e distribuzione della copia configurata richiedono un passaggio autorizzato separato.

Le regole candidate consentono solo `get`, `list`, `create` e `update` dei documenti diretti di `libri`. Anche il backup tipizzato usa l’identità Firebase del proprietario. Eliminazioni, sottocollezioni e altre collezioni restano negate per impostazione predefinita. Un account Google estraneo non può accedere alle operazioni. Per eventuali inviti futuri, definire UID e permessi nominativi lato regole e allinearvi l’interfaccia. Per un lettore, abilitare solo le letture effettivamente previste e decidere separatamente chi può esportare l’intera collezione. Il backup REST usa la stessa autorizzazione di lettura del catalogo, quindi nascondere il pulsante da solo non limita le esportazioni a chi può leggere tutto. Nessun invito è attivo.

## Collaudo ripetibile delle regole

Usare un emulatore Firestore appena avviato, vuoto e in ascolto solo su `127.0.0.1:8187`, con il progetto fittizio `demo-irenus-rules`. Si può avviare con Firebase Local Emulator Suite o con il componente ufficiale **Cloud Firestore Emulator** di Google Cloud CLI. Il componente 1.23.0 richiede Java 25. Avviare con il template a UID vuoto come file iniziale. Dalla radice del repository eseguire:

```sh
node tests/regole-firestore.emulator.mjs 8187
```

Il test carica le regole soltanto nell’emulatore, prova la sostituzione del segnaposto con un UID fittizio, poi ricarica il template con UID vuoto. L’export usa i dati simulati dello stesso emulatore. Arrestare l’emulatore al termine. Il comando non richiede credenziali reali o configurazione Firebase nel repository.

## Ordine di attivazione

1. Mantenere il blocco d’emergenza. Abilitare in un passaggio autorizzato soltanto Google Authentication e il dominio sul quale si aprirà la 2.0. Aggiungere `localhost` solo se serve al collaudo.
2. Fare il primo accesso Google su una pagina di sola autenticazione, recuperare dalla console l’UID del proprietario e abbinarlo alla configurazione privata dell’app e alle regole. Verificare che il login della 2.0 riconosca l’account corretto mentre Firestore è ancora chiuso.
3. Solo dopo l’approvazione, pubblicare le regole con quell’UID. Controllare che il proprietario veda il catalogo e che una finestra privata senza login resti esclusa. Fare quindi il primo backup, verificandolo e tenendolo in una cartella privata.

## Dove si apre il sito

- L’indirizzo Netlify esistente serve la prima versione. Queste modifiche locali non l’aggiornano.
- Il ramo `sviluppo-irenus-2` su GitHub contiene i file sorgente. La pagina GitHub del ramo non è l’app in esecuzione.
- Per il collaudo serve una copia servita su `http://localhost` o HTTPS. Aprire `index.html` con un doppio clic usa `file://`, dove moduli JavaScript e login Google non dispongono del contesto web richiesto. Il distintivo statico della testata si può verificare anche con Firebase irraggiungibile.
- Il primo backup reale rimane da eseguire dopo l’accesso autorizzato, seguendo [BACKUP.md](BACKUP.md).
