import { sites, type Site } from "../data/consultations";

/**
 * A moteur: what answers when Brinfolio asks an AI something. A fiche the person names. The relay
 * (the person's own accounts on the sites) is the only kind that runs today; local models and API
 * keys come next (docs/moteurs.md).
 */

export type EngineKind = "relay" | "openai" | "anthropic";

export interface Engine {
  id: string;
  /** Chosen by the person: « Opus via claude.ai », « Qwen3 4B local ». */
  name: string;
  kind: EngineKind;
  /** relay: the site written to. */
  site?: Site;
  /** openai, anthropic: where requests go (http://localhost:11434/v1, https://api.mistral.ai/v1…). */
  url?: string;
  /** Empty: the engine's own default. */
  model?: string;
  /** The relay's power, an API's effort, Ollama's « think ». */
  power?: string;
  contextTokens?: number;
}

/**
 * The engine as an answer keeps it: a copy, not a pointer, so a record synced to a browser
 * where that engine does not exist still reads.
 */
export interface EngineRef {
  id: string;
  name: string;
  kind: EngineKind;
}

export interface Capabilities {
  /** What is sent leaves this machine. */
  leavesDevice: boolean;
  /** The engine keeps the dialogue: only the new question is sent. Otherwise the whole dialogue goes each time. */
  keepsDialogue: boolean;
  /** A JSON answer can be required, not only asked for. */
  structured: boolean;
  /** Works with no window shown. */
  background: boolean;
  /** Each call is billed. */
  cost: boolean;
}

export const engineKinds: Record<EngineKind, string> = { relay: "Relais", openai: "Compatible OpenAI", anthropic: "API Anthropic" };

/** An address on this machine. */
export function isLocalUrl(url: string | undefined): boolean {
  const host = URL.parse(url ?? "")?.hostname;
  return host === "localhost" || host === "[::1]" || /^127(\.\d{1,3}){3}$/.test(host ?? "");
}

export function capabilities(engine: Engine): Capabilities {
  if (engine.kind === "relay") return { leavesDevice: true, keepsDialogue: true, structured: false, background: false, cost: false };
  const local = engine.kind === "openai" && isLocalUrl(engine.url);
  return { leavesDevice: !local, keepsDialogue: false, structured: true, background: true, cost: !local };
}

/** The relay engine each site gives without anything to set up, named as the site. */
export function relayEngine(site: Site): Engine {
  return { id: "relay:" + site, name: sites[site], kind: "relay", site };
}

export function implicitEngines(): Engine[] {
  return (Object.keys(sites) as Site[]).map(relayEngine);
}

export function engineRef(engine: Engine): EngineRef {
  return { id: engine.id, name: engine.name, kind: engine.kind };
}

/** Who wrote an answer: its engine, or, for an answer from before engines, its site's relay. */
type Authored = { site?: Site | undefined; engine?: EngineRef | undefined };

/** Who wrote an answer: its engine, or, for an answer from before engines, its site's relay (a valid record has one or the other). */
export function answerEngine(answer: Authored): EngineRef {
  return answer.engine ?? engineRef(relayEngine(answer.site ?? "claude"));
}

export function answerName(answer: Authored): string {
  return answerEngine(answer).name;
}

export function validEngineRef(ref: unknown): ref is EngineRef {
  if (!ref || typeof ref !== "object") return false;
  const { id, name, kind } = ref as EngineRef;
  return typeof id === "string" && /^[\w:.-]{1,128}$/.test(id) && typeof name === "string" && name.length > 0 &&
    name.length <= 120 && Object.hasOwn(engineKinds, kind);
}
