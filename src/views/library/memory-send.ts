import type { Engine } from "../../engines/engine";
import { listFils } from "../../data/fils";
import { conversationLine } from "../../data/held-conversations";
import { contextSize, planSend, sendBudget, type SendPlan } from "../../data/memory";
import type { StoredArchive } from "../../data/schema";
import { engineGroup } from "./who-answers";

/** What a moteur that keeps no dialogue reads of this conversation before the question (docs/memoire.md). */
export async function plannedSend(engine: Engine, archive: StoredArchive, origin: StoredArchive | undefined, question: string): Promise<SendPlan> {
  const linked = new Set(archive.memory?.links ?? []);
  const fils = linked.size ? (await listFils()).filter(fil => linked.has(fil.id)).map(fil => fil.statement) : [];
  return planSend({
    line: conversationLine(archive, origin),
    question,
    ...(archive.memory ? { memory: archive.memory } : {}),
    ...(archive.brins ? { brins: archive.brins } : {}),
    fils,
    budget: engineBudget(engine)
  });
}

export function engineBudget(engine: Engine): number {
  return sendBudget(contextSize(engine, engineGroup(engine) === "local"));
}

export const tokenCount = (tokens: number) => tokens.toLocaleString("fr-FR");

/**
 * The person's choice when the conversation no longer fits, with its reason: the recommended way
 * first. Undefined when nothing needs asking (all of it fits, or what is left out is covered).
 */
export function cutQuestion(engine: Engine, plan: SendPlan): { title: string; text: string[]; ok: string } | undefined {
  if (!plan.uncovered) return undefined;
  const kept = plan.kept ? "les " + plan.kept + " derniers messages tels quels" : "seulement votre question";
  const memory = plan.memoryText ? ", avec la mémoire de la conversation" : "";
  return {
    title: "La conversation dépasse ce que « " + engine.name + " » peut lire",
    text: [
      "« " + engine.name + " » lit environ " + tokenCount(plan.budget) + " tokens avant de répondre ; la conversation entière en ferait " + tokenCount(plan.whole) + ".",
      "Recommandé : envoyer " + kept + memory + ". Les " + plan.cut + " premiers messages restent dans l’archive" +
        (plan.recalled.length ? " ; " + plan.recalled.length + " passage" + (plan.recalled.length > 1 ? "s" : "") + " ancien" + (plan.recalled.length > 1 ? "s" : "") + " proche" + (plan.recalled.length > 1 ? "s" : "") + " de votre question " + (plan.recalled.length > 1 ? "sont repris" : "est repris") + " mot pour mot." : "."),
      "Pour que la mémoire couvre ce début, ouvrez « Mémoire » et lancez « Examiner la conversation » : chaque changement vous sera proposé avec sa raison."
    ],
    ok: plan.kept ? "Envoyer les " + plan.kept + " derniers messages" : "Envoyer la question seule"
  };
}

/** What goes, in a few words, for the line under the field. */
export function planSummary(plan: SendPlan): string {
  if (!plan.cut) return "";
  return plan.kept + " derniers messages" + (plan.memoryText ? " + mémoire" : "") + (plan.recalled.length ? " + " + plan.recalled.length + " rappel" + (plan.recalled.length > 1 ? "s" : "") : "");
}
