import type { Engine } from "../../engines/engine";
import { accompanying, listFils } from "../../data/fils";
import { catchUpMessage, conversationLine, siteThread, unseen } from "../../data/held-conversations";
import { kindLabel, liveItems } from "../../data/memory";
import type { StoredArchive } from "../../data/schema";
import { contextBlock, type ContextOffer, type ContextPart, type ContextView } from "./engine-context";
import { plannedSend } from "./memory-send";

const messages = (count: number) => count === 1 ? "1 message" : count + " messages";

/** The blocks joined to the questions this moteur answered here, as each reply recorded them. */
function joinedBefore(archive: StoredArchive | undefined, engine: Engine): ContextPart[] {
  return (archive?.messages ?? []).flatMap((each, index) => each.role === "assistant" && each.engine?.id === engine.id
    ? (each.context ?? []).map(part => ({ label: part.label, chars: part.chars, note: "Avec le message " + index, icon: "clip" as const }))
    : []);
}

/** What may be joined from a conversation: its brins, and, for a moteur not given them anyway, its memory and fils. */
async function archiveOffers(known: StoredArchive | undefined, memory: boolean): Promise<ContextOffer[]> {
  const offers: ContextOffer[] = [];
  // Brins kept from this conversation: the passages the person chose, word for word.
  const brins = (known?.brins ?? []).filter(brin => !brin.deleted && brin.markdown.trim());
  if (brins.length) {
    const label = "Brins retenus de cette conversation";
    offers.push({ id: "brins", label, icon: "bookmark", note: brins.length === 1 ? "1 brin" : brins.length + " brins",
      text: contextBlock(label, brins.map(brin => "- " + brin.markdown.trim().replace(/\n/g, "\n  ") + (brin.note ? "\n  Note : " + brin.note : "")).join("\n")) });
  }
  if (!memory) return offers;
  const items = liveItems(known?.memory).filter(item => item.state === "active");
  if (items.length) {
    const label = "Mémoire de la conversation";
    offers.push({ id: "memory", label, icon: "bookmark", note: items.length === 1 ? "1 élément actif" : items.length + " éléments actifs",
      text: contextBlock(label, items.map(item => "- " + kindLabel(item.kind) + " : " + item.text).join("\n")) });
  }
  const fils = known ? accompanying(await listFils(), known.key, known.memory?.links) : [];
  if (fils.length) {
    const label = "Fils liés";
    offers.push({ id: "fils", label, icon: "stack", note: fils.length === 1 ? "1 fil" : fils.length + " fils",
      text: contextBlock(label, fils.map(fil => "- " + fil.statement).join("\n")) });
  }
  return offers;
}

/**
 * A site in its own conversation (one captured, or begun on it): it has all of it. Its memory, fils
 * and brins may be joined, as the conversation's own on the site does not hold them.
 */
export async function siteOwnContext(known: StoredArchive | undefined): Promise<ContextView> {
  const line = known ? conversationLine(known) : [];
  return {
    received: line.length ? [{ label: "Toute la conversation", icon: "chat", chars: line.reduce((sum, each) => sum + each.content.length, 0),
      note: messages(line.length) + ", dans sa propre conversation sur le site" }] : [],
    ...(line.length ? { receivedNote: "C’est sa propre conversation : il l’a toute." } : {}),
    automatic: [],
    automaticNote: "Seule votre question partira.",
    offers: await archiveOffers(known, true),
    noOffer: known ? "Ni brin, ni mémoire, ni fil lié à joindre." : "Une nouvelle conversation : rien à joindre encore."
  };
}

/**
 * The « Contexte » tab of a moteur in a conversation held here (docs/memoire.md). A site keeps what
 * it read in its own conversation and is given back what it missed; a moteur without a dialogue keeps
 * nothing and is given, with each question, what fits of the conversation, its memory before it.
 * What the person may join: what does not go anyway.
 */
