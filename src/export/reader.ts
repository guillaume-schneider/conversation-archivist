export const widthControls = `
  <label>Sommaire <input type="range" class="sidebar-width" min="14" max="40" value="20"> <span>20 %</span></label>
  <label>Conversation <input type="range" class="thread-width" min="50" max="100" value="100"> <span>100 %</span></label>`;

// Both functions are embedded in standalone HTML and must be self-contained.
export function activateWidths(controls: ParentNode, main?: HTMLElement) {
  for (const setting of ["sidebar-width", "thread-width"]) {
    const slider = controls.querySelector<HTMLInputElement>("." + setting)!;
    const key = "archivist.reader." + setting;
    const preview = () => {
      slider.nextElementSibling!.textContent = slider.value + " %";
      slider.setAttribute("aria-valuetext", slider.value + " %");
    };
    try {
      const saved = localStorage.getItem(key);
      if (saved && Number.isFinite(Number(saved))) slider.value = saved;
    } catch { /* Local HTML can run without storage access. */ }
    const apply = () => main?.style.setProperty("--" + setting, slider.value + "%");
    preview();
    apply();
    slider.oninput = preview;
    slider.onchange = () => {
      preview();
      apply();
      try { localStorage.setItem(key, slider.value); } catch {}
    };
  }
}

export function activateReader(root: Document | ShadowRoot) {
  const main = root.querySelector("main")!;
  const search = main.querySelector<HTMLInputElement>('input[type="search"]')!;
  const output = main.querySelector("output")!;
  const nav = main.querySelector("nav")!;
  const dialog = main.querySelector("dialog")!;
  const toggle = main.querySelector<HTMLButtonElement>(".toggle-summary")!;
  const sidebar = main.querySelector("aside")!;
  const setCollapsed = (collapsed: boolean) => {
    sidebar.hidden = collapsed;
    main.classList.toggle("collapsed", collapsed);
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.textContent = collapsed ? "Afficher le sommaire" : "Masquer le sommaire";
  };
  let collapsed = false;
  try { collapsed = localStorage.getItem("archivist.reader.collapsed") === "true"; } catch {}
  setCollapsed(collapsed);
  toggle.onclick = () => {
    setCollapsed(!sidebar.hidden);
    try { localStorage.setItem("archivist.reader.collapsed", String(sidebar.hidden)); } catch {}
  };
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = "image/*,.heic";
  picker.multiple = true;
  picker.hidden = true;
  main.append(picker);
  const notice = document.createElement("span");
  notice.setAttribute("role", "status");
  const localFiles = new Map<string, File>();
  const keyOf = (name: string) => name.normalize("NFC").trim().toLowerCase();
  const buttons = Array.from(main.querySelectorAll<HTMLButtonElement>("[data-local-image]"));
  const references = new Set(buttons.map(button => keyOf(button.dataset.localImage!)));
  const onlineLinks = Array.from(main.querySelectorAll<HTMLAnchorElement>("[data-online-image]"));
  for (const link of onlineLinks) {
    const name = link.dataset.onlineImage!;
    references.add(keyOf(name));
    link.onclick = event => {
      if (openFile(name)) event.preventDefault();
    };
  }
  const folder = main.querySelector<HTMLInputElement>(".image-folder")!;
  folder.parentElement!.hidden = !references.size;
  folder.onchange = () => {
    const found = new Map<string, File | null>();
    for (const file of Array.from(folder.files || [])) {
      const key = keyOf(file.name);
      if (references.has(key)) found.set(key, found.has(key) ? null : file);
    }
    let linked = 0;
    for (const [key, file] of found) {
      if (file) { localFiles.set(key, file); linked++; }
      else localFiles.delete(key);
    }
    for (const button of buttons) {
      button.title = localFiles.has(keyOf(button.dataset.localImage!)) ? "Ouvrir l’image locale" : "Choisir cette image sur votre appareil";
    }
    folder.parentElement!.after(notice);
    notice.textContent = linked + " image(s) reliée(s) pour cette lecture." +
      (found.size > linked ? " Plusieurs fichiers portent le même nom. Choisissez-les individuellement." : "");
    folder.value = "";
  };
  let requested = "";
  let temporaryUrl = "";
  function showImage(src: string, name: string) {
    const enlarged = new Image();
    enlarged.src = src;
    enlarged.alt = name;
    dialog.append(enlarged);
    dialog.showModal();
  }
  function openFile(name: string) {
    const file = localFiles.get(keyOf(name));
    if (!file) return false;
    temporaryUrl = URL.createObjectURL(file);
    showImage(temporaryUrl, name);
    return true;
  }
  picker.onchange = () => {
    for (const file of Array.from(picker.files || [])) localFiles.set(keyOf(file.name), file);
    notice.textContent = openFile(requested) ? "" : "Sélectionnez le fichier " + requested + ".";
    picker.value = "";
  };
  for (const button of buttons) {
    button.onclick = () => {
      requested = button.dataset.localImage!;
      if (openFile(requested)) return;
      button.after(notice);
      notice.textContent = "Sélectionnez " + requested + " sur votre appareil.";
      picker.click();
    };
  }
  for (const link of main.querySelectorAll<HTMLAnchorElement>('.image-references a[href^="data:image/"]')) {
    link.onclick = event => {
      event.preventDefault();
      showImage(link.href, link.textContent);
    };
  }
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
      showImage(image.src, image.alt);
    };
    image.onclick = zoom;
    image.onkeydown = event => {
      if (event.key === "Enter" || event.key === " ") zoom(event);
    };
  }
  dialog.onclick = () => dialog.close();
  dialog.onclose = () => {
    dialog.querySelector("img")?.remove();
    if (temporaryUrl) URL.revokeObjectURL(temporaryUrl);
    temporaryUrl = "";
  };
  refresh();
}
