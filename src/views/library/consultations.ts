import { readArchive } from "../../data/store";
import { messageRevision, save, sites, type Answer, type Consultation, type Site, type Turn } from "../../data/consultations";
export * from "../../data/consultations";
import { RelaySession, type RelayProgress } from "./relay";

export function previous(row: Consultation, site: Site) {
  for (const turn of [...row.turns].reverse()) {
    const answer = turn.answers.find(item => item.site === site);
    if (answer) return answer;
  }
}

function connect(site: Site, source: Answer["source"]) {
  return source ? new RelaySession({ ...source, provider: site }) : RelaySession.fresh(site);
}

export async function availableModels(row: Consultation, site: Site) {
  const session = connect(site, previous(row, site)?.source);
  try {
    return (await session.models()).models;
  } finally {
    await session.close();
  }
}

type Session = Pick<RelaySession, "reply" | "stop" | "close" | "archive" | "chooseModel" | "models">;
export class ConsultationRun {
  private sessions = new Set<Session>();
  private stopped = false;
  constructor(private open: (site: Site, source: Answer["source"]) => Session = connect) {}

  stop() {
    this.stopped = true;
    for (const session of this.sessions) session.stop();
  }

  async send(row: Consultation, question: string, recipients: Site[],
    started: (turn: Turn) => void, progress: (answer: Answer, step?: RelayProgress) => void,
    models: Partial<Record<Site, string>> = {}, analysisOf?: Turn) {
    const targets = [...new Set(recipients)];
    if (analysisOf) {
      if (!row.turns.includes(analysisOf)) throw new Error("Choisissez un analyste pour cette question.");
      const turns = analysisOf.analysis ??= [];
      return this.discuss(turns, () => save(row, analysisOf), question, targets, started, progress, targets[0] && models[targets[0]]);
    }
    if (targets.length < (row.turns.length ? 1 : 2)) throw new Error("Vérifiez la question et les destinataires.");
    return this.relay({ turns: row.turns, persist: turn => save(row, turn), source: site => previous(row, site)?.source },
      question, targets, started, progress, models);
  }

  /** One analyst dialogue: a single site, whose thread every later question continues. */
  async discuss(turns: Turn[], persist: () => Promise<void>, question: string, recipients: Site[],
    started: (turn: Turn) => void, progress: (answer: Answer, step?: RelayProgress) => void, model?: string) {
    const analyst = turns.at(-1)?.answers[0];
    if (recipients.length !== 1) throw new Error("Choisissez un analyste pour cette question.");
    if (analyst?.source && analyst.site !== recipients[0]) throw new Error("Ce dialogue appartient à un autre site.");
    return this.relay({ turns, persist, source: () => analyst?.source }, question, recipients, started, progress,
      model ? { [recipients[0]!]: model } : {});
  }

  private async relay(log: { turns: Turn[]; persist: (turn: Turn) => Promise<void>; source: (site: Site) => Answer["source"] },
    question: string, targets: Site[], started: (turn: Turn) => void,
    progress: (answer: Answer, step?: RelayProgress) => void, models: Partial<Record<Site, string>> = {}) {
    if (!question.trim() || !targets.length || targets.some(site => !Object.hasOwn(sites, site)))
      throw new Error("Vérifiez la question et les destinataires.");
    const { turns } = log;
    const turn: Turn = {
      question: question.trim(), createdAt: new Date().toISOString(),
      answers: targets.map(site => {
        const source = log.source(site);
        const requestedModel = models[site];
        return { site, state: "pending", markdown: "", ...(source ? { source: { key: source.key, url: source.url } } : {}),
          ...(requestedModel ? { requestedModel } : {}) };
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
      let session: Session | undefined;
      try {
        if (this.stopped) {
          answer.state = "stopped";
          return;
        }
        session = this.open(answer.site, answer.source);
        this.sessions.add(session);
        if (answer.requestedModel) {
          await session.chooseModel(answer.requestedModel);
          const menu = await session.models();
          const selected = menu.models.find(item => item.selected)?.label ?? menu.current;
          if (selected !== answer.requestedModel) throw new Error("Modèle non confirmé. Question non envoyée.");
          if (this.stopped) {
            answer.state = "stopped";
            return;
          }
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
