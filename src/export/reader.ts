// This function is also embedded in the standalone HTML. Keep it independent of module scope.
export function activateReader(root: Document | ShadowRoot) {
  const main = root.querySelector("main")!;
  const search = main.querySelector("input")!;
  const output = main.querySelector("output")!;
  const nav = main.querySelector("nav")!;
  const dialog = main.querySelector("dialog")!;
  const articles = Array.from(main.querySelectorAll<HTMLElement>("article.message"));
  const text = articles.map(article => article.querySelector("section")!.textContent?.trim() || "Image ou fichier");
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const index = text.map(normalize);
  const questions = articles.filter(article => article.classList.contains("user"));
  let matches: HTMLElement[] = [];
  let current = -1;
  let active: HTMLElement | undefined;
  const previous = main.querySelector<HTMLButtonElement>(".prev")!;
  const next = main.querySelector<HTMLButtonElement>(".next")!;

  function select(position: number) {
    active?.classList.remove("selected");
    nav.children[current]?.removeAttribute("aria-current");
    current = position;
    active = matches[current];
    output.textContent = matches.length ? (current + 1) + " / " + matches.length : "Aucun résultat";
    if (!active) return;
    active.classList.add("selected");
    const link = nav.children[current] as HTMLElement;
    link.setAttribute("aria-current", "true");
    nav.scrollTop = link.offsetTop - nav.clientHeight / 2;
    active.scrollIntoView?.({ block: "start" });
  }

  function refresh() {
    const query = normalize(search.value.trim());
    matches = query ? articles.filter((_, i) => index[i]!.includes(query)) : questions.length ? questions : articles;
    nav.replaceChildren(...matches.map((article, i) => {
      const button = document.createElement("button");
      const label = article.querySelector("section")!.textContent?.trim() || "Image ou fichier";
      button.textContent = label.slice(0, 130);
      button.title = label.slice(0, 300);
      button.addEventListener("click", () => select(i));
      return button;
    }));
    previous.disabled = next.disabled = !matches.length;
    active?.classList.remove("selected");
    current = -1;
    const unit = questions.length ? "question" : "message";
    output.textContent = matches.length + " " + unit + (matches.length > 1 ? "s" : "");
    if (query) select(0);
  }
  previous.onclick = () => select(current <= 0 ? matches.length - 1 : current - 1);
  next.onclick = () => select((current + 1) % matches.length);
  search.oninput = refresh;
  search.onkeydown = event => {
    if (event.key === "Enter") (event.shiftKey ? previous : next).click();
  };
  main.querySelector(".first")!.addEventListener("click", () => main.scrollIntoView?.());
  main.querySelector(".last")!.addEventListener("click", () => articles.at(-1)?.scrollIntoView?.({ block: "end" }));
  for (const image of main.querySelectorAll<HTMLImageElement>("article img")) {
    image.loading = "lazy";
    image.tabIndex = 0;
    image.setAttribute("role", "button");
    image.setAttribute("aria-label", "Agrandir " + (image.alt || "l’image"));
    const zoom = (event: Event) => {
      event.preventDefault();
      const enlarged = new Image();
      enlarged.src = image.src;
      enlarged.alt = image.alt;
      dialog.append(enlarged);
      dialog.showModal();
    };
    image.onclick = zoom;
    image.onkeydown = event => {
      if (event.key === "Enter" || event.key === " ") zoom(event);
    };
  }
  dialog.onclick = () => dialog.close();
  dialog.onclose = () => dialog.querySelector("img")?.remove();
  refresh();
}
