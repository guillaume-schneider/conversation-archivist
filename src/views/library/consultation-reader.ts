import { columnHandles } from "./consultation-columns";
import { readerControls } from "../export/reader-runtime";
import { providerIcon } from "../../shared/provider-icons";
import type { Turn } from "./consultations";
import { answerName } from "../../engines/engine";

export function action(text: string, handler: () => void, name = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.className = name;
  button.onclick = handler;
  return button;
}

export function iconButton(button: HTMLButtonElement, path: string, label: string, showText = false) {
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path/></svg>';
  button.querySelector("path")!.setAttribute("d", path);
  if (showText) button.append(label);
}

export function adjustable(panel: HTMLElement, name: string) {
  const grip = document.createElement("div");
  grip.classList.add("compare-grip");
  grip.tabIndex = 0;
  grip.setAttribute("role", "separator");
  grip.setAttribute("aria-label", name);
  grip.setAttribute("aria-orientation", "vertical");
  const min = 300;
  const max = 780;
  const resize = (width: number) => {
    const value = Math.max(min, Math.min(max, width));
    panel.style.width = value + "px";
    grip.setAttribute("aria-valuenow", String(value));
  };
  grip.setAttribute("aria-valuemin", String(min));
  grip.setAttribute("aria-valuemax", String(max));
  let origin = 0;
  grip.onpointerdown = e => {
    origin = panel.offsetWidth + e.clientX;
    grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove = e => {
    if (grip.hasPointerCapture(e.pointerId)) resize(origin - e.clientX);
  };
  grip.onkeydown = e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    resize(panel.offsetWidth + (e.key === "ArrowLeft" ? 16 : -16));
  };
  grip.ondblclick = () => panel.style.removeProperty("width");
  panel.append(grip);
}

function canAnimate(element: HTMLElement) {
  return typeof element.animate === "function" && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function summary(dialog: HTMLElement, history: HTMLElement) {
  const controls = readerControls(dialog, history.parentElement!, history);
  const entries = new Map<HTMLElement, { turn: Turn; reveal: (index: number) => void }>();
  return {
    bindWidths: controls.bindWidths,
    clear() { entries.clear(); controls.refresh([]); },
    add(turn: Turn, node: HTMLElement, reveal: (index: number) => void) {
      entries.set(node, { turn, reveal });
    },
    filter() {
      controls.refresh(Array.from(entries, ([node, { turn, reveal }]) => ({
        node, question: true, label: turn.question,
        text: [turn.question, ...turn.answers.map(answer => answer.markdown)].join("\n"),
        reveal(query, normalize) {
          const index = turn.answers.findIndex(answer => normalize(answer.markdown).includes(query));
          if (index >= 0) reveal(index);
        }
      })));
    },
    current() {
      const node = controls.current();
      return node && entries.get(node)?.turn;
    }
  };
}

export function comparison(turn: Turn, grid: HTMLElement, tools: HTMLElement, number: number) {
  const cards = Array.from(grid.querySelectorAll("article"));
  const names = turn.answers.map(a => [answerName(a), a.requestedModel].filter(Boolean).join(" · "));
  const syncHandles = columnHandles(grid, cards);
  const order = cards.map((_, i) => i);
  let all = false;
  const toggle = action("", () => { all = !all; layout(); }, "compare-all");
  if (cards.length > 2) tools.append(toggle);
  const picks = cards.map((card, i) => {
    const heading = card.querySelector("strong")!;
    const site = turn.answers[i]!.site;
    heading.innerHTML = site ? providerIcon(site) : "";
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Réponse à comparer");
    names.forEach((name, j) => select.add(new Option(name, String(j))));
    select.onchange = () => {
      const slot = order.indexOf(i);
      const next = order.indexOf(Number(select.value));
      order[next] = i;
      order[slot] = Number(select.value);
      layout();
      picks[order[slot]!]!.select.focus();
    };
    const label = document.createElement("span");
    heading.append(label, select);
    const pin = card.querySelector("button")!;
    const ordinal = document.createElement("span");
    ordinal.textContent = "№ " + (number + i + 1);
    pin.before(ordinal);
    pin.onclick = () => {
      const slot = order.indexOf(i);
      if (!slot) return;
      order[slot] = order[0]!;
      order[0] = i;
      layout();
    };
    return { select, label, pin };
  });
  function reveal(i: number) {
    const slot = order.indexOf(i);
    if (slot < 2 || all) return;
    order[slot] = order[1]!;
    order[1] = i;
    layout();
  }
  function layout() {
    toggle.textContent = all ? "Revenir au duo" : "Voir les " + cards.length + " réponses";
    const resized = grid.classList.contains("all") !== all;
    grid.classList.toggle("all", all);
    order.forEach((i, slot) => {
      const card = cards[i]!;
      const moved = card.dataset.slot !== undefined && card.dataset.slot !== String(slot);
      card.dataset.slot = String(slot);
      card.hidden = !all && slot > 1;
      card.style.order = String(slot);
      if ((moved || resized) && !card.hidden && canAnimate(card)) {
        card.animate([{ opacity: .55, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }],
          { duration: 180, easing: "ease-out" });
      }
      const {select, label, pin} = picks[i]!;
      pin.hidden = cards.length === 1;
      pin.setAttribute("aria-pressed", String(!slot));
      iconButton(pin, "M9 3h6v6l4 4v2H5v-2l4-4zM12 15v7", slot ? "Épingler" : "Référence", true);
      select.hidden = all || cards.length < 3;
      select.value = String(i);
      for (const option of select.options) option.disabled = Number(option.value) === order[1-slot];
      label.textContent = names[i]! + (select.hidden ? "" : " ▾");
    });
    syncHandles();
  }
  layout();
  return reveal;
}

export function progressFor(body: HTMLElement, name: string) {
  const bar = document.createElement("div");
  bar.className = "compare-progress";
  bar.hidden = true;
  const meter = document.createElement("progress");
  meter.setAttribute("aria-label", "Position de lecture · " + name);
  meter.max = 100;
  const percent = document.createElement("span");
  function measure() {
    const distance = body.scrollHeight - body.clientHeight;
    bar.hidden = distance <= 1 || !body.clientHeight;
    if (!bar.hidden) {
      meter.value = Math.round(100 * body.scrollTop / distance);
      percent.textContent = meter.value + " %";
    }
  }
  body.onscroll = measure;
  bar.append(meter, percent, action("Lire en grand", () => {
    const dialog = document.createElement("dialog");
    dialog.className = "compare-focus";
    const title = document.createElement("strong");
    title.textContent = name;
    // Move the real article so selection, brin editing, widgets and streaming keep working.
    const article = body.closest("article")!;
    const root = article.closest(".consultation")!;
    const slot = document.createElement("div");
    slot.style.height = article.offsetHeight + "px";
    slot.style.order = article.style.order;
    const position = () => body.scrollTop / Math.max(1, body.scrollHeight - body.clientHeight);
    const restore = (ratio: number) => { body.scrollTop = ratio * (body.scrollHeight - body.clientHeight); };
    const ratio = position();
    article.replaceWith(slot);
    dialog.append(title, action("Fermer", () => dialog.close()), article);
    root.append(dialog);
    dialog.showModal();
    restore(ratio);
    let last = ratio;
    const track = () => { last = position(); };
    body.addEventListener("scroll", track);
    dialog.onclose = () => {
      body.removeEventListener("scroll", track);
      slot.replaceWith(article);
      restore(last);
      dialog.remove();
      measure();
    };
  }));
  body.parentElement!.after(bar);
  return measure;
}
