/** Line length of the conversation: about 65 characters, 85, or all the room there is. */
export function widthPicker(labels: [string, string, string]) {
  const widthButtons = [
  ["narrow", labels[0], 6],
  ["normal", labels[1], 9],
  ["wide", labels[2], 13]
].map(([value, label, half]) => `<button type="button" role="radio" aria-checked="false" data-width="${value}" aria-label="${label}" title="Largeur ${String(label).toLowerCase()}"><svg viewBox="0 0 28 20" aria-hidden="true"><path d="M${14 - Number(half)} 6h${2 * Number(half)}M${14 - Number(half)} 10h${2 * Number(half)}M${14 - Number(half)} 14h${2 * Number(half) - 4}"/></svg></button>`).join("");

  return `<span class="reading-width" role="radiogroup" aria-label="Largeur de lecture">${widthButtons}</span>`;
}
export const readingWidths = widthPicker(["Étroite", "Normale", "Large"]);

export const readerSummary = `<aside class="reader-summary" id="reader-summary" aria-label="Navigation dans la conversation">
  <div class="resize-handle" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="reader-summary" aria-label="Largeur du sommaire" title="Tirer pour régler la largeur · double-clic : largeur par défaut" aria-valuemin="14" aria-valuemax="40" aria-valuenow="20"></div>
  <div class="summary-head">
    <span class="summary-title">Sommaire</span>
    <button class="open-search" aria-label="Rechercher dans les messages" title="Rechercher dans les messages"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg></button>
    <button class="toggle-summary" aria-controls="summary-body" aria-expanded="true" aria-label="Masquer le sommaire" title="Masquer le sommaire"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9 4.5v15"/><path class="chevron" d="m16 9.5-2.5 2.5 2.5 2.5"/></svg></button>
  </div>
  <div id="summary-body" class="summary-body">
  <input type="search" aria-label="Rechercher dans les messages" placeholder="Rechercher un message…">
  <div class="steps"><button class="prev" aria-label="Précédent">↑</button>
    <output></output><button class="next" aria-label="Suivant">↓</button></div>
  <nav aria-label="Questions"></nav>
  <div class="ends"><button class="first">Début</button><button class="last">Fin</button></div>
  </div>
</aside>`;
