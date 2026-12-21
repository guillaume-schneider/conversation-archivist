import { listEngines } from "../../data/engines";
import { capabilities } from "../../engines/engine";
import { reviewCandidates, reviewEngine, reviewSettings, saveReviewSettings, type ReviewSettings } from "./consultation-review";

/**
 * « Paramètres → Analyste → Bilan de fin de tour »: on or off for every consultation, the engine
 * that makes it (none needing a window), and whether one that sends away from this machine may.
 */
export async function renderReviewSettings(box: HTMLElement): Promise<void> {
  const [engines, settings] = await Promise.all([listEngines(), reviewSettings()]);
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => Object.assign(document.createElement(tag), text ? { textContent: text } : {});
  const on = make("input");
  on.type = "checkbox";
  on.checked = !settings.off;
  const away = make("input");
  away.type = "checkbox";
  away.checked = !!settings.leaveDevice;
  const engine = make("select");
  engine.setAttribute("aria-label", "Moteur du bilan");
  const state = make("p");
  state.className = "settings-hint";
  state.setAttribute("role", "status");
  const draw = (current: ReviewSettings) => {
    engine.replaceChildren(new Option("Le premier modèle de cette machine", ""), ...reviewCandidates(engines, current).map(({ engine: each, allowed }) => {
      const option = new Option(each.name + (capabilities(each).leavesDevice ? " — hors de cette machine" : " — sur cette machine"), each.id);
      option.disabled = !allowed;
      return option;
    }));
    engine.value = current.engineId ?? "";
    if (engine.value !== (current.engineId ?? "")) engine.add(new Option("(moteur supprimé)", current.engineId!), 1);
    engine.value = current.engineId ?? "";
    engine.disabled = away.disabled = !!current.off;
    const chosen = reviewEngine(engines, current);
    state.textContent = current.off ? "Aucun bilan : les réponses ne partent nulle part sans vous."
      : "engine" in chosen ? "Les réponses de chaque tour partent sans clic à « " + chosen.engine.name + " », " +
        (capabilities(chosen.engine).leavesDevice ? "hors de cette machine." : "sur cette machine.") : chosen.reason;
  };
  const change = async () => {
    const next: ReviewSettings = { ...(on.checked ? {} : { off: true as const }), ...(engine.value ? { engineId: engine.value } : {}), ...(away.checked ? { leaveDevice: true as const } : {}) };
    await saveReviewSettings(next);
    draw(next);
  };
  on.onchange = engine.onchange = away.onchange = () => void change();
  const title = make("label");
  title.append(on, " Préparer un bilan à la fin de chaque tour de consultation");
  const pick = make("label", "Moteur du bilan ");
  pick.append(engine);
  const allow = make("label");
  allow.append(away, " Autoriser un moteur hors de cette machine (une API) : les réponses lui partiront sans clic");
  box.replaceChildren(title,
    make("p", "Le moteur reçoit la question et les réponses du tour, et propose des passages à retenir, cités mot pour mot. Ils attendent sous le tour que vous les reteniez ou les écartiez. Seul un moteur sans fenêtre peut le faire : un modèle local, ou une API si vous l’autorisez, jamais un site. Le bilan se coupe aussi pour une seule consultation, sous son titre."),
    pick, allow, state);
  draw(settings);
}