export async function talkContext(engine: Engine, known: StoredArchive | undefined, origin: StoredArchive | undefined,
  pending: { continues?: { key: string; messageId?: string } } = {}): Promise<ContextView> {
  const held = known ?? ({ conversation: { ...(pending.continues ? { continues: pending.continues } : {}) }, messages: [] } as unknown as StoredArchive);
  const line = conversationLine(held, origin);
  const joined = joinedBefore(known, engine);
  const site = engine.kind === "relay";
  const offers = await archiveOffers(known, site);

  if (site) {
    const thread = known ? siteThread(known, engine.id, engine.site!, origin) : undefined;
    const seenAt = thread ? line.findIndex(each => each.id === thread.seen) + 1 : 0;
    const seen = line.slice(0, Math.max(0, seenAt));
    const received: ContextPart[] = seen.length ? [{
      label: seen.length === line.length ? "Toute la conversation" : "Messages 1 à " + seen.length, icon: "chat",
      chars: seen.reduce((sum, each) => sum + each.content.length, 0), note: messages(seen.length) + ", lus dans sa conversation sur le site"
    }] : [];
    const missing = unseen(line, thread);
    const detail = missing.length ? catchUpMessage(missing, "", !thread).trim() : "";
    return {
      received: [...received, ...joined],
      ...(received.length || joined.length ? { receivedNote: "Le garde dans sa propre conversation sur le site." } : {}),
      automatic: missing.length ? [{ label: thread ? "Les " + messages(missing.length) + " qu’il n’a pas vus" : "Toute la conversation (" + messages(missing.length) + ")",
        chars: detail.length, text: detail, icon: "range" }] : [],
      automaticNote: missing.length ? "Partent d’office avant votre question, repliés dans son archive." : "Il a tout vu : seule votre question partira.",
      offers,
      noOffer: known ? "Ni brin, ni mémoire, ni fil lié à joindre." : "Une nouvelle conversation : rien à joindre encore."
    };
  }

  // A moteur without a dialogue: what it is given each time, as planned now.
  const automatic: ContextPart[] = [];
  if (known && line.length) {
    const plan = await plannedSend(engine, known, origin, "");
    // Each block under its name: what a machine understood, what the person holds as established, what is recalled.
    if (plan.memoryText) automatic.push({ label: "Mémoire de la conversation", chars: plan.memoryText.length, text: plan.memoryText, icon: "bookmark",
      note: "ce qu’une machine en a compris" });
    if (plan.knowledgeText) automatic.push({ label: "Ce que vous en avez retenu", chars: plan.knowledgeText.length, text: plan.knowledgeText, icon: "stack",
      note: "brins des messages qui ne partent plus, fils liés" });
    if (plan.recalledText) automatic.push({ label: "Passages rappelés", chars: plan.recalledText.length, text: plan.recalledText, icon: "bookmark",
      note: plan.recalled.length + (plan.recalled.length > 1 ? " passages anciens repris" : " passage ancien repris") });
    const kept = plan.history.filter(each => each.role !== "system");
    if (plan.kept) {
      automatic.push({ label: plan.cut ? "Les " + messages(plan.kept) + " les plus récents" : "Toute la conversation (" + messages(plan.kept) + ")", icon: "chat",
        chars: kept.reduce((sum, each) => sum + each.content.length, 0), ...(plan.cut ? { note: "Les " + plan.cut + " premiers ne partent pas" } : {}) });
    }
  }
  return {
    received: joined,
    receivedNote: "Ne garde rien d’un message à l’autre : la conversation lui est redonnée à chaque question." +
      (joined.length ? " Les blocs joints ci-dessous n’ont accompagné que leur message." : ""),
    automatic,
    ...(automatic.length ? { automaticNote: "Partent d’office avant votre question, dans la limite de ce qu’il lit." } : {}),
    offers,
    noOffer: known ? "Aucun brin retenu dans cette conversation. Sa mémoire et ses fils partent déjà d’office." : "Une nouvelle conversation : rien à joindre encore."
  };
}
