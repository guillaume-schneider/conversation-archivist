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
  // Tables (docs/composants.md, bf-table): each in a card that scrolls. A wide or long one
  // keeps its header and first column in view, and gets its tools under it: copy as Markdown, save as
  // CSV (« ; », for spreadsheets set to French), enlarge. Made here, at reading, for every
  // archive, old ones included: nothing of the capture changes.
  const tableDocument = (root as ShadowRoot).ownerDocument || document;
  const cellText = (cell: Element) => (cell.textContent ?? "").replace(/\s+/g, " ").trim();
  const rowsOf = (table: HTMLTableElement) => Array.from(table.rows, row => Array.from(row.cells, cellText));
  const markdownOf = (table: HTMLTableElement) => {
    const rows = rowsOf(table);
    if (!rows.length) return "";
    const line = (row: string[]) => "| " + row.map(value => value.replace(/\|/g, "\\|")).join(" | ") + " |";
    return [line(rows[0]!), line(rows[0]!.map(() => "---")), ...rows.slice(1).map(line)].join("\n");
  };
  const csvOf = (table: HTMLTableElement) => "\ufeff" + rowsOf(table)
    .map(row => row.map(value => /[";\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value).join(";"))
    .join("\r\n");
  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // A page opened from a file may not reach the clipboard API.
      const area = tableDocument.createElement("textarea");
      area.value = text;
      area.style.cssText = "position:fixed;opacity:0";
      tableDocument.body.append(area);
      area.select();
      const done = tableDocument.execCommand("copy");
      area.remove();
      return done;
    }
  };
  const glyph = (path: string) => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
  const tool = (label: string, path: string, title: string, act: (button: HTMLButtonElement) => void) => {
    const button = tableDocument.createElement("button");
    button.type = "button";
    button.title = title;
    button.innerHTML = glyph(path) + "<span></span>";
    button.querySelector("span")!.textContent = label;
    button.onclick = event => {
      event.stopPropagation();
      act(button);
    };
    return button;
  };
  const confirm = (button: HTMLButtonElement, label: string) => {
    const span = button.querySelector("span")!;
    const before = span.textContent;
    span.textContent = label;
    button.classList.add("bf-done");
    setTimeout(() => {
      span.textContent = before;
      button.classList.remove("bf-done");
    }, 1500);
  };
  const toolsFor = (table: HTMLTableElement) => {
    const tools = tableDocument.createElement("div");
    tools.className = "bf-table-tools";
    tools.append(
      tool("Copier", "M9 9h11v11H9zM5 15H4V4h11v1", "Copier le tableau en Markdown", button => {
        void copyText(markdownOf(table)).then(done => confirm(button, done ? "Copié" : "Échec"));
      }),
      tool("CSV", "M12 4v11m0 0-4-4m4 4 4-4M5 20h14", "Enregistrer le tableau en CSV", button => {
        const url = URL.createObjectURL(new Blob([csvOf(table)], { type: "text/csv;charset=utf-8" }));
        const link = tableDocument.createElement("a");
        link.href = url;
        link.download = "tableau.csv";
        tableDocument.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        confirm(button, "Enregistré");
      }),
      tool("Agrandir", "M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6", "Afficher le tableau en grand", () => {
        const enlarged = tableDocument.createElement("div");
        enlarged.className = "bf-table-enlarged dialog-extra";
        enlarged.append(table.cloneNode(true));
        enlarged.onclick = event => event.stopPropagation();
        dialog.append(enlarged);
        dialog.showModal();
      })
    );
    return tools;
  };
  const watch = typeof ResizeObserver === "function"
    ? new ResizeObserver(entries => {
      for (const { target } of entries) {
        if (target.scrollWidth > target.clientWidth + 1) widen(target.parentElement!);
      }
    })
    : undefined;
  function widen(wrap: HTMLElement) {
    if (wrap.classList.contains("bf-table-wide")) return;
    wrap.classList.add("bf-table-wide");
    wrap.append(toolsFor(wrap.querySelector("table")!));
  }
  for (const table of Array.from(root.querySelectorAll<HTMLTableElement>("article table"))) {
    if (table.closest(".bf-table, .bf-table-enlarged")) continue;
    const wrap = tableDocument.createElement("div");
    wrap.className = "bf-table";
    const scroll = tableDocument.createElement("div");
    scroll.className = "bf-table-scroll";
    table.replaceWith(wrap);
    scroll.append(table);
    wrap.append(scroll);
    const columns = Math.max(0, ...Array.from(table.rows, row => row.cells.length));
    if (columns > 4 || table.rows.length > 15) widen(wrap);
    else watch?.observe(scroll);
  }
  refresh();
}
