export interface CodeBlock {
  language?: string;
  filename?: string;
  code: string;
}

export function extractCodeBlock(pre: Element): CodeBlock {
  const codeElement = pre.querySelector("code") ?? pre;
  const languageClass = Array.from(codeElement.classList).find((name) =>
    /^(language-|lang-)/.test(name)
  );
  const language = languageClass?.replace(/^(language-|lang-)/, "");
  const filename =
    pre.getAttribute("data-filename") ??
    pre.querySelector("[data-filename]")?.getAttribute("data-filename") ??
    undefined;
  return {
    code: codeElement.textContent ?? "",
    ...(language ? { language } : {}),
    ...(filename ? { filename } : {})
  };
}
