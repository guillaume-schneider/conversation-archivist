import type { Engine } from "../../engines/engine";
import { accompanying, listFils, type Fil } from "../../data/fils";
import { conversationLine } from "../../data/held-conversations";
import { contextSize, planSend, sendBudget, type SendPlan } from "../../data/memory";
import type { StoredArchive } from "../../data/schema";
import { engineGroup } from "./who-answers";

/**
 * The fils that go with a conversation, as they are sent: the validated ones, and those to check,
 * said so. A fil proposed, replaced or dropped is not what the person holds as established.
 */
export function sentFils(fils: Fil[], archive: Pick<StoredArchive, "key" | "memory">): string[] {
  return accompanying(fils, archive.key, archive.memory?.links).flatMap(fil =>
    fil.status === "validated" ? [fil.statement] : fil.status === "to-check" ? [fil.statement + " (à vérifier)"] : []);
}

/** What a moteur that keeps no dialogue reads of this conversation before the question (docs/memoire.md). */
export async function plannedSend(engine: Engine, archive: StoredArchive, origin: StoredArchive | undefined, question: string): Promise<SendPlan> {
  const fils = sentFils(await listFils(), archive);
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
  const memory = plan.memoryText || plan.knowledgeText ? ", avec " + [plan.memoryText ? "la mémoire de la conversation" : "", plan.knowledgeText ? "ce que vous en avez retenu" : ""].filter(Boolean).join(" et ") : "";
  return {
    title: "La conversation dépasse ce que « " + engine.name + " » peut lire",
    text: [
      "« " + engine.name + " » lit environ " + tokenCount(plan.budget) + " tokens avant de répondre ; la conversation entière en ferait " + tokenCount(plan.whole) + ".",
      "Recommandé : envoyer " + kept + memory + ". Les " + plan.cut + " premiers messages restent dans l’archive" +
        (plan.recalled.length ? " ; " + plan.recalled.length + " passage" + (plan.recalled.length > 1 ? "s" : "") + " ancien" + (plan.recalled.length > 1 ? "s" : "") + " proche" + (plan.recalled.length > 1 ? "s" : "") + " de votre question " + (plan.recalled.length > 1 ? "sont repris" : "est repris") + " mot pour mot." : "."),
      "Pour que la mémoire couvre ce début, ouvrez « Mémoire » et lancez « Mettre à jour la mémoire » : ce qui tient appuyé sur ses passages y entre, et chaque passe peut être annulée."
    ],
    ok: plan.kept ? "Envoyer les " + plan.kept + " derniers messages" : "Envoyer la question seule"
  };
}

/** What goes, in a few words, for the line under the field. */
export function planSummary(plan: SendPlan): string {
  if (!plan.cut) return "";
  return plan.kept + " derniers messages" + (plan.memoryText ? " + mémoire" : "") + (plan.knowledgeText ? " + connaissance" : "") + (plan.recalled.length ? " + " + plan.recalled.length + " rappel" + (plan.recalled.length > 1 ? "s" : "") : "");
}
