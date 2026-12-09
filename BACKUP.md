# Backup locale del catalogo IRENUS

## Dati e perimetro

L'app usa la collezione Firestore `libri` nel database `(default)` del progetto configurato in `src/js/app.js`. L'ID distingue le singole copie, anche quando ISBN e titolo coincidono. I documenti possono contenere dati bibliografici, stato, costi e prezzi, note, date commerciali e copertine. Le date possono essere stringhe o Timestamp. Le copertine possono essere URL o JPEG incorporati. Il backup conserva anche i campi sconosciuti all'interfaccia e la distinzione tra un campo assente e un campo presente con valore nullo.

Il formato `irenus-firestore-json` versione 2 conserva la rappresentazione tipizzata dell'API Firestore, inclusi interi a 64 bit come stringhe decimali, double, Timestamp con precisione frazionaria, riferimenti, byte, coordinate, array e mappe. Contiene progetto, database, collezione, istante di esportazione UTC, ultimo istante di lettura riportato dal server, conteggio, ID, campi, metadati di creazione/aggiornamento e impronta SHA-256. L'esportazione copre tutti i documenti diretti di `libri`, indipendentemente da filtri e stato del catalogo.

Le eventuali sottocollezioni, altre collezioni, regole, indici, account e file esterni referenziati da URL richiederebbero una salvaguardia separata. Il codice non dimostra l'assenza di strutture aggiunte manualmente nel database reale. Nessuna ispezione del database reale è stata svolta per questo task.

## Primo backup effettivo

1. Il proprietario apre una copia locale fidata del sito nell'ambiente previsto, servita su `localhost` o HTTPS. Il browser è sufficiente per scaricare e verificare il file. Non occorrono VS Code o Python per eseguire il backup. Verificare che la copia punti al progetto corretto.
2. Concordare una finestra senza modifiche intenzionali al catalogo. Con le regole pubbliche segnalate questa misura non esclude modifiche da terzi. Eseguire il backup da un dispositivo fidato e salvare il file in una cartella privata, fuori dal checkout, da GitHub e da cartelle sincronizzate con servizi non autorizzati.
3. In **Catalogo**, premere **Scarica backup catalogo (JSON)** una volta e attendere il conteggio. La funzione effettua una query di sola lettura all'API REST dello stesso Firestore. Le letture rientrano nella quota Spark. Il download avviene dal browser e non viene inviato ad altri servizi.
4. Selezionare il file appena scaricato in **Verifica un backup JSON**. La verifica del file non esegue richieste di rete. Controllare che il progetto e il conteggio corrispondano alle aspettative e, se possibile, confrontarli con un conteggio indipendente nello stesso intervallo. Conservare una seconda copia privata del file verificato.
5. Se l'export o il controllo falliscono, conservare l'ultimo backup verificato. In caso di quota esaurita o problemi di rete, riprovare quando il servizio è disponibile. Il backup viene elaborato interamente in memoria. Usare un desktop se la collezione o le copertine incorporate producono un file troppo grande per il dispositivo.

La verifica controlla struttura, tipi, unicità degli ID, conteggio e SHA-256. L'impronta è calcolata sui dati escluso `integrita`, in JSON UTF-8 senza spazi con chiavi ordinate lessicograficamente in JavaScript e ordine degli array invariato. Il valore numerico `-0` conserva il segno. È un controllo contro il danneggiamento accidentale e la perdita di record nel file, senza firma o attestazione indipendente del contenuto presente a monte.

## Ripristino futuro e accesso amministrativo

Un futuro operatore autorizzato dovrà verificare file e destinazione, provare prima in emulatore o progetto isolato, confrontare ID e conteggi, quindi definire esplicitamente come trattare documenti già esistenti e riferimenti verso altri progetti. I campi tipizzati vanno ripristinati come valori Firestore con gli ID originali, preservando interi e Timestamp senza passare attraverso una conversione generica in valori JavaScript. I metadati di creazione e modifica sono informativi. Firestore assegnerà nuovi metadati di sistema ai documenti riscritti. Prima di un ripristino reale servono uno snapshot di sicurezza della destinazione e un'autorizzazione separata. Questa versione non offre importazione.

L'app attuale non implementa accesso amministrativo. Il punto d'integrazione per la fase successiva è la chiamata a `leggiBackupLibri`, che può ricevere un ID token Firebase. Occorreranno autenticazione, autorizzazione nelle regole Firestore e controllo dell'interfaccia. Nascondere il pulsante da solo non protegge l'accesso diretto. Le regole pubbliche segnalate consentirebbero letture e modifiche al di fuori dell'app. Il backup non rimedia a tale esposizione. In questa fase nessuna regola è stata modificata e nessun endpoint applicativo è stato introdotto.
