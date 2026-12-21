import type { Answer } from "../../data/consultations";
import type { Engine } from "../../engines/engine";
import { RelaySession } from "./relay";

/**
 * What the archives page asks of an engine: send a question and follow the answer, read and pick
 * its models, stop, close. Shaped on the relay, the only engine that runs yet: one that keeps no
 * dialogue of its own will be given the history when local models come (docs/moteurs.md, step 3).
 */
export type EngineSession = Pick<RelaySession, "reply" | "stop" | "close" | "archive" | "chooseModel" | "choosePower" | "models">;

/** A session with this engine: in the answer's conversation when there is one, otherwise a new one. */
export function openEngine(engine: Engine, source?: Answer["source"]): EngineSession {
  if (engine.kind !== "relay" || !engine.site) throw new Error("« " + engine.name + " » ne peut pas encore répondre d’ici.");
  return source ? new RelaySession({ ...source, provider: engine.site }) : RelaySession.fresh(engine.site);
}

/**
 * Sets the model, then the power, on the site's own menus, and checks that the site took each:
 * otherwise the question is not sent, rather than answered by another model than the one asked.
 */
export async function prepareEngine(session: EngineSession, model?: string, power?: string): Promise<void> {
  if (model) {
    await session.chooseModel(model);
    const menu = await session.models();
    const selected = menu.models.find(item => item.selected)?.label ?? menu.current;
    if (selected !== model) throw new Error("Modèle non confirmé. Question non envoyée.");
  }
  if (power) {
    const menu = await session.models();
    const index = menu.power?.levels.findIndex(level => level.label === power) ?? -1;
    if (index < 0) throw new Error("Puissance « " + power + " » introuvable sur le site. Question non envoyée.");
    if (await session.choosePower(power, index) !== power) throw new Error("Puissance non confirmée. Question non envoyée.");
  }
}
