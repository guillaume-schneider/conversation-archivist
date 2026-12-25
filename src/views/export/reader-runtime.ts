/** Embedded in standalone HTML. Keep all runtime dependencies inside this function. */
export function readerControls(main: HTMLElement, thread: HTMLElement, viewport?: HTMLElement) {
  const toggle = main.querySelector<HTMLButtonElement>(".toggle-summary")!;
  const body = main.querySelector<HTMLElement>(".summary-body")!;
  // Folded, the summary is a narrow rail keeping its button, as in Gemini. The layout
  // changes once; the move is then played back with transforms and opacity only (FLIP),
  // which the compositor runs without laying the conversation out again on each frame.
  const sidebar = main.querySelector("aside")!;
  const head = main.querySelector<HTMLElement>(".summary-head")!;
  const search = sidebar.querySelector("input")!;
  const mobile = () => !!viewport && window.innerWidth <= 780;
  const external = main.querySelector<HTMLButtonElement>("[data-summary]");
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
    external?.setAttribute("aria-expanded", String(!collapsed));
    toggle.setAttribute("aria-expanded", String(!collapsed));
    const label = collapsed ? "Afficher le sommaire" : "Masquer le sommaire";
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
    const still = !animate || typeof sidebar.animate !== "function" ||
      (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (still) return apply();
    const ease = "cubic-bezier(.22, 1, .36, 1)";
    const play = (element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      const animation = element.animate(keyframes, options);
      running.push(animation);
      return animation;
    };
    if (mobile()) {
      apply();
      if (!collapsed) play(sidebar, [{ transform: "translateX(-100%)" }, { transform: "none" }], { duration: 260, easing: ease });
      return;
    }
    const move = () => {
      const before = { aside: sidebar.getBoundingClientRect(), thread: thread.getBoundingClientRect() };
      apply();
      const after = { aside: sidebar.getBoundingClientRect(), thread: thread.getBoundingClientRect() };
      if (!after.aside.width || !before.aside.width) return;
      // The panel's background stretches smoothly from its former width; the conversation glides.
      play(sidebar, [{ transform: `scaleX(${before.aside.width / after.aside.width})` }, { transform: "none" }],
        { duration: 260, easing: ease, pseudoElement: "::before" });
      play(thread, [{ transform: `translateX(${before.thread.left - after.thread.left}px)` }, { transform: "none" }],
        { duration: 260, easing: ease });
      play(collapsed ? head : body, [
        { opacity: 0, transform: collapsed ? "none" : "translateX(-6px)" },
        { opacity: 1, transform: "none" }
      ], { duration: 190, delay: collapsed ? 150 : 90, easing: ease, fill: "backwards" });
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
    if (mobile()) return;
    try { localStorage.setItem("archivist.reader.collapsed", String(collapsed)); } catch {}
  };
  let saved = false;
  try { saved = localStorage.getItem("archivist.reader.collapsed") === "true"; } catch {}
  setCollapsed(mobile() || saved, false);
  toggle.onclick = () => {
    setCollapsed(!collapsed);
    remember();
  };
  if (external) external.onclick = toggle.onclick;
  main.querySelector<HTMLButtonElement>(".open-search")!.onclick = () => {
    setCollapsed(false);
    remember();
    search.focus();
  };
  // Summary width: dragged live from its right edge at 60fps via rAF; double-click and keyboard
  // changes animate smoothly with FLIP. Narrower than 120 px, the summary previews folding and collapses.
  const handle = main.querySelector<HTMLElement>(".resize-handle")!;
  const store = (key: string, value: string) => {
    try { localStorage.setItem("archivist.reader." + key, value); } catch {}
  };
  const stored = (key: string) => {
    try { return localStorage.getItem("archivist.reader." + key); } catch { return null; }
  };
  const DEFAULT_WIDTH = 20;
  let sidebarWidth = Number(stored("sidebar-width")) || DEFAULT_WIDTH;
  const setWidth = (percent: number, persist = true) => {
    const clamped = Math.min(40, Math.max(14, percent));
    sidebarWidth = persist ? Math.round(clamped) : clamped;
    main.style.setProperty("--sidebar-width", (persist ? sidebarWidth : Number(clamped.toFixed(2))) + "%");
    handle.setAttribute("aria-valuenow", String(Math.round(sidebarWidth)));
    handle.setAttribute("aria-valuetext", Math.round(sidebarWidth) + " % de la largeur");
    if (persist) store("sidebar-width", String(sidebarWidth));
  };
  const animateWidth = (percent: number) => {
    const reduced = typeof sidebar.animate !== "function" ||
      (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (reduced || collapsed) {
      setWidth(percent, true);
      if (collapsed) { setCollapsed(false); remember(); }
      return;
    }
    const before = { aside: sidebar.getBoundingClientRect(), thread: thread.getBoundingClientRect() };
    setWidth(percent, true);
    const after = { aside: sidebar.getBoundingClientRect(), thread: thread.getBoundingClientRect() };
    if (!before.aside.width || !after.aside.width) return;
    const ease = "cubic-bezier(.22, 1, .36, 1)";
    sidebar.animate([{ transform: `scaleX(${before.aside.width / after.aside.width})` }, { transform: "none" }],
      { duration: 240, easing: ease, pseudoElement: "::before" });
    thread.animate([{ transform: `translateX(${before.thread.left - after.thread.left}px)` }, { transform: "none" }],
      { duration: 240, easing: ease });
  };
  setWidth(sidebarWidth);
  const columnStart = () => {
    const box = main.getBoundingClientRect();
    const style = getComputedStyle(main);
    const left = box.left + (parseFloat(style.paddingLeft) || 0) + (parseFloat(getComputedStyle(sidebar).marginLeft) || 0);
    return { left, width: box.width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0) };
  };
  handle.onpointerdown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    try { handle.setPointerCapture(event.pointerId); } catch { /* Not a live pointer. */ }
    const { left, width } = columnStart();
    const initialWidth = sidebarWidth;
    main.classList.add("resizing");
    handle.classList.add("dragging");
    let x = event.clientX;
    let rafId = 0;
    const applyLive = () => {
      rafId = 0;
      if (!width) return;
      const size = x - left;
      const folds = size < 120;
      sidebar.classList.toggle("will-fold", folds);
      if (!folds) {
        if (collapsed) { setCollapsed(false, false); }
        setWidth(Math.max(180, size) / width * 100, false);
      }
    };
    handle.onpointermove = move => {
      x = Math.min(left + width * .4, Math.max(left, move.clientX));
      if (typeof requestAnimationFrame === "function") {
        if (!rafId) rafId = requestAnimationFrame(applyLive);
      } else {
        applyLive();
      }
    };
    handle.onpointerup = handle.onpointercancel = end => {
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
      if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
      sidebar.classList.remove("will-fold");
      main.classList.remove("resizing");
      handle.classList.remove("dragging");
      if (end.type === "pointercancel") {
        animateWidth(initialWidth);
        return;
      }
      if (!width) return;
      const size = x - left;
      if (size < 120) {
        if (!collapsed) { setCollapsed(true); remember(); }
        return;
      }
      setWidth(Math.max(180, size) / width * 100, true);
      if (collapsed) { setCollapsed(false); remember(); }
    };
  };
  handle.ondblclick = () => animateWidth(DEFAULT_WIDTH);
  handle.onkeydown = event => {
    const step = { ArrowLeft: -2, ArrowRight: 2 }[event.key];
    if (event.key === "Home" || event.key === "End") animateWidth(event.key === "Home" ? 14 : 40);
    else if (step) animateWidth(sidebarWidth + step);
    else return;
    event.preventDefault();
  };

  // Line length of the conversation, chosen among three.
  function bindWidths(defaultWidth = "normal", preference = "reading-width") {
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
    setReading(main.dataset.reading ?? stored(preference) ?? defaultWidth);
    widthButtons.forEach((button, position) => {
      button.onclick = () => {
        setReading(button.dataset.width!);
        store(preference, button.dataset.width!);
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
  }

  type Entry = {
    node: HTMLElement;
    question: boolean;
    text: string;
    label?: string;
    reveal?: (query: string, normalize: (value: string) => string) => void;
  };
  const nav = sidebar.querySelector("nav")!;
  const output = sidebar.querySelector("output")!;
  const previous = sidebar.querySelector<HTMLButtonElement>(".prev")!;
  const next = sidebar.querySelector<HTMLButtonElement>(".next")!;
  const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  let entries: Entry[] = [];
  let index: string[] = [];
  let matches: Entry[] = [];
  let active: Entry | undefined;
  let current = -1;

  function select(position: number, navigate = true) {
    active?.node.classList.remove("selected");
    nav.children[current]?.removeAttribute("aria-current");
    current = position;
    active = matches[position];
    output.textContent = matches.length ? (current + 1) + " / " + matches.length : "Aucun résultat";
    if (!active) return;
    const link = nav.children[current] as HTMLElement;
    link.setAttribute("aria-current", "true");
    if (link.offsetTop < nav.scrollTop || link.offsetTop + link.offsetHeight > nav.scrollTop + nav.clientHeight)
      nav.scrollTop = link.offsetTop - nav.clientHeight / 2;
    if (!navigate) return;
    active.node.classList.add("selected");
    const query = normalize(search.value.trim());
    if (query) active.reveal?.(query, normalize);
    if (viewport) viewport.scrollTop += active.node.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 16;
    else active.node.scrollIntoView?.({ block: "start" });
    if (mobile()) setCollapsed(true, false);
  }

  function filter() {
    const query = normalize(search.value.trim());
    const questions = entries.filter(entry => entry.question);
    matches = query ? entries.filter((_, i) => index[i]!.includes(query)) : questions.length ? questions : entries;
    nav.replaceChildren(...matches.map((entry, i) => {
      const button = document.createElement("button");
      button.type = "button";
      if (!entry.label) {
        const text = entry.node.querySelector("section")!.cloneNode(true) as Element;
        for (const block of text.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, td, th, pre, br")) block.after(" ");
        entry.label = text.textContent || "Image ou fichier";
      }
      const label = entry.label.replace(/\s+/g, " ").trim() || "Image ou fichier";
      button.textContent = label.slice(0, 130);
      button.title = label.slice(0, 300);
      button.onclick = () => select(i);
      return button;
    }));
    previous.disabled = next.disabled = !matches.length;
    const prior = active?.node;
    active?.node.classList.remove("selected");
    active = undefined;
    current = -1;
    const unit = questions.length ? "question" : "message";
    output.textContent = matches.length + " " + unit + (matches.length > 1 ? "s" : "");
    if (viewport) select(Math.max(0, matches.findIndex(entry => entry.node === prior)), false);
    else if (query) select(0);
  }
  previous.onclick = () => select(current <= 0 ? matches.length - 1 : current - 1);
  next.onclick = () => select((current + 1) % matches.length);
  search.oninput = filter;
  search.onkeydown = event => {
    if (event.key !== "Enter") return;
    if (viewport && !event.shiftKey && !active?.node.classList.contains("selected")) select(current);
    else (event.shiftKey ? previous : next).click();
  };
  sidebar.querySelector(".first")!.addEventListener("click", () => {
    if (!viewport) return main.scrollIntoView?.();
    viewport.scrollTop = 0;
    if (mobile()) setCollapsed(true, false);
  });
  sidebar.querySelector(".last")!.addEventListener("click", () => {
    if (!viewport) return entries.at(-1)?.node.scrollIntoView?.({ block: "end" });
    viewport.scrollTop = viewport.scrollHeight;
    if (mobile()) setCollapsed(true, false);
  });
  if (viewport) viewport.onscroll = () => {
    if (search.value.trim() || !matches.length) return;
    const top = viewport.getBoundingClientRect().top;
    const next = matches.findIndex(entry => entry.node.getBoundingClientRect().top > top + 60);
    const position = next === -1 ? matches.length - 1 : Math.max(0, next - 1);
    if (current !== position) select(position, false);
  };
  // Agent sessions: « Masquer le travail » hides folded tool calls, thinking and compactions.
  let hideWork = stored("hide-work") === "true";
  function syncWorkToggle() {
    const meta = thread.querySelector<HTMLElement>(".heading .meta");
    const hasWork = Boolean(thread.querySelector(".agent-tool, .agent-thinking, .agent-compacted"));
    let button = meta?.querySelector<HTMLButtonElement>(".toggle-work") ?? null;
    if (!hasWork || !meta) {
      button?.remove();
      thread.classList.remove("hide-agent-work");
      return;
    }
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "toggle-work";
      const widths = meta.querySelector(".reading-width");
      if (widths) meta.insertBefore(button, widths);
      else meta.append(button);
    }
    const paint = () => {
      thread.classList.toggle("hide-agent-work", hideWork);
      button!.setAttribute("aria-pressed", String(hideWork));
      button!.textContent = hideWork ? "Afficher le travail" : "Masquer le travail";
      button!.title = hideWork ? "Afficher les appels d’outils et la réflexion de l’agent" : "Ne lire que les questions et les réponses de l’agent";
    };
    button.onclick = () => {
      hideWork = !hideWork;
      store("hide-work", String(hideWork));
      paint();
    };
    paint();
  }
  syncWorkToggle();

  return {
    bindWidths,
    refresh(items: Entry[]) {
      entries = items;
      index = entries.map(entry => normalize(entry.text));
      if (!items.length) search.value = "";
      filter();
      syncWorkToggle();
    },
    current: () => active?.node
  };
}
