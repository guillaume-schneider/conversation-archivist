import { extractCodeBlock } from "./code-normalizer";
import { extractMathText } from "./math-normalizer";
import { tableToMarkdown } from "./table-normalizer";
import { escapeMarkdown, isFaviconUrl } from "../shared/utils";

export function htmlToMarkdown(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  return renderChildren(template.content).replace(/\n{3,}/g, "\n\n").trim();
}

function renderChildren(parent: ParentNode): string {
  return Array.from(parent.childNodes).map(renderNode).join("");
}

function renderNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  switch (tag) {
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return `\n\n${"#".repeat(Number(tag[1]))} ${renderChildren(element).trim()}\n\n`;
    case "p":
    case "div":
      return `\n\n${renderChildren(element).trim()}\n\n`;
    case "br":
      return "\n";
    case "strong":
    case "b":
      return `**${renderChildren(element)}**`;
    case "em":
    case "i":
      return `_${renderChildren(element)}_`;
    case "code":
      if (element.closest("pre")) return element.textContent ?? "";
      return `\`${(element.textContent ?? "").replace(/`/g, "\\`")}\``;
    case "pre": {
      const block = extractCodeBlock(element);
      return `\n\n\`\`\`${block.language ?? ""}\n${block.code.replace(/\n?$/, "\n")}\`\`\`\n\n`;
    }
    case "a": {
      const href = element.getAttribute("href");
      const label = renderChildren(element).trim() || href || "";
      return href ? `[${label}](${href})` : label;
    }
    case "ul":
      return renderList(element, false);
    case "ol":
      return renderList(element, true);
    case "li":
      return renderChildren(element).trim();
    case "blockquote":
      return `\n\n${renderChildren(element)
        .trim()
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n")}\n\n`;
    case "table":
      return `\n\n${tableToMarkdown(element as HTMLTableElement)}\n\n`;
    case "img": {
      const alt = escapeMarkdown(element.getAttribute("alt") ?? "");
      const src = element.getAttribute("src") ?? "";
      return src && !isFaviconUrl(src) ? `![${alt}](${src})` : "";
    }
    case "math":
      return `$${extractMathText(element) ?? ""}$`;
    default:
      return renderChildren(element);
  }
}

function renderList(element: Element, ordered: boolean): string {
  const items = Array.from(element.children).filter((child) => child.tagName.toLowerCase() === "li");
  return `\n${items
    .map((item, index) => `${ordered ? `${index + 1}.` : "-"} ${renderChildren(item).trim()}`)
    .join("\n")}\n`;
}
