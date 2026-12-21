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
