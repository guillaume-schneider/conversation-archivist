// Embedded in standalone HTML: it must stay self-contained (no imports, no module scope).
export function activateReader(root: Document | ShadowRoot) {
  const main = root.querySelector("main")!;
  const search = main.querySelector<HTMLInputElement>('input[type="search"]')!;
  const output = main.querySelector("output")!;
  const nav = main.querySelector("nav")!;
  const dialog = main.querySelector("dialog")!;
  const toggle = main.querySelector<HTMLButtonElement>(".toggle-summary")!;
  const body = main.querySelector<HTMLElement>(".summary-body")!;
  // Folded, the summary is a narrow rail keeping its button, as in Gemini. The layout
  // changes once; the move is then played back with transforms and opacity only (FLIP),
  // which the compositor runs without laying the conversation out again on each frame.
  const sidebar = main.querySelector("aside")!;
  const head = main.querySelector<HTMLElement>(".summary-head")!;
  const thread = main.querySelector<HTMLElement>(".thread")!;
  let collapsed = false;
  let generation = 0;
  let running: Animation[] = [];
  const apply = () => {
    body.hidden = collapsed;
    main.classList.toggle("collapsed", collapsed);
  };
  const setCollapsed = (value: boolean, animate = true) => {
    collapsed = value;
    const current = ++generation;
    running.forEach(animation => animation.cancel());
    running = [];
    toggle.setAttribute("aria-expanded", String(!collapsed));
    const label = collapsed ? "Afficher le sommaire" : "Masquer le sommaire";
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
    const still = !animate || typeof sidebar.animate !== "function" ||
      (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (still) return apply();
    const ease = "cubic-bezier(.2, 0, 0, 1)";
    const play = (element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      const animation = element.animate(keyframes, options);
      running.push(animation);
      return animation;
    };
    const move = () => {
      const before = { aside: sidebar.getBoundingClientRect(), thread: thread.getBoundingClientRect() };
      apply();
      const after = { aside: sidebar.getBoundingClientRect(), thread: thread.getBoundingClientRect() };
      // The panel's background stretches from its former width; the conversation slides.
      play(sidebar, [{ transform: `scaleX(${before.aside.width / after.aside.width})` }, { transform: "none" }],
        { duration: 280, easing: ease, pseudoElement: "::before" });
      play(thread, [{ transform: `translateX(${before.thread.left - after.thread.left}px)` }, { transform: "none" }],
        { duration: 280, easing: ease });
      play(collapsed ? head : body, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: collapsed ? 180 : 120, easing: "ease", fill: "backwards" });
    };
    if (!collapsed) return move();
    // Folding: the contents fade out first, so that nothing is seen squeezed into the rail.
    play(body, [{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: "ease", fill: "forwards" });
    play(head.querySelector(".summary-title")!, [{ opacity: 1 }, { opacity: 0 }], { duration: 100, fill: "forwards" });
    // A timer rather than the fade's end: animations may be paused (tab in the background).
    setTimeout(() => {
      if (current !== generation) return;
      running.forEach(animation => animation.cancel());
      running = [];
      move();
    }, 100);
  };
  const remember = () => {
    try { localStorage.setItem("archivist.reader.collapsed", String(collapsed)); } catch {}
  };
  let saved = false;
  try { saved = localStorage.getItem("archivist.reader.collapsed") === "true"; } catch {}
  setCollapsed(saved, false);
  toggle.onclick = () => {
    setCollapsed(!collapsed);
    remember();
  };
  main.querySelector<HTMLButtonElement>(".open-search")!.onclick = () => {
    setCollapsed(false);
    remember();
    search.focus();
  };
  // Summary width: dragged from its right edge. While dragging only a guide line moves; the
  // page is laid out again once, on release. Narrower than 120 px, the summary folds.
  const handle = main.querySelector<HTMLElement>(".resize-handle")!;
  const store = (key: string, value: string) => {
    try { localStorage.setItem("archivist.reader." + key, value); } catch {}
  };
  const stored = (key: string) => {
    try { return localStorage.getItem("archivist.reader." + key); } catch { return null; }
  };
  const DEFAULT_WIDTH = 20;
  let sidebarWidth = Number(stored("sidebar-width")) || DEFAULT_WIDTH;
  const setWidth = (percent: number) => {
    sidebarWidth = Math.round(Math.min(40, Math.max(14, percent)));
    main.style.setProperty("--sidebar-width", sidebarWidth + "%");
    handle.setAttribute("aria-valuenow", String(sidebarWidth));
    handle.setAttribute("aria-valuetext", sidebarWidth + " % de la largeur");
    store("sidebar-width", String(sidebarWidth));
  };
  setWidth(sidebarWidth);
  const columnStart = () => {
    const box = main.getBoundingClientRect();
    const style = getComputedStyle(main);
    const left = box.left + parseFloat(style.paddingLeft);
    return { left, width: box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
  };
  handle.onpointerdown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    try { handle.setPointerCapture(event.pointerId); } catch { /* Not a live pointer. */ }
    const { left, width } = columnStart();
    const guide = document.createElement("div");
    guide.className = "resize-guide";
    main.append(guide);
    main.classList.add("resizing");
    let x = event.clientX;
    const place = () => { guide.style.transform = `translateX(${x}px)`; };
    place();
    handle.onpointermove = move => {
      x = Math.min(left + width * .4, Math.max(left, move.clientX));
      place();
      guide.classList.toggle("folds", x - left < 120);
    };
    handle.onpointerup = handle.onpointercancel = end => {
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
      guide.remove();
      main.classList.remove("resizing");
      if (end.type === "pointercancel") return;
      const size = x - left;
      if (size < 120) {
        if (!collapsed) { setCollapsed(true); remember(); }
        return;
      }
      setWidth(Math.max(180, size) / width * 100);
      if (collapsed) { setCollapsed(false); remember(); }
    };
  };
  handle.ondblclick = () => {
    setWidth(DEFAULT_WIDTH);
    if (collapsed) { setCollapsed(false); remember(); }
  };
  handle.onkeydown = event => {
    const step = { ArrowLeft: -2, ArrowRight: 2 }[event.key];
    if (event.key === "Home" || event.key === "End") setWidth(event.key === "Home" ? 14 : 40);
    else if (step) setWidth(sidebarWidth + step);
    else return;
    event.preventDefault();
    if (collapsed) { setCollapsed(false); remember(); }
  };

  // Line length of the conversation, chosen among three.
  const widthButtons = Array.from(main.querySelectorAll<HTMLButtonElement>(".reading-width button"));
  const setReading = (value: string) => {
    if (!widthButtons.some(button => button.dataset.width === value)) value = "normal";
    main.dataset.reading = value;
    for (const button of widthButtons) {
      const chosen = button.dataset.width === value;
      button.setAttribute("aria-checked", String(chosen));
      button.tabIndex = chosen ? 0 : -1;
    }
  };
  setReading(stored("reading-width") ?? "normal");
  widthButtons.forEach((button, position) => {
    button.onclick = () => {
      setReading(button.dataset.width!);
      store("reading-width", button.dataset.width!);
    };
    button.onkeydown = event => {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const next = widthButtons[(position + step + widthButtons.length) % widthButtons.length]!;
      next.focus();
      next.click();
    };
  });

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
