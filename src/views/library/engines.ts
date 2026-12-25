import type { RelayChoices } from "../../plugins/contracts";
import type { Answer } from "../../data/consultations";
import type { Engine } from "../../engines/engine";
import { AgentSession } from "./agent-session";
import type { MediaAttachment } from "../../shared/media-attachments";
import { AnthropicSession } from "./anthropic-session";
import { OpenAiSession, type ChatMessage, type ChatOutcome } from "./openai-session";
import { canRelayAnswer, freshRelaySession, openRelaySession, type RelayOutcome, type RelayProgress, type RelayTarget } from "./relay";

export type { ChatMessage } from "./openai-session";

/**
 * What the archives page asks of an engine: send a question and follow the answer, read and pick
 * its models, stop, close. A relay answers in a conversation on its site, archived (`update`); an
 * engine that keeps no dialogue is given the exchanges before (`history`) and answers in place.
 */
export type EngineOutcome = RelayOutcome | ChatOutcome;

export interface EngineSession {
  reply(text: string, progress: (step: RelayProgress) => void, history?: ChatMessage[], attachments?: MediaAttachment[]): Promise<EngineOutcome>;
  models(): Promise<RelayChoices>;
  chooseModel(label: string): Promise<string | undefined>;
  choosePower(label: string, index: number): Promise<string | undefined>;
  stop(): void;
  close(): Promise<void>;
  /** The conversation on the site, for a relay. */
  readonly archive?: RelayTarget | undefined;
}

/**
 * Engines that can answer from here: the relays, OpenAI-compatible ones (a local model, an API),
 * Anthropic's API. One whose key is not on this device can: it says so when asked.
 */
export function canAnswer(engine: Engine): boolean {
  if (engine.kind === "relay") return canRelayAnswer(engine);
  if (engine.kind === "agent") return !!engine.agentCli;
  return !!engine.url;
}

/** A session with this engine: in the answer's conversation when there is one, otherwise a new one. */
export function openEngine(engine: Engine, source?: Answer["source"]): EngineSession {
  if (!canAnswer(engine)) throw new Error("« " + engine.name + " » ne peut pas encore répondre d’ici.");
  if (engine.kind === "agent") return new AgentSession(engine);
  if (engine.kind === "openai") return new OpenAiSession(engine);
  if (engine.kind === "anthropic") return new AnthropicSession(engine);
  return source ? openRelaySession({ ...source, provider: engine.site! }) : freshRelaySession(engine.site!);
}

/** A session with an engine being set up, its key as typed in the form rather than kept here. */
export function openDraft(engine: Engine, key: () => Promise<string | undefined>): EngineSession {
  if (engine.kind === "agent") return new AgentSession(engine);
  if (engine.kind === "openai") return new OpenAiSession(engine, undefined, undefined, key);
  if (engine.kind === "anthropic") return new AnthropicSession(engine, undefined, key);
  return openEngine(engine);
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
    if (!session.archive) {
      if (await session.choosePower(power, 0) !== power) throw new Error("Puissance non confirmée. Question non envoyée.");
      return;
    }
    const menu = await session.models();
    const index = menu.power?.levels.findIndex(level => level.label === power) ?? -1;
    if (index < 0) throw new Error("Puissance « " + power + " » introuvable sur le site. Question non envoyée.");
    if (await session.choosePower(power, index) !== power) throw new Error("Puissance non confirmée. Question non envoyée.");
  }
}
