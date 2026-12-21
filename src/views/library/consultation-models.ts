import { providerIcon } from "../../shared/provider-icons";
import { action } from "./consultation-reader";
import { availableModels, continues, previous, type Consultation } from "./consultations";
import type { Engine } from "../../engines/engine";

/** Each switch controls the recipient: an engine. Opening a model menu never adds a recipient. */
export function modelPicker(form: HTMLFormElement, current: () => Consultation, changed: () => void, engines: Engine[]) {
  const toolbar = form.querySelector<HTMLElement>(".compare-recipients")!;
  const menu = document.createElement("div");
  menu.className = "compare-model-menu";
  menu.id = "compare-model-menu";
  menu.hidden = true;
  menu.setAttribute("role", "group");
  form.closest(".consultation")!.append(menu);
  let generation = 0;
  let active: string | undefined;
  let busy = false;
  const choices = engines.map(engine => {
    const id = engine.id;
    const group = document.createElement("div");
    group.className = "recipient";
    group.dataset.engine = id;
    if (engine.site) group.dataset.site = engine.site;
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.onchange = changed;
    group.onclick = event => {
      if (event.target === group && !box.disabled) box.click();
    };
    label.append(box);
    if (engine.site) label.insertAdjacentHTML("beforeend", providerIcon(engine.site));
    label.append(engine.name);
    const trigger = action("", () => {
      if (active === id) return dismiss();
      dismiss();
      active = id;
      trigger.setAttribute("aria-expanded", "true");
      menu.setAttribute("aria-label", "Modèles de " + engine.name);
      menu.hidden = false;
      const choice = choices.find(c => c.engine.id === id)!;
      if (!choice.items.length && !choice.loading) void load(choice);
      else paint(choice);
    }, "choose-model");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", menu.id);
    group.append(label, trigger);
    toolbar.append(group);
    return { engine, group, box, label, trigger, value: "", loading: false, error: "",
      items: [] as Awaited<ReturnType<typeof availableModels>> };
  });
  type Choice = typeof choices[number];
  const all = action("Tous", () => {
    for (const choice of choices) choice.box.checked = true;
    changed();
  }, "all-sites");
  toolbar.append(all);

  function dismiss(focus = false) {
    const trigger = choices.find(c => c.engine.id === active)?.trigger;
    trigger?.setAttribute("aria-expanded", "false");
    if (focus) trigger?.focus();
    active = undefined;
    menu.hidden = true;
    menu.replaceChildren();
  }
  function position() {
    const trigger = choices.find(c => c.engine.id === active)?.trigger;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const left = Math.max(10, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 10));
    const above = rect.top > window.innerHeight - rect.bottom;
    menu.style.left = left + "px";
    menu.style.maxHeight = Math.max(110, (above ? rect.top : window.innerHeight - rect.bottom) - 18) + "px";
    menu.style.top = (above ? rect.top - menu.offsetHeight - 6 : rect.bottom + 6) + "px";
  }
  function paint(c: Choice) {
    if (active !== c.engine.id) return;
    const header = document.createElement("div");
    if (c.engine.site) header.innerHTML = providerIcon(c.engine.site);
    header.append(c.engine.name);
    const refresh = action("Actualiser", () => load(c));
    refresh.disabled = c.loading;
    header.append(refresh);
    menu.replaceChildren(header);
    const option = (label: string, value: string, detail?: string) => {
      const button = action(label, () => {
        c.value = value;
        dismiss(true);
        changed();
      }, "model-option");
      button.setAttribute("aria-pressed", String(value === c.value));
      if (detail) {
        const description = document.createElement("small");
        description.textContent = detail;
        button.append(description);
      }
      menu.append(button);
    };
    option("Par défaut", "", c.engine.model ? "Celui du moteur : " + c.engine.model : "Utiliser le modèle actif sur le site");
    for (const item of c.items) {
      const detail = [item.selected ? "Actif sur le site" : "", item.detail].filter(Boolean).join(" · ");
      option(item.label, item.label, detail);
    }
    if (c.loading || c.error) {
      const note = document.createElement("p");
      note.setAttribute("role", "status");
      note.textContent = c.loading ? "Lecture des modèles disponibles…" : c.error;
      menu.append(note);
    }
    position();
  }
  async function load(c: Choice) {
    const version = generation;
    c.loading = true;
    c.error = "";
    paint(c);
    changed();
    try {
      const items = await availableModels(current(), c.engine);
      if (version !== generation) return;
      c.items = items;
      if (!items.length) c.error = "Aucun modèle détecté. Vérifiez votre connexion ou gardez le modèle par défaut.";
    } catch (error) {
      if (version === generation) c.error = error instanceof Error ? error.message : String(error);
    } finally {
      if (version === generation) {
        c.loading = false;
        changed();
        paint(c);
      }
    }
  }
  function outside(event: Event) {
    const node = event.target as Node;
    if (active && !menu.contains(node) && !choices.some(c => c.trigger.contains(node))) dismiss();
  }
  const events = new AbortController();
  const options = { signal: events.signal };
  document.addEventListener("pointerdown", outside, options);
  document.addEventListener("focusin", outside, options);
  window.addEventListener("resize", position, options);
  form.addEventListener("scroll", position, options);
  form.addEventListener("keydown", event => {
    if (event.key === "ArrowDown" && active) {
      event.preventDefault();
      menu.querySelector<HTMLButtonElement>(".model-option")?.focus();
    }
  });
  menu.onkeydown = event => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
  };
  return {
    choices, dismiss,
    get open() { return !!active; },
    get pending() { return choices.some(c => c.box.checked && c.loading); },
    reset() {
      generation++;
      dismiss();
      for (const c of choices) {
        const prior = previous(current(), c.engine.id);
        c.box.checked = continues(prior);
        c.value = prior?.requestedModel && prior.requestedModel !== c.engine.model ? prior.requestedModel : "";
        c.items = [];
        c.loading = false;
        c.error = "";
      }
    },
    update(disabled: boolean) {
      if (disabled && !busy) dismiss();
      busy = disabled;
      all.disabled = busy;
      all.hidden = choices.every(c => c.box.checked);
      for (const c of choices) {
        const name = c.engine.name;
        const fresh = current().turns.length && !continues(previous(current(), c.engine.id));
        c.box.disabled = busy;
        c.label.title = fresh ? name + " · Nouvelle conversation" : name;
        c.trigger.hidden = !c.box.checked;
        c.trigger.disabled = busy;
        const caption = c.value || c.engine.model || "Par défaut";
        c.trigger.textContent = c.loading ? "Chargement…" : caption;
        c.trigger.title = "Modèle " + name + " · " + caption;
        c.trigger.setAttribute("aria-label", c.trigger.title);
      }
    },
    destroy() { events.abort(); generation++; dismiss(); }
  };
}
