import { kindLabel, liveItems } from "../../data/memory";
import { readArchive } from "../../data/store";
import { answerName, type Engine } from "../../engines/engine";
import { continues, previous, voiceOf, type Answer, type Consultation } from "./consultations";
import { contextBlock, type ContextOffer, type ContextPart, type ContextView } from "./engine-context";

/** « Claude № 2 · Opus »: an answer's voice, as the consultation names it. */
function voiceTitle(answer: Answer): string {
  const number = voiceOf(answer).split("~")[1];
  return [answerName(answer) + (number ? " № " + number : ""), answer.answeredModel || answer.requestedModel].filter(Boolean).join(" · ");
}

/**
 * What one voice of a consultation has been given: its exchanges since its conversation began, with
 * the memory and blocks that went with them. A voice whose conversation did not go on starts again:
 * what came before is not counted.
 */
export function voiceReceived(row: Pick<Consultation, "turns">, voice: string): ContextPart[] {
  let parts: ContextPart[] = [];
  let exchanges: string[] = [];
  let first = 0;
  let prior: Answer | undefined;
  row.turns.forEach((turn, index) => {
    const answer = turn.answers.find(each => voiceOf(each) === voice);
    if (!answer) return;
    if (!continues(prior)) {
      parts = [];
      exchanges = [];
      first = index + 1;
    }
    const at = "Avec la question " + (index + 1);
    if (answer.initialMemory?.trim()) {
      parts.push({ label: answer.initialMemory.trim().split("\n")[0]!, chars: answer.initialMemory.length, text: answer.initialMemory.trim(), note: at, icon: "bookmark" });
    }
    for (const block of answer.joined ?? []) parts.push({ label: block.label, chars: block.text.length, text: block.text, note: at, icon: "clip" });
    exchanges.push("Question " + (index + 1) + "\n" + turn.question + (answer.markdown.trim() ? "\n\nRéponse\n" + answer.markdown.trim() : ""));
    prior = answer;
  });
  if (!exchanges.length) return parts;
  const text = exchanges.join("\n\n");
  const count = exchanges.length;
  const label = count === 1 ? "La question " + first + " et sa réponse" : count + " questions et leurs réponses";
  return [{ label, chars: text.length, text, note: count === 1 ? "" : "Questions " + first + " à " + (first + count - 1), icon: "chat" }, ...parts];
}

/** The memories of the conversations this consultation's voices answered in, each an offer. */
async function memoryOffers(row: Consultation): Promise<{ offers: ContextOffer[]; failed: boolean }> {
  const sources = new Map<string, string>();
  for (const turn of row.turns) for (const answer of turn.answers) if (answer.source?.key) sources.set(answer.source.key, voiceTitle(answer));
  const results = await Promise.allSettled([...sources].map(async ([key, title]) => {
    const items = liveItems((await readArchive(key))?.memory).filter(item => item.state === "active");
    if (!items.length) return undefined;
    const label = "Mémoire de " + title;
    return { id: "memory:" + key, label, icon: "bookmark" as const, note: items.length === 1 ? "1 élément actif" : items.length + " éléments actifs",
      text: contextBlock(label, items.map(item => "- " + kindLabel(item.kind) + " : " + item.text).join("\n")) };
  }));
  return {
    offers: results.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []),
    failed: results.some(result => result.status === "rejected")
  };
}

/** The « Contexte » tab of one voice: what it has, and what may go with its next question. */
export async function voiceContext(row: Consultation, voice: string, engine: Engine): Promise<ContextView> {
  const received = voiceReceived(row, voice);
  const going = continues(previous(row, voice));
  const { offers: memories, failed } = await memoryOffers(row);
  // The last question's other answers: what this voice has not read.
  const lastIndex = row.turns.length - 1;
  const last = row.turns[lastIndex];
  const answers: ContextOffer[] = (last?.answers ?? []).filter(each => voiceOf(each) !== voice && each.markdown.trim()).map(each => {
    const label = "Réponse de " + voiceTitle(each) + " à la question " + (lastIndex + 1);
    return { id: "answer:" + lastIndex + ":" + voiceOf(each), label, icon: "chat", text: contextBlock(label, each.markdown) };
  });
  const decisions: ContextOffer[] = row.decisions?.length
    ? [{ id: "decisions", label: "Décisions confirmées", icon: "stack", note: row.decisions.length === 1 ? "1 décision" : row.decisions.length + " décisions",
      text: contextBlock("Décisions confirmées", row.decisions.map(each => "- " + each).join("\n")) }]
    : [];
  return {
    received,
    ...(received.length ? { receivedNote: !going ? "La prochaine question ouvre une nouvelle conversation : rien de ceci ne sera repris."
      : engine.kind === "relay" ? "Garde ces échanges dans sa propre conversation sur le site."
      : "Ne garde rien lui-même : ses échanges lui sont redonnés à chaque question." } : {}),
    offers: [...answers, ...memories, ...decisions],
    noOffer: failed ? "Certaines mémoires n’ont pas pu être lues." : row.turns.length ? "Aucune mémoire active, aucune décision ni autre réponse à joindre." : "Rien à joindre avant la première question."
  };
}
