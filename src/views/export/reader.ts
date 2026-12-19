// Embedded in standalone HTML: it must stay self-contained (no imports, no module scope).
export function activateReader(root: Document | ShadowRoot, evaluate?: (source: string, state: Record<string, number>) => unknown) {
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
  const onlineLinks = Array.from(main.querySelectorAll<HTMLAnchorElement>("[data-online-image]"));
  for (const link of onlineLinks) {
    const name = link.dataset.onlineImage!;
    link.onclick = event => {
      if (openFile(name)) event.preventDefault();
    };
  }
  let requested = "";
  let temporaryUrl = "";
  function showImage(src: string, name: string, change?: () => void) {
    const enlarged = new Image();
    enlarged.src = src;
    enlarged.alt = name;
    dialog.append(enlarged);
    if (change) {
      // An image linked by hand to its name: the link can be undone.
      const other = document.createElement("button");
      other.className = "dialog-extra";
      other.textContent = "Ce n’est pas la bonne image";
      other.onclick = event => {
        event.stopPropagation();
        dialog.close();
        change();
      };
      dialog.append(other);
    }
    dialog.showModal();
  }

  // Gemini cites the images sent with a question by their file name (IMG_1234.png), a name
  // it shows nowhere next to them: the reader asks once which archived image it is, among
  // those sent with the question, and remembers the answer.
  const userImages = Array.from(main.querySelectorAll<HTMLImageElement>("article.user img"));
  const linksKey = "archivist.reader.image-links." + (main.querySelector<HTMLAnchorElement>(".meta a")?.href ?? document.title);
  let links: Record<string, number> = {};
  try { links = JSON.parse(localStorage.getItem(linksKey) || "{}") || {}; } catch {}
  const linked = (name: string) => {
    const position = links[keyOf(name)];
    return position === undefined ? undefined : userImages[position];
  };
  /** The images sent with the nearest question before this reply; all of them failing that. */
  const sentBefore = (element: Element) => {
    const article = element.closest("article");
    const all = Array.from(main.querySelectorAll<HTMLElement>("article.message"));
    for (let i = all.indexOf(article as HTMLElement) - 1; i >= 0; i--) {
      const images = Array.from(all[i]!.querySelectorAll<HTMLImageElement>(":scope.user img"));
      if (images.length) return images;
    }
    return userImages;
  };
  function choose(button: HTMLElement, name: string, everything = false) {
    const nearby = sentBefore(button);
    const shown = everything ? userImages : nearby;
    const panel = document.createElement("div");
    panel.className = "image-choice dialog-extra";
    panel.onclick = event => event.stopPropagation();
    const intro = document.createElement("p");
    intro.textContent = shown.length
      ? "Gemini ne donne pas le nom des images envoyées. Laquelle est " + name + " ?"
      : "Aucune image envoyée n’a été archivée avec cette conversation.";
    const grid = document.createElement("div");
    grid.className = "image-choice-grid";
    for (const image of shown) {
      const pick = document.createElement("button");
      pick.type = "button";
      pick.setAttribute("aria-label", "Relier " + name + " à cette image");
      const thumbnail = new Image();
      thumbnail.src = image.src;
      thumbnail.alt = "";
      pick.append(thumbnail);
      pick.onclick = () => {
        links[keyOf(name)] = userImages.indexOf(image);
        try { localStorage.setItem(linksKey, JSON.stringify(links)); } catch {}
        markLinked();
        dialog.close();
        showImage(image.src, name, () => choose(button, name));
      };
      grid.append(pick);
    }
    const actions = document.createElement("div");
    actions.className = "image-choice-actions";
    if (!everything && nearby !== userImages && userImages.length > nearby.length) {
      const more = document.createElement("button");
      more.type = "button";
      more.textContent = "Voir toutes les images envoyées (" + userImages.length + ")";
      more.onclick = () => {
        dialog.close();
        choose(button, name, true);
      };
      actions.append(more);
    }
    const device = document.createElement("button");
    device.type = "button";
    device.textContent = "Choisir sur l’appareil…";
    device.onclick = () => {
      dialog.close();
      requested = name;
      button.after(notice);
      notice.textContent = "Sélectionnez " + name + " sur votre appareil.";
      picker.click();
    };
    actions.append(device);
    panel.append(intro, grid, actions);
    dialog.append(panel);
    dialog.showModal();
  }
  function markLinked() {
    for (const button of buttons) {
      const known = Boolean(linked(button.dataset.localImage!));
      button.classList.toggle("linked", known);
      button.title = known ? "Voir l’image" : localFiles.has(keyOf(button.dataset.localImage!)) ? "Ouvrir l’image locale" : "Choisir l’image parmi celles envoyées";
    }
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
      const name = button.dataset.localImage!;
      requested = name;
      const image = linked(name);
      if (image) return showImage(image.src, name, () => choose(button, name));
      if (openFile(name)) return;
      choose(button, name);
    };
  }
  markLinked();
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
      // Its blocks one after the other, a space between them (a title, then its paragraph).
      const text = article.querySelector("section")!.cloneNode(true) as Element;
      for (const block of Array.from(text.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, td, th, pre, br"))) block.after(" ");
      const label = (text.textContent ?? "").replace(/\s+/g, " ").trim() || "Image ou fichier";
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
  for (const image of main.querySelectorAll<HTMLImageElement>("article img:not(.bf-favicon)")) {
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
    dialog.querySelector(":scope > img")?.remove();
    dialog.querySelectorAll(".dialog-extra").forEach(element => element.remove());
    if (temporaryUrl) URL.revokeObjectURL(temporaryUrl);
    temporaryUrl = "";
  };
  // ChatGPT simulators archived with their formulas: their sliders move again, and the texts
  // showing a formula's result follow. The formulas are read by evaluate, never run.
  if (evaluate) {
    for (const scope of Array.from(root.querySelectorAll<HTMLElement>(".bf-live[data-bf-state]"))) {
      let state: Record<string, number>;
      try { state = JSON.parse(scope.dataset.bfState || "{}"); } catch { continue; }
      const update = () => {
        for (const target of Array.from(scope.querySelectorAll<HTMLElement>("[data-bf-expr]"))) {
          const value = evaluate(target.dataset.bfExpr || "", state);
          if (value !== undefined) target.textContent = String(value);
        }
      };
      for (const meter of Array.from(scope.querySelectorAll<HTMLMeterElement>("meter[data-bf-var]"))) {
        const name = meter.dataset.bfVar || "";
        if (!(name in state)) continue;
        const input = (scope.ownerDocument || document).createElement("input");
        input.type = "range";
        input.className = "bf-range";
        input.min = String(meter.min);
        input.max = String(meter.max);
        input.step = meter.dataset.bfStep || "1";
        input.value = String(state[name]);
        // Its label is in the row just above it, as ChatGPT lays it out.
        input.setAttribute("aria-label", meter.previousElementSibling?.querySelector(".bf-label")?.textContent?.trim() || name);
        input.oninput = () => {
          state[name] = Number(input.value);
          update();
        };
        meter.replaceWith(input);
      }
    }
  }
  // A ChatGPT source pill shows the sources it stands for in a card, when pointed at or
  // focused, as ChatGPT does: each with its site, its title and, when given, its date.
  const page = (root as ShadowRoot).ownerDocument || document;
  for (const link of Array.from(root.querySelectorAll<HTMLElement>("[data-bf-cites]"))) {
    let sources: Array<Record<string, string>>;
    try { sources = JSON.parse(link.dataset.bfCites || "[]"); } catch { continue; }
    if (!Array.isArray(sources)) continue;
    const list = page.createElement("span");
    list.className = "bf-cite-list";
    for (const source of sources) {
      // A source without an address (a file the conversation cites) is shown, not linked.
      const url = /^https?:\/\//.test(source?.url || "") ? source.url! : "";
      if (!url && !source?.title) continue;
      const item = page.createElement(url ? "a" : "span");
      item.className = "bf-cite-source";
      if (item instanceof HTMLAnchorElement) {
        item.href = url;
        item.target = "_blank";
        item.rel = "noopener noreferrer";
      }
      const site = page.createElement("span");
      site.className = "bf-cite-site";
      if (/^data:image\//.test(source.icon || "")) {
        const icon = page.createElement("img");
        icon.className = "bf-favicon";
        icon.src = source.icon!;
        icon.alt = "";
        site.append(icon);
      }
      const siteName = source.label || (url ? new URL(url).hostname.replace(/^www\./, "") : "");
      if (siteName) {
        site.append(siteName);
        item.append(site);
      }
      for (const [field, name] of [["title", "bf-cite-title"], ["date", "bf-cite-date"]]) {
        if (!source[field!]) continue;
        const text = page.createElement("span");
        text.className = name!;
        text.textContent = source[field!]!;
        item.append(text);
      }
      list.append(item);
    }
    if (!list.childElementCount) continue;
    const card = page.createElement("span");
    card.className = "bf-cite-card";
    card.setAttribute("role", "tooltip");
    card.append(list);
    const wrap = page.createElement("span");
    wrap.className = "bf-cite";
    link.replaceWith(wrap);
    wrap.append(link, card);
    // A pill that is no link can still be reached from the keyboard, to open its card.
    if (!(link instanceof HTMLAnchorElement)) link.tabIndex = 0;
    // Near the right edge, the card opens towards the left. Not shown yet (it appears after a
    // pause), it is measured by the room it may take.
    wrap.addEventListener("mouseenter", () => {
      const width = page.defaultView?.innerWidth ?? Infinity;
      card.classList.toggle("bf-cite-end", wrap.getBoundingClientRect().left + Math.min(400, width * .86) > width - 8);
    });
  }
  // Tables (docs/composants.md, bf-table): each in a box that scrolls. A wide or long one
  // keeps its header and first column in view. Made here, at reading, for every archive, old
  // ones included: nothing of the capture changes.
  const page2 = (root as ShadowRoot).ownerDocument || document;
  const watch = typeof ResizeObserver === "function"
    ? new ResizeObserver(entries => {
      for (const { target } of entries) {
        if (target.scrollWidth > target.clientWidth + 1) target.parentElement!.classList.add("bf-table-wide");
      }
    })
    : undefined;
  for (const table of Array.from(root.querySelectorAll<HTMLTableElement>("article table"))) {
    if (table.closest(".bf-table, .bf-table-enlarged")) continue;
    const wrap = page2.createElement("div");
    wrap.className = "bf-table";
    const scroll = page2.createElement("div");
    scroll.className = "bf-table-scroll";
    table.replaceWith(wrap);
    scroll.append(table);
    wrap.append(scroll);
    const columns = Math.max(0, ...Array.from(table.rows, row => row.cells.length));
    if (columns > 4 || table.rows.length > 15) wrap.classList.add("bf-table-wide");
    else watch?.observe(scroll);
  }

  // Block tools (docs/composants.md, bf-block-tools): over a paragraph, a list, a quote, a
  // piece of code or a table of a message, a few actions appear in the margin. Copy keeps the
  // formatting (HTML, with plain text beside it: a table pastes as cells in a spreadsheet);
  // a table also copies as Markdown, saves as CSV (« ; », for spreadsheets set to French) and
  // enlarges. Where the page keeps brins (the Archives page sets its hooks on root before the
  // reader is activated: bfKeepBlock, bfKeepMessage, bfMarkdown), « Retenir » keeps the whole
  // block.
  const BLOCKS = "p, ul, ol, blockquote, pre, .bf-table, h1, h2, h3, h4, h5, h6";
  const INSIDE = "p, li, blockquote, pre, .bf-table, .bf-box, .bf-card, .bf-grid, .bf-row, details, .bf-block-tools";
  const hooks = root as unknown as {
    bfKeepBlock?: (block: Element) => void;
    bfKeepMessage?: (article: HTMLElement, button: HTMLElement) => void;
    bfMarkdown?: (section: Element) => string;
  };
  const keepHook = () => hooks.bfKeepBlock;
  const cellText = (cell: Element) => (cell.textContent ?? "").replace(/\s+/g, " ").trim();
  const rowsOf = (table: HTMLTableElement) => Array.from(table.rows, row => Array.from(row.cells, cellText));
  const markdownOf = (table: HTMLTableElement) => {
    const rows = rowsOf(table);
    if (!rows.length) return "";
    const line = (row: string[]) => "| " + row.map(value => value.replace(/\|/g, "\\|")).join(" | ") + " |";
    return [line(rows[0]!), line(rows[0]!.map(() => "---")), ...rows.slice(1).map(line)].join("\n");
  };
  const delimited = (table: HTMLTableElement, separator: string) => rowsOf(table)
    .map(row => row.map(value => value.includes(separator) || /["\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value).join(separator))
    .join("\r\n");
  /** What a block holds, for others: its parts the reader added (cards, marks' buttons) left out. */
  const cleanCopy = (block: Element) => {
    const copy = block.cloneNode(true) as Element;
    copy.querySelectorAll(".bf-cite-card, .bf-block-tools, button, .brin-marker").forEach(extra => extra.remove());
    copy.querySelectorAll("mark.brin").forEach(mark => mark.replaceWith(...Array.from(mark.childNodes)));
    copy.querySelectorAll("img").forEach(image => { if (image.getAttribute("src")?.startsWith("blob:")) image.remove(); });
    return copy;
  };
  const plainOf = (block: Element): string => {
    if (block.matches(".bf-table")) return delimited(block.querySelector("table")!, "\t");
    if (block.matches("ul, ol")) {
      return Array.from(block.children, (item, n) => (block.matches("ol") ? (n + 1) + ". " : "• ") + (cleanCopy(item).textContent ?? "").replace(/\s+/g, " ").trim()).join("\n");
    }
    return block.matches("pre") ? (cleanCopy(block).textContent ?? "") : (cleanCopy(block).textContent ?? "").replace(/\s+/g, " ").trim();
  };
  const htmlOf = (block: Element) => {
    const copy = cleanCopy(block);
    return copy.matches(".bf-table") ? copy.querySelector("table")!.outerHTML : copy.outerHTML;
  };
  const copyText = async (plain: string, html?: string) => {
    try {
      if (html && typeof ClipboardItem === "function" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({
          "text/plain": new Blob([plain], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" })
        })]);
      } else {
        await navigator.clipboard.writeText(plain);
      }
      return true;
    } catch {
      // A page opened from a file may not reach the clipboard API.
      const area = page2.createElement("textarea");
      area.value = plain;
      area.style.cssText = "position:fixed;opacity:0";
      page2.body.append(area);
      area.select();
      const done = page2.execCommand("copy");
      area.remove();
      return done;
    }
  };
  const ICONS: Record<string, string> = {
    copy: "M9 9h11v11H9zM5 15H4V4h11v1",
    markdown: "M3 6h18v12H3zM6 15V9l3 3 3-3v6M15 12l2 3 2-3M17 9v6",
    csv: "M12 4v11m0 0-4-4m4 4 4-4M5 20h14",
    enlarge: "M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6",
    keep: "M6 4h12v16l-6-4-6 4z",
    source: "M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14",
    done: "M5 12l5 5 9-11"
  };
  const svg = (name: string) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICONS[name] + '"/></svg>';
  const tools = page2.createElement("div");
  tools.className = "bf-block-tools";
  tools.setAttribute("role", "toolbar");
  tools.hidden = true;
  let pointed: Element | undefined;
  let hideTimer = 0;
  const action = (icon: string, label: string, act: (button: HTMLButtonElement) => Promise<boolean | void> | boolean | void) => {
    const button = page2.createElement("button");
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = svg(icon);
    // Pressed without taking the focus: a selection made before stays (« Retenir » keeps it).
    button.addEventListener("pointerdown", event => event.preventDefault());
    button.onclick = event => {
      event.stopPropagation();
      void Promise.resolve(act(button)).then(done => {
        if (done === false) return;
        button.innerHTML = svg("done");
        button.classList.add("bf-done");
        setTimeout(() => {
          button.innerHTML = svg(icon);
          button.classList.remove("bf-done");
        }, 1400);
      });
    };
    return button;
  };
  const actionsFor = (block: Element) => {
    const list: HTMLButtonElement[] = [];
    const table = block.matches(".bf-table") ? block.querySelector("table") : null;
    list.push(action("copy", table ? "Copier le tableau (Word, tableur)" : block.matches("pre") ? "Copier le code" : "Copier", () => copyText(plainOf(block), block.matches("pre") ? undefined : htmlOf(block))));
    if (table) {
      list.push(action("markdown", "Copier en Markdown", () => copyText(markdownOf(table))));
      list.push(action("csv", "Enregistrer en CSV", () => {
        const url = URL.createObjectURL(new Blob(["\ufeff" + delimited(table, ";")], { type: "text/csv;charset=utf-8" }));
        const link = page2.createElement("a");
        link.href = url;
        link.download = "tableau.csv";
        page2.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }));
      if (block.matches(".bf-table-wide")) {
        list.push(action("enlarge", "Afficher en grand", () => {
          const enlarged = page2.createElement("div");
          enlarged.className = "bf-table-enlarged dialog-extra";
          enlarged.append(table.cloneNode(true));
          enlarged.onclick = event => event.stopPropagation();
          dialog.append(enlarged);
          dialog.showModal();
          return false;
        }));
      }
    }
    const keepBlock = keepHook();
    if (keepBlock && !block.matches("pre")) list.push(action("keep", "Retenir ce passage", () => keepBlock(block)));
    return list;
  };
  const show = (block: Element) => {
    clearTimeout(hideTimer);
    if (pointed === block && !tools.hidden) return;
    const article = block.closest("article");
    if (!article) return;
    pointed = block;
    tools.replaceChildren(...actionsFor(block));
    article.append(tools);
    tools.hidden = false;
    // In the margin, left of the block, beside its first line; over its top right corner when
    // the margin is too narrow (a narrow window, the widest reading).
    const box = block.getBoundingClientRect();
    const home = article.getBoundingClientRect();
    const column = (article.closest(".thread")?.parentElement ?? article).getBoundingClientRect();
    const first = Math.min(box.height, parseFloat(getComputedStyle(block).lineHeight) || 24);
    const width = tools.offsetWidth || 30;
    // Outside the bubble a question is shown in, never over its text.
    const edge = article.classList.contains("user") ? home.left : box.left;
    const roomy = edge - column.left > width + 10;
    tools.classList.toggle("bf-block-tools-over", !roomy);
    tools.style.top = (box.top - home.top + (roomy ? Math.max(0, (first - 28) / 2) : 0)) + "px";
    tools.style.left = (roomy ? edge - home.left - width - 6 : box.right - home.left - tools.offsetWidth) + "px";
  };
  const hide = () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      tools.hidden = true;
      pointed = undefined;
    }, 250) as unknown as number;
  };
  const blockOf = (target: EventTarget | null): Element | undefined => {
    let element = (target as Element | null)?.closest?.(BLOCKS) ?? null;
    // The outermost block of a message's text: a paragraph inside a list item goes with its list.
    while (element) {
      const outer: Element | null = element.parentElement?.closest(INSIDE) ?? null;
      if (!outer || outer.matches(".bf-block-tools")) break;
      element = outer.closest(BLOCKS);
      if (!element) return undefined;
    }
    return element && element.closest("article > section, article section") && (element.textContent ?? "").trim() ? element : undefined;
  };
  root.addEventListener("mouseover", event => {
    if (tools.contains(event.target as Node)) return clearTimeout(hideTimer);
    const block = blockOf(event.target);
    if (block) show(block);
    else if (!tools.hidden) hide();
  });
  root.addEventListener("mouseout", event => {
    const to = (event as MouseEvent).relatedTarget as Node | null;
    if (!to || !(pointed?.contains(to) || tools.contains(to))) hide();
  });

  // Message tools (bf-message-tools): under each reply, as the sites show them, and under each
  // question when pointed at. Copy takes the whole message, its formatting kept; where the page
  // gives Markdown (bfMarkdown), as Markdown too; where it keeps brins, « Retenir » keeps the
  // passage selected in it, or offers the whole message.
  const messageText = (section: Element) => Array.from(section.children, child => {
    if (child.matches(".bf-block-tools")) return "";
    if (child.matches(BLOCKS)) return plainOf(child);
    return (cleanCopy(child).textContent ?? "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  }).filter(Boolean).join("\n\n");
  for (const article of Array.from(root.querySelectorAll<HTMLElement>("article"))) {
    const section = article.querySelector(":scope > section");
    if (!section || !(section.textContent ?? "").trim() || article.querySelector(":scope > .bf-message-tools")) continue;
    const question = article.classList.contains("user");
    const row = page2.createElement("div");
    row.className = "bf-message-tools";
    row.setAttribute("role", "toolbar");
    row.setAttribute("aria-label", question ? "Actions de la question" : "Actions de la réponse");
    // A question written in Markdown, shown formatted: its copies are the text typed.
    const typedBox = section.querySelector<HTMLElement>(":scope > .bf-typed[data-typed]");
    const typed = typedBox?.dataset.typed;
    row.append(action("copy", question ? "Copier la question" : "Copier la réponse", () => typed !== undefined
      ? copyText(typed) : copyText(messageText(section), cleanCopy(section).innerHTML)));
    if (typed !== undefined) row.append(action("markdown", "Copier en Markdown", () => copyText(typed)));
    else if (hooks.bfMarkdown) {
      const markdown = hooks.bfMarkdown;
      row.append(action("markdown", "Copier en Markdown", () => copyText(markdown(cleanCopy(section)))));
    }
    if (typedBox && typed !== undefined) {
      // As typed, or formatted: one shown at a time, so that a selection or a search finds one.
      let formatted: DocumentFragment | undefined;
      const toggle = action("source", "Afficher le texte d'origine", button => {
        const raw = !formatted;
        if (raw) {
          formatted = page2.createDocumentFragment();
          formatted.append(...Array.from(typedBox.childNodes));
          typedBox.textContent = typed;
        } else {
          typedBox.replaceChildren(formatted!);
          formatted = undefined;
        }
        typedBox.classList.toggle("bf-typed-raw", raw);
        const label = raw ? "Afficher mis en forme" : "Afficher le texte d'origine";
        button.title = label;
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", String(raw));
        return false;
      });
      toggle.setAttribute("aria-pressed", "false");
      row.append(toggle);
    }
    if (hooks.bfKeepMessage) {
      const keepMessage = hooks.bfKeepMessage;
      row.append(action("keep", "Retenir (la sélection, ou le message entier)", button => {
        keepMessage(article, button);
        return false;
      }));
    }
    section.after(row);
  }
  refresh();
}
