const ordine = new Intl.Collator('it-IT', { sensitivity: 'base', numeric: true });
const normalizza = valore => valore.toLocaleLowerCase('it-IT').normalize('NFD').replace(/\p{M}/gu, '');

export function collegaSuggerimentiCopia(form, copie) {
    for (const contenitore of form.querySelectorAll('.campo-suggerimenti')) {
        const input = contenitore.querySelector('input');
        const lista = contenitore.querySelector('ul');
        let opzioni = [];
        let attiva = -1;

        function chiudi() {
            attiva = -1;
            lista.hidden = true;
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-activedescendant');
        }

        function seleziona(indice) {
            input.value = opzioni[indice];
            chiudi();
        }

        function mostra() {
            chiudi();
            const termine = normalizza(input.value.trim());
            const valori = new Map();
            for (const copia of copie()) {
                const valore = String(copia[input.name] ?? '').trim();
                const chiave = normalizza(valore);
                if (chiave && chiave.includes(termine) && !valori.has(chiave)) valori.set(chiave, valore);
            }
            opzioni = [...valori.values()].sort((a, b) =>
                Number(normalizza(b).startsWith(termine)) - Number(normalizza(a).startsWith(termine))
                || ordine.compare(a, b)).slice(0, 8);
            lista.replaceChildren(...opzioni.map((valore, indice) => {
                const voce = document.createElement('li');
                voce.id = lista.id + '-' + indice;
                voce.setAttribute('role', 'option');
                voce.setAttribute('aria-selected', 'false');
                voce.textContent = valore;
                voce.addEventListener('mousedown', evento => evento.preventDefault());
                voce.addEventListener('click', () => seleziona(indice));
                return voce;
            }));
            lista.hidden = opzioni.length === 0;
            input.setAttribute('aria-expanded', String(!lista.hidden));
        }

        input.addEventListener('focus', mostra);
        input.addEventListener('input', mostra);
        input.addEventListener('blur', chiudi);
        input.addEventListener('keydown', evento => {
            if (evento.key === 'Escape' && !lista.hidden) {
                evento.preventDefault();
                chiudi();
            } else if (evento.key === 'Enter' && !lista.hidden && attiva >= 0) {
                evento.preventDefault();
                seleziona(attiva);
            } else if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
                if (lista.hidden) mostra();
                if (lista.hidden) return;
                evento.preventDefault();
                const nuova = evento.key === 'ArrowDown' ? Math.min(attiva + 1, opzioni.length - 1)
                    : attiva < 0 ? opzioni.length - 1 : Math.max(0, attiva - 1);
                lista.children[attiva]?.setAttribute('aria-selected', 'false');
                attiva = nuova;
                const voce = lista.children[attiva];
                voce.setAttribute('aria-selected', 'true');
                input.setAttribute('aria-activedescendant', voce.id);
                voce.scrollIntoView({ block: 'nearest' });
            }
        });
    }
}
