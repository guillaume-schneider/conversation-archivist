import { listEngines } from "../../data/engines";
import { capabilities } from "../../engines/engine";
import { reviewCandidates, reviewEngine, reviewSettings, saveReviewSettings, type ReviewSettings } from "./consultation-review";
import { settingNote, settingRow, settingSwitch } from "./settings-rows";

/**
 * « Paramètres → Analyste → Bilan de fin de tour »: on or off for every consultation, the engine
 * that makes it (none needing a window), and whether one that sends away from this machine may.
 */
export async function renderReviewSettings(box: HTMLElement): Promise<void> {
  const [engines, settings] = await Promise.all([listEngines(), reviewSettings()]);
  const on = document.createElement("input");
  const away = document.createElement("input");
  const onRow = settingRow({
    label: "Préparer un bilan à la fin de chaque tour",
    hint: "Le moteur relit la question et les réponses du tour et propose des passages à retenir, cités mot pour mot. Il se coupe aussi pour une seule consultation, sous son titre.",
    control: settingSwitch(on)
  });
  on.checked = !settings.off;
  const engine = document.createElement("select");
  const engineRow = settingRow({
    label: "Moteur du bilan",
    hint: "Un moteur sans fenêtre : un modèle de cette machine, ou une API si vous l’autorisez. Jamais un site.",
    control: engine
  });
  const awayRow = settingRow({
    label: "Autoriser un moteur hors de cette machine",
    hint: "Une API : les réponses de chaque tour lui partiront sans clic.",
    control: settingSwitch(away)
  });
  away.checked = !!settings.leaveDevice;
  const { row: noteRow, line: state } = settingNote();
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
    engineRow.classList.toggle("is-off", !!current.off);
    awayRow.classList.toggle("is-off", !!current.off);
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
  box.replaceChildren(onRow, engineRow, awayRow, noteRow);
  draw(settings);
}
