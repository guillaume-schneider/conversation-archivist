import { readArchive } from "../../data/store";
import { messageRevision, save, type Answer, type Consultation, type Turn } from "../../data/consultations";
export * from "../../data/consultations";
import { answerEngine, engineRef, type Engine } from "../../engines/engine";
import { openEngine, type EngineSession } from "./engines";
import type { RelayProgress } from "./relay";

/** The last answer this engine gave in the consultation: its conversation is where the next question goes. */
export function previous(row: Consultation, engineId: string) {
  for (const turn of [...row.turns].reverse()) {
    const answer = turn.answers.find(item => answerEngine(item).id === engineId);
    if (answer) return answer;
  }
}

export async function availableModels(row: Consultation, engine: Engine) {
  const session = openEngine(engine, previous(row, engine.id)?.source);
  try {
    return (await session.models()).models;
  } finally {
    await session.close();
  }
}

/** Sets the power the engine names, on the site's own menu, and checks that the site took it. */
async function applyPower(session: EngineSession, power: string) {
  const menu = await session.models();
  const index = menu.power?.levels.findIndex(level => level.label === power) ?? -1;
  if (index < 0) throw new Error("Puissance « " + power + " » introuvable sur le site. Question non envoyée.");
  if (await session.choosePower(power, index) !== power) throw new Error("Puissance non confirmée. Question non envoyée.");
}

export class ConsultationRun {
  private sessions = new Set<EngineSession>();
  private stopped = false;
  constructor(private open: (engine: Engine, source: Answer["source"]) => EngineSession = openEngine) {}

  stop() {
    this.stopped = true;
    for (const session of this.sessions) session.stop();
  }

  /** `models`: a model asked for this question, by engine id; otherwise the engine's own, if it sets one. */
  async send(row: Consultation, question: string, recipients: Engine[],
    started: (turn: Turn) => void, progress: (answer: Answer, step?: RelayProgress) => void,
    models: Record<string, string> = {}, analysisOf?: Turn) {
    if (analysisOf) {
      if (!row.turns.includes(analysisOf)) throw new Error("Choisissez un analyste pour cette question.");
      const turns = analysisOf.analysis ??= [];
      return this.discuss(turns, () => save(row, analysisOf), question, recipients, started, progress, recipients[0] && models[recipients[0].id]);
    }
    if (unique(recipients).length < (row.turns.length ? 1 : 2)) throw new Error("Vérifiez la question et les destinataires.");
    return this.relay({ turns: row.turns, persist: turn => save(row, turn), source: engine => previous(row, engine.id)?.source },
      question, recipients, started, progress, models);
  }

  /** One analyst dialogue: a single engine, whose conversation every later question continues. */
  async discuss(turns: Turn[], persist: () => Promise<void>, question: string, recipients: Engine[],
    started: (turn: Turn) => void, progress: (answer: Answer, step?: RelayProgress) => void, model?: string) {
    const analyst = turns.at(-1)?.answers[0];
    if (recipients.length !== 1) throw new Error("Choisissez un analyste pour cette question.");
    if (analyst?.source && answerEngine(analyst).id !== recipients[0]!.id) throw new Error("Ce dialogue appartient à un autre moteur.");
    return this.relay({ turns, persist, source: () => analyst?.source }, question, recipients, started, progress,
      model ? { [recipients[0]!.id]: model } : {});
  }

  private async relay(log: { turns: Turn[]; persist: (turn: Turn) => Promise<void>; source: (engine: Engine) => Answer["source"] },
    question: string, recipients: Engine[], started: (turn: Turn) => void,
    progress: (answer: Answer, step?: RelayProgress) => void, models: Record<string, string> = {}) {
    const targets = unique(recipients);
    if (!question.trim() || !targets.length || targets.length !== recipients.length) throw new Error("Vérifiez la question et les destinataires.");
    const silent = targets.find(engine => engine.kind !== "relay" || !engine.site);
    if (silent) throw new Error("« " + silent.name + " » ne peut pas encore répondre d’ici.");
    const { turns } = log;
    const engines = new Map<Answer, Engine>();
    const turn: Turn = {
      question: question.trim(), createdAt: new Date().toISOString(),
      answers: targets.map(engine => {
        const source = log.source(engine);
        const requestedModel = models[engine.id] || engine.model;
        const answer: Answer = { site: engine.site!, engine: engineRef(engine), state: "pending", markdown: "",
          ...(source ? { source: { key: source.key, url: source.url } } : {}), ...(requestedModel ? { requestedModel } : {}) };
        engines.set(answer, engine);
        return answer;
      })
    };
    turns.push(turn);
    try {
      await log.persist(turn);
    } catch (error) {
      turns.pop();
      throw error;
    }
    started(turn);
    const results = await Promise.allSettled(turn.answers.map(async answer => {
      let session: EngineSession | undefined;
      try {
        if (this.stopped) {
          answer.state = "stopped";
          return;
        }
        const engine = engines.get(answer)!;
        session = this.open(engine, answer.source);
        this.sessions.add(session);
        if (answer.requestedModel) {
          await session.chooseModel(answer.requestedModel);
          const menu = await session.models();
          const selected = menu.models.find(item => item.selected)?.label ?? menu.current;
          if (selected !== answer.requestedModel) throw new Error("Modèle non confirmé. Question non envoyée.");
        }
        if (engine.power) await applyPower(session, engine.power);
        if (this.stopped) {
          answer.state = "stopped";
          return;
        }
        const result = await session.reply(turn.question, step => {
          if (step.phase === "writing") answer.markdown = step.markdown;
          progress(answer, step);
        });
        answer.markdown = result.markdown ?? answer.markdown;
        if (result.status === "done") {
          if (result.update.status === "updated") {
            const { key, url } = result.update.update.summary;
            answer.source = { key, url };
            answer.state = "saved";
            const archive = await readArchive(key).catch(() => undefined);
            const last = archive?.messages.at(-1);
            if (archive && last?.role === "assistant" && (last.markdown || last.text).trim() === answer.markdown.trim()) {
              answer.source = { key, url, messageId: last.id, revision: messageRevision(archive, last.id), capturedAt: archive.updatedAt };
            }
          } else {
            answer.state = "unsaved";
            if (result.update.status === "failed") answer.reason = result.update.reason;
          }
        } else {
          answer.state = result.status;
          if (result.status === "failed") answer.reason = result.reason;
        }
      } catch (error) {
        answer.state = "failed";
        answer.reason = String(error);
      } finally {
        if (session?.archive?.key) answer.siteUrl = session.archive.url;
        progress(answer);
        try {
          await log.persist(turn);
        } finally {
          if (session) {
            this.sessions.delete(session);
            await session.close();
          }
        }
      }
    }));
    const failed = results.find(item => item.status === "rejected");
    if (failed) throw failed.reason;
  }
}

/** Each engine once: two copies of one engine would write in the same conversation. */
function unique(engines: Engine[]) {
  return [...new Map(engines.map(engine => [engine.id, engine])).values()];
}
