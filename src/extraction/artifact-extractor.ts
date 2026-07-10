import { htmlToMarkdown } from "../normalization/markdown-converter";
import { sanitizeHtml } from "../normalization/html-sanitizer";
import type { ArchivedArtifact, ArchivedMessage } from "../shared/schema";
import { stableId, textOf } from "../shared/utils";
import type { AdapterSelectors } from "../adapters/types";

export function extractArtifactsFromMessages(messages: ArchivedMessage[], selectors: AdapterSelectors): ArchivedArtifact[] {
  const artifacts: ArchivedArtifact[] = [];
  for (const message of messages) {
    const wrapper = findMessageWrapper(message);
    if (!wrapper) continue;
    const candidates = selectors.artifactCandidates.flatMap((selector) => Array.from(wrapper.querySelectorAll(selector)));
    for (const element of candidates) {
      const rawHtml = element.innerHTML;
      const html = sanitizeHtml(rawHtml);
      const language = element.getAttribute("data-language") ?? undefined;
      const artifact: ArchivedArtifact = {
        id: stableId("artifact", artifacts.length),
        messageId: message.id,
        title: element.getAttribute("aria-label") ?? element.getAttribute("data-title") ?? textOf(element).slice(0, 80),
        artifactType: element.getAttribute("data-artifact-type") ?? "unknown",
        text: textOf(element),
        markdown: htmlToMarkdown(html),
        html,
        rawHtml,
        warnings: rawHtml ? [] : ["ARTIFACT_CONTENT_EMPTY_OR_INACCESSIBLE"]
      };
      if (language) artifact.language = language;
      artifacts.push(artifact);
      message.artifactRefs.push(artifact.id);
    }
  }
  return artifacts;
}

function findMessageWrapper(message: ArchivedMessage): Element | undefined {
  const raw = message.rawHtml;
  if (!raw) return undefined;
  return Array.from(document.querySelectorAll("[data-message-id], article, [data-testid]")).find(
    (element) => element.innerHTML === raw || element.innerHTML.includes(raw.slice(0, 200))
  );
}
