import { putFile, readArchive, saveArchive } from "../../data/store";
import { HELD, newHeldConversation, storedFilesForMedia, withExchange } from "../../data/held-conversations";
import { messageRevision, save, voiceQuestion as asked, type Answer, type Consultation, type JoinedBlock, type Turn } from "../../data/consultations";
export * from "../../data/consultations";
import { answerEngine, engineRef, type Engine } from "../../engines/engine";
import { attachmentsSummary, mediaMeta, type MediaAttachment } from "../../shared/media-attachments";
import { canAnswer, openEngine, prepareEngine, type ChatMessage, type EngineSession } from "./engines";
import type { RelayProgress } from "./relay";

/**
 * Who a question goes to: a moteur, with the model and power asked of it. One moteur can be asked
 * several times with other settings; each is a voice, with its own conversation.
 */
export interface Recipient {
  voice: string;
  engine: Engine;
  model?: string;
  power?: string;
  initialMemory?: string;
  /** Blocks joined to this question for this voice, sent before it. */
  joined?: JoinedBlock[];
  /** Attachment ids excluded for this voice (all attached media are sent by default). */
  excludedMedia?: string[];
}

function voiceQuestion(turn: Turn, answer: Answer): string {
  return asked(turn.question, answer);
}

/** The voice an answer came from: its own, or its moteur for one asked once. */
export function voiceOf(answer: Answer): string {
  return answer.voice ?? answerEngine(answer).id;
}

/** A moteur's voices are its id, then its id and « ~2 », « ~3 »…: the first one free among those taken. */
export function nextVoice(engine: Engine, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(engine.id)) return engine.id;
  let n = 2;
  while (used.has(engine.id + "~" + n)) n++;
  return engine.id + "~" + n;
}

/** The last answer this voice gave in the consultation: its conversation is where the next question goes. */
export function previous(row: Pick<Consultation, "turns">, voice: string) {
  for (const turn of [...row.turns].reverse()) {
    const answer = turn.answers.find(item => voiceOf(item) === voice);
    if (answer) return answer;
  }
}

/** The engine has its conversation going: archived on its site, or kept here by an engine that has none. */
export function continues(answer: Answer | undefined): boolean {
  return !!answer && (!!answer.source || answer.state === "answered");
}

/** A voice's models and power, read in its conversation if it has one. */
export async function availableModels(row: Consultation, engine: Engine, voice = engine.id) {
  const session = openEngine(engine, previous(row, voice)?.source);
  try {
    return await session.models();
  } finally {
    await session.close();
  }
}

export class ConsultationRun {
  private sessions = new Set<EngineSession>();
  private stopped = false;
  constructor(private open: (engine: Engine, source: Answer["source"]) => EngineSession = openEngine) {}

  stop() {
    this.stopped = true;
    for (const session of this.sessions) session.stop();
  }

  /**
   * `recipients`: moteurs, each asked once, or voices with their model and power. `models`: a model
   * asked of a moteur given alone, by its id; otherwise the moteur's own, if it sets one.
   */
  async send(row: Consultation, question: string, recipients: (Engine | Recipient)[],
    started: (turn: Turn) => void, progress: (answer: Answer, step?: RelayProgress) => void,
    models: Record<string, string> = {}, analysisOf?: Turn, attachments?: MediaAttachment[]) {
    if (analysisOf) {
      if (!row.turns.includes(analysisOf)) throw new Error("Choisissez un analyste pour cette question.");
      const turns = analysisOf.analysis ??= [];
      const engines = recipients.map(each => "engine" in each ? each.engine : each);
      return this.discuss(turns, () => save(row, analysisOf), question, engines, started, progress, engines[0] && models[engines[0].id]);
    }
    const voices = recipients.map(each => toRecipient(each, models));
    if (unique(voices).length < (row.turns.length ? 1 : 2)) throw new Error("Vérifiez la question et les destinataires.");
    if (attachments?.length) {
      await Promise.all(storedFilesForMedia("consultation:" + row.id, attachments).map(file => putFile(file))).catch(() => {});
    }
    return this.relay({ turns: row.turns, persist: turn => save(row, turn), source: voice => previous(row, voice)?.source },
      question, voices, started, progress, undefined, attachments);
  }

  /**
   * One analyst dialogue: one engine per question. Each engine keeps its own conversation in it:
   * changed for another, then back, the first one goes on in its own. What it did not see in the
   * meantime is sent with the question, as blocks (docs/memoire.md, « Changer le moteur »).
   */
  async discuss(turns: Turn[], persist: () => Promise<void>, question: string, recipients: Engine[],
    started: (turn: Turn) => void, progress: (answer: Answer, step?: RelayProgress) => void, model?: string,
    about?: Pick<Turn, "context" | "archiveMessages">) {
    if (recipients.length !== 1) throw new Error("Choisissez un analyste pour cette question.");
    const source = (voice: string) => [...turns].reverse().map(turn => turn.answers.find(answer => voiceOf(answer) === voice)).find(answer => answer?.source)?.source;
    return this.relay({ turns, persist, source }, question,
      recipients.map(engine => toRecipient(engine, model ? { [engine.id]: model } : {})), started, progress, about);
  }

