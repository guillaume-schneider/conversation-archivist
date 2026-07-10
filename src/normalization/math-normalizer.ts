export function extractMathText(element: Element): string | undefined {
  const annotation = element.querySelector("annotation[encoding='application/x-tex']");
  if (annotation?.textContent?.trim()) return annotation.textContent.trim();
  const tex = element.getAttribute("data-tex") ?? element.getAttribute("aria-label");
  if (tex?.trim()) return tex.trim();
  const text = element.textContent?.trim();
  return text || undefined;
}
