import { typedQuestionHtml } from "../../render/typed-markdown";
import { bindAnswerBrins } from "./brin-reader";
import { readArchive } from "../../data/store";
import { evaluateDilExpression } from "../../render/chatgpt/dil-expression";
import { sanitizeHtml } from "../../render/html-sanitizer";
import { renderMarkdown, WHOLE } from "../../shared/markdown-render";
import { messageHtml } from "../export/html-exporter";
import { activateContent } from "../export/reader";
import { liveResponse, markArchived } from "./live-writer";
import { sourceMessage, type Answer } from "./consultations";
import type { RelayProgress } from "./relay";

function mountContent(message: HTMLElement) {
  const dialog = document.createElement("dialog");
  dialog.onclick = () => dialog.close();
  dialog.onclose = () => dialog.replaceChildren();
  message.append(dialog);
  activateContent(message, dialog, evaluateDilExpression);
}

export function mountQuestion(question: HTMLElement, text: string) {
  question.classList.add("user", "message");
  const section = question.querySelector("section")!;
  const formatted = typedQuestionHtml(text, "");
  if (formatted) section.innerHTML = formatted;
  else section.append(renderMarkdown(text));
  mountContent(question);
}

// One read per source while a consultation opens. Retain neither archives nor stale snapshots.
const reads = new Map<string, ReturnType<typeof readArchive>>();
async function archivedHtml(answer: Answer) {
  const key = answer.source?.key;
  if (!key || answer.state !== "saved" || !answer.markdown.trim()) return;
  let read = reads.get(key);
  if (!read) {
    read = readArchive(key).finally(() => reads.delete(key));
    reads.set(key, read);
  }
  const archive = await read;
  if (!archive) return;
  const message = sourceMessage(archive, answer);
  if (!message && answer.source?.messageId && archive.provider === (answer.site ?? "brinfolio")) {
    const original = archive.messages.find(each => each.id === answer.source?.messageId && each.role === "assistant");
    if (original) return { archive, id: original.id, html: "" };
  }
  if (message) return { archive, id: message.id, html: sanitizeHtml(messageHtml(message, archive.icons)) };
}

export function streamAnswer(body: HTMLElement, answer: Answer, measure?: () => void) {
  const article = body.closest("article")!;
  article.classList.add("message", "assistant");
  let writer: ReturnType<typeof liveResponse> | undefined;
  const repair = article.querySelector<HTMLButtonElement>(".compare-repair");
  let generation = 0;
  let previous = "";
  let finalHtml = "";
  let animation: Promise<void> | undefined;

  function display(match: Awaited<ReturnType<typeof archivedHtml>>) {
    const html = match?.html || (finalHtml && sanitizeHtml(finalHtml));
    const top = body.scrollTop;
    const pinned = !!writer && body.scrollHeight - body.clientHeight - top <= 8;
    if (html) body.innerHTML = html;
    else if (writer || !body.hasChildNodes()) body.replaceChildren(renderMarkdown(answer.markdown, document, WHOLE));
    if (match) {
      if (match.html) bindAnswerBrins(article, match.archive, match.id);
      const link = article.querySelector<HTMLAnchorElement>(".compare-actions > a");
      if (link) {
        link.href = "?" + new URLSearchParams({ key: match.archive.key, m: match.id });
        link.textContent = match.html ? "Voir le message" : "Voir le message actuel";
      }
    }
    if (!match?.html && answer.state === "saved") {
      if (repair) repair.hidden = false;
      const status = article.querySelector("small[role=status]");
      if (status) status.textContent = "Copie conservée · source modifiée ou indisponible";
    }
    mountContent(article);
    const tools = article.querySelector(":scope > .bf-message-tools");
    const footer = article.querySelector(":scope > .compare-actions");
    if (tools && footer) footer.prepend(tools);
    body.scrollTop = pinned ? body.scrollHeight : top;
    measure?.();
  }

  async function restore(version: number) {
    const source = archivedHtml(answer).catch(() => undefined);
    await animation;
    const match = await source;
    if (!body.isConnected || version !== generation) return;
    display(match);
    if (writer && answer.state === "saved") markArchived(article);
  }

  return (step?: RelayProgress) => {
    ++generation;
    if (repair) {
      const issue = answer.state === "failed" || answer.state === "unsaved" || answer.state === "pending" ||
        (answer.state === "saved" && !answer.markdown.trim());
      repair.hidden = !!step || !issue;
    }
    const changed = previous !== answer.markdown;
    previous = answer.markdown;
    if (step) {
      article.classList.add("live");
      article.classList.toggle("awaiting", !previous);
      if (step.phase === "writing") {
        finalHtml = step.html || "";
        if (!writer && typeof window.requestAnimationFrame === "function" && !body.closest("[hidden]")) {
          animation = new Promise<void>(resolve => {
            writer = liveResponse(body, { scrollInside: true, onFinish: resolve });
          });
        }
        if (writer) writer.write(finalHtml, previous);
        else if (changed) body.replaceChildren(renderMarkdown(previous, document, WHOLE));
      }
      if (step.phase === "saving") writer?.finish();
      return;
    }
    article.classList.remove("awaiting");
    if (changed) {
      finalHtml = "";
      writer?.write("", previous);
    }
    if (!writer && !previous && !finalHtml) return;
    if (writer) writer.finish();
    else if (changed || !body.hasChildNodes()) body.replaceChildren(renderMarkdown(previous, document, WHOLE));
    void restore(generation);
  };
}
