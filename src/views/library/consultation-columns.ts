/** Boundaries belong to this turn's slots, independent of which providers occupy them. */
export function columnHandles(grid: HTMLElement, cards: HTMLElement[]) {
  const splits = { 2: [0, 50, 100], 3: [0, 100 / 3, 200 / 3, 100] };
  const count = () => getComputedStyle(grid).getPropertyValue("--columns").trim() === "3" ? 3 : 2;
  const handles = cards.map(card => {
    const grip = document.createElement("div");
    grip.className = "column-handle";
    grip.tabIndex = 0;
    grip.setAttribute("role", "separator");
    grip.setAttribute("aria-orientation", "vertical");
    grip.title = "Déplacer pour ajuster les colonnes · Double-clic pour équilibrer";
    card.append(grip);
    const slot = () => Number(card.dataset.slot);
    function move(percent: number) {
      const n = count(), i = slot(), stops = splits[n];
      if (!i || i >= n) return;
      const min = Math.min(28000 / (grid.clientWidth || 1080), 100 / n);
      stops[i] = Math.max(stops[i-1]! + min, Math.min(stops[i+1]! - min, percent));
      apply(n);
    }
    let left = 0, width = 0, start = 0;
    grip.onpointerdown = event => {
      if (event.button !== 0) return;
      event.preventDefault();
      const bounds = grid.getBoundingClientRect();
      left = bounds.left;
      width = bounds.width;
      start = splits[count()][slot()]!;
      grip.setPointerCapture(event.pointerId);
      grid.classList.add("resizing");
    };
    grip.onpointermove = event => {
      if (width && grip.hasPointerCapture(event.pointerId)) move((event.clientX - left) * 100 / width);
    };
    grip.onpointercancel = () => move(start);
    grip.onlostpointercapture = () => { grid.classList.remove("resizing"); width = 0; };
    const reset = () => {
      const n = count();
      splits[n] = Array.from({length:n+1}, (_, i) => i * 100 / n);
      apply(n);
    };
    grip.ondblclick = reset;
    grip.onkeydown = event => {
      if (event.key === "Enter") reset();
      else if (event.key === "ArrowLeft" || event.key === "ArrowRight")
        move(splits[count()][slot()]! + (event.key === "ArrowLeft" ? -2 : 2));
      else return;
      event.preventDefault();
    };
    return grip;
  });
  function apply(n: 2 | 3) {
    const stops = splits[n];
    const tracks = stops.slice(1).map((right, i) => "minmax(0," + (right - stops[i]!) + "fr)");
    grid.style.setProperty("--tracks-" + n, tracks.join(" "));
    cards.forEach((card, j) => {
      const slot = Number(card.dataset.slot);
      if (!slot || slot >= n) return;
      handles[j]!.setAttribute("aria-valuenow", String(Math.round(stops[slot]!)));
      handles[j]!.setAttribute("aria-label", "Largeur entre les réponses " + slot + " et " + (slot + 1));
    });
  }
  return () => {
    // All turns are built before the reader is attached. Defer measuring to user interaction.
    apply(grid.isConnected ? count() : 2);
  };
}
