/**
 * Answers the archives page's questions (#ask-dialog) as a person would: by its buttons.
 * `answer` gets the question's title and words, and says whether to go ahead (yes by default).
 */
export function answerQuestions(page, answer = () => true) {
  const doc = page.document;
  const watch = () => {
    const dialog = doc.getElementById("ask-dialog");
    if (!dialog) return void page.setTimeout(watch, 5);
    new page.MutationObserver(() => {
      if (!dialog.hasAttribute("open")) return;
      const question = doc.getElementById("ask-title").textContent + "\n\n" + doc.getElementById("ask-text").textContent;
      const go = answer(question);
      page.setTimeout(() => doc.getElementById(go ? "ask-ok" : "ask-cancel").click(), 0);
    }).observe(dialog, { attributes: true, attributeFilter: ["open"] });
  };
  watch();
}