  private async relay(log: { turns: Turn[]; persist: (turn: Turn) => Promise<void>; source: (voice: string) => Answer["source"] },
    question: string, recipients: Recipient[], started: (turn: Turn) => void,
    progress: (answer: Answer, step?: RelayProgress) => void, about?: Pick<Turn, "context" | "archiveMessages">,
    attachments?: MediaAttachment[]) {
    const targets = unique(recipients);
    const hasMedia = Boolean(attachments?.length);
    if ((!question.trim() && !hasMedia) || !targets.length || targets.length !== recipients.length) throw new Error("Vérifiez la question et les destinataires.");
    const silent = targets.find(each => !canAnswer(each.engine));
    if (silent) throw new Error("« " + silent.engine.name + " » ne peut pas encore répondre d’ici.");
    const { turns } = log;
    const engines = new Map<Answer, Recipient>();
    const turn: Turn = {
      question: question.trim(), createdAt: new Date().toISOString(), ...about,
      ...(hasMedia && attachments ? { attachments: attachments.map(mediaMeta) } : {}),
      answers: targets.map(target => {
        const { engine, voice } = target;
        const source = log.source(voice);
        const requestedModel = target.model || engine.model;
        const requestedPower = target.power && target.power !== engine.power ? target.power : undefined;
        const answer: Answer = { ...(engine.kind === "relay" ? { site: engine.site! } : {}), engine: engineRef(engine), state: "pending", markdown: "",
          ...(voice !== engine.id ? { voice } : {}),
          ...(target.initialMemory && !continues(previous(log, voice)) ? { initialMemory: target.initialMemory } : {}),
          ...(target.joined?.length ? { joined: target.joined.map(({ label, text }) => ({ label, text })) } : {}),
          ...(source ? { source: { key: source.key, url: source.url } } : {}), ...(requestedModel ? { requestedModel } : {}),
          ...(requestedPower ? { requestedPower } : {}) };
        engines.set(answer, target);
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
        const { engine, voice, power, excludedMedia } = engines.get(answer)!;
        const excluded = excludedMedia?.length ? new Set(excludedMedia) : undefined;
        const voiceAttachments = excluded && attachments?.length
          ? attachments.filter(att => !excluded.has(att.id))
          : attachments;
        session = this.open(engine, answer.source);
        this.sessions.add(session);
        await prepareEngine(session, answer.requestedModel, power || engine.power);
        if (this.stopped) {
          answer.state = "stopped";
          return;
        }
        const result = await session.reply(voiceQuestion(turn, answer), step => {
          if (step.phase === "writing") answer.markdown = step.markdown;
          progress(answer, step);
        }, history(turns.slice(0, -1), voice), voiceAttachments);
        answer.markdown = result.markdown ?? answer.markdown;
        if ("usage" in result && result.usage) answer.usage = result.usage;
        if (result.status === "done" && !("update" in result)) {
          // Kept here: the engine has no conversation of its own, Brinfolio holds one for it.
          answer.state = "answered";
          if (result.model) answer.answeredModel = result.model;
          await keepHeld(answer, turn, engine, voiceAttachments);
        } else if (result.status === "done") {
          if (result.update.status === "updated") {
            const { key, url } = result.update.update.summary;
            answer.source = { key, url, ...(result.messageId ? { messageId: result.messageId } : {}) };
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

/**
 * What an engine that keeps no dialogue is given before the question: its own earlier exchanges in
 * this consultation or dialogue, as the conversation it would have kept.
 */
export function history(turns: Turn[], voice: string): ChatMessage[] {
  return turns.flatMap(turn => {
    const answer = turn.answers.find(each => voiceOf(each) === voice);
    const kept = answer?.state === "answered" || (answer?.state === "saved" && answer.engine?.kind !== undefined && answer.engine.kind !== "relay");
    return kept && answer.markdown.trim()
      ? [{ role: "user" as const, content: voiceQuestion(turn, answer) }, { role: "assistant" as const, content: answer.markdown }]
      : [];
  });
}

/**
 * An answer of an engine without a site, kept in a conversation held in Brinfolio: the one its
 * earlier answers in this consultation went to, or a new one. A brin can then be kept from it, as
 * from a site's. If it cannot be saved, the answer stays in the consultation all the same.
 */
async function keepHeld(answer: Answer, turn: Turn, engine: Engine, attachments?: MediaAttachment[]): Promise<void> {
  try {
    const known = answer.source ? await readArchive(answer.source.key) : undefined;
    const base = known?.provider === HELD ? known : newHeldConversation(turn.question || attachmentsSummary(attachments ?? []), turn.createdAt);
    const model = answer.answeredModel ?? answer.requestedModel;
    const archive = withExchange(base, {
      question: voiceQuestion(turn, answer),
      ...(attachments?.length ? { attachments } : {}),
      askedAt: turn.createdAt,
      answer: { markdown: answer.markdown, engine: engineRef(engine), ...(model ? { model } : {}), ...(answer.usage ? { usage: answer.usage } : {}), answeredAt: new Date().toISOString() }
    });
    await saveArchive(archive);
    if (attachments?.length) {
      await Promise.all(storedFilesForMedia(archive.key, attachments).map(file => putFile(file)));
    }
    const last = archive.messages[archive.messages.length - 1]!;
    answer.source = { key: archive.key, url: "", messageId: last.id, revision: messageRevision(archive, last.id), capturedAt: archive.updatedAt };
    answer.state = "saved";
  } catch {
    delete answer.source;
  }
}

/** Each voice once: two copies of one voice would write in the same conversation. */
function unique(recipients: Recipient[]) {
  return [...new Map(recipients.map(each => [each.voice, each])).values()];
}

/** A moteur given alone is its own first voice, with the model asked of it for this question. */
function toRecipient(target: Engine | Recipient, models: Record<string, string> = {}): Recipient {
  if ("engine" in target) return target;
  const model = models[target.id];
  return { voice: target.id, engine: target, ...(model ? { model } : {}) };
}
