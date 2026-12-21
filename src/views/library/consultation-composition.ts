import { listBrins } from "./brins";
import { createFolio, folioBrin, folioText, MAX_ITEMS, MAX_TEXT, MAX_TITLE } from "../../data/folios";
import { renderMarkdown } from "../../shared/markdown-render";
import { action, adjustable } from "./consultation-reader";
import { save as saveDraft, type Consultation } from "./consultations";
import { answerName } from "../../engines/engine";
import type { Brin } from "../../data/schema";

interface Passage { key: string; brin: Brin; name: string }
type Block = Passage | { key: string; brinId: string } | { text: string; section: boolean };


export function composition(drawer: HTMLElement, current: () => Consultation, button: HTMLButtonElement, insert: (text: string) => void) {
  let passages: Passage[] = [];
  let chosen: Block[] = [];
  let title = "";
  let composing = false;
  let revision = 0;
  function resolve(item: Block) {
    if ("brin" in item) return item;
    if ("key" in item) return passages.find(p => p.key === item.key && p.brin.id === item.brinId);
  }
  const markdown = (item: Block) => "text" in item ? (item.section ? "## " : "") + item.text :
    resolve(item)?.brin.markdown ?? "[Brin indisponible]";
  function persist() {
    const row = current();
    if (!row.turns.length) return;
    if (!title && !chosen.length) delete row.draft;
    else row.draft = { title, blocks: chosen.map(b => "brin" in b ? { key: b.key, brinId: b.brin.id } : { ...b }) };
    void saveDraft(row).catch(error => { button.textContent = "Brouillon non enregistré"; button.title = String(error); });
  }
  function hide() {
    drawer.hidden = true;
    drawer.replaceChildren();
  }
  async function refresh() {
    const version = ++revision;
    const sources = new Map<string, string>();
    for (const turn of current().turns) {
      for (const answer of [turn, ...(turn.analysis ?? [])].flatMap(t => t.answers)) {
        if (answer.source) sources.set(answer.source.key, answerName(answer));
      }
    }
    const lists = await Promise.all([...sources].map(async ([key, name]) =>
      (await listBrins(key)).map(brin => ({ key, name, brin }))));
    if (revision !== version) return;
    passages = lists.flat();
    button.textContent = "Brins · " + passages.length;
    if (!drawer.hidden && !drawer.classList.contains("analyst")) show(composing);
  }
  function show(edit: boolean) {
    composing = edit;
    drawer.hidden = false;
    drawer.setAttribute("aria-label", edit ? "Ma composition" : "Brins des conversations");
    drawer.innerHTML = '<div class="compare-bar"></div><div class="passages"></div><div class="compare-bar"></div>';
    adjustable(drawer, "Largeur de la composition");
    const top = drawer.querySelector(".compare-bar")!;
    const bottom = drawer.querySelectorAll(".compare-bar")[1]!;
    const list = drawer.querySelector(".passages")!;
    const close = action("Fermer", hide);
    close.dataset.dismiss = "";
    top.append(action("Brins", () => show(false)), action("Ma composition · " + chosen.length, () => show(true)));
    const adviser = drawer.closest(".consultation")!.querySelector<HTMLButtonElement>("[data-adviser]");
    if (adviser) top.append(action("✧ Analyste", () => adviser.click()));
    top.append(close);
    top.children[edit ? 1 : 0]!.setAttribute("aria-pressed", "true");
    const items = edit ? chosen : passages;
    const field = document.createElement("input");
    field.placeholder = "Titre du folio";
    field.maxLength = MAX_TITLE;
    field.setAttribute("aria-label", field.placeholder);
    field.value = title;
    field.oninput = () => { title = field.value; persist(); };
    if (edit) {
      list.append(field);
      const addText = (section: boolean) => {
        if (chosen.length >= MAX_ITEMS) return;
        chosen.push({ section, text: "" });
        persist();
        show(true);
        drawer.querySelectorAll("textarea").item(drawer.querySelectorAll("textarea").length - 1)?.focus();
      };
      bottom.append(action("+ Note", () => addText(false)), action("+ Section", () => addText(true)));
    }
    if (!items.length) {
      const help = document.createElement("p");
      help.textContent = edit ? "Ajoutez des passages depuis l’onglet Brins." : "Sélectionnez un passage dans une réponse archivée, puis utilisez le marque-page.";
      list.append(help);
    }
    items.forEach((item, index) => {
      const card = document.createElement("section");
      const passage = resolve(item);
      if (passage) {
        const source = document.createElement("a");
        source.href = "?key=" + encodeURIComponent(passage.key) + "&brin=" + encodeURIComponent(passage.brin.id);
        source.target = "_blank";
        source.rel = "noopener";
        source.textContent = passage.name + " ↗";
        const text = document.createElement("p");
        text.textContent = passage.brin.quote.exact;
        card.append(source, text);
      } else if ("key" in item) {
        card.textContent = "Brin indisponible · restaurez la conversation ou retirez ce bloc.";
      } else {
        const note = document.createElement("textarea");
        note.placeholder = item.section ? "Titre de section" : "Votre note";
        note.setAttribute("aria-label", note.placeholder);
        note.maxLength = item.section ? MAX_TITLE : MAX_TEXT;
        note.rows = item.section ? 1 : 3;
        note.value = item.text;
        note.oninput = () => { item.text = note.value; persist(); };
        card.append(note);
      }
      if (edit) {
        const shift = (step: number) => {
          chosen.splice(index, 1);
          chosen.splice(index + step, 0, item);
          persist();
          show(true);
        };
        const up = action("↑", () => shift(-1));
        const down = action("↓", () => shift(1));
        up.disabled = !index;
        down.disabled = index === items.length - 1;
        card.append(up, down, action("Retirer", () => { chosen.splice(index, 1); persist(); show(true); }));
      } else if ("brin" in item) {
        const added = chosen.some(p => resolve(p)?.brin.id === item.brin.id && "key" in p && p.key === item.key);
        const add = action(added ? "Ajouté" : "+ Composition", () => { chosen.push(item); persist(); show(false); });
        add.disabled = added || chosen.length >= MAX_ITEMS;
        card.append(add, action("Insérer", () => { insert(item.brin.markdown + "\n"); hide(); }));
      }
      list.append(card);
    });
    if (edit && items.length) {
      const save = action("Créer le folio", async () => {
        if (!title.trim()) { field.focus(); return; }
        if (chosen.some(p => "text" in p && !p.text.trim())) { alert("Complétez ou retirez les blocs vides."); return; }
        if (chosen.some(p => "key" in p && !resolve(p))) { alert("Un brin est indisponible."); return; }
        save.disabled = true;
        try {
          const saved = await createFolio(title, chosen.map(p => "key" in p ? folioBrin(p.key, resolve(p)!.brin.id) : folioText(markdown(p))));
          if (current() !== row) return;
          chosen = [];
          title = "";
          persist();
          if (bottom.isConnected) show(true);
          if (!drawer.hidden && !drawer.classList.contains("analyst")) drawer.querySelector(".passages")?.append("Folio créé · " + saved.title);
        } catch (error) { alert(String(error)); }
        finally { save.disabled = false; }
      });
      const row = current();
      const content = () => items.map(markdown).join("\n\n");
      bottom.append(action("Aperçu", () => {
        const heading = document.createElement("h2");
        heading.textContent = title || "Aperçu du folio";
        list.replaceChildren(action("← Modifier", () => show(true)), heading, renderMarkdown(content()));
        list.scrollTop = 0;
      }), action("Copier", async () => {
        try { await navigator.clipboard.writeText(content()); }
        catch (error) { alert(String(error)); }
      }), save);
    }
  }
  const reload = () => { void refresh().catch(() => { button.textContent = "Brins indisponibles"; }); };
  drawer.closest(".consultation")!.addEventListener("consultation-brin", reload);
  return { hide, show, reload, text: () => chosen.map(markdown).join("\n\n"), reset() {
    hide();
    chosen = structuredClone(current().draft?.blocks ?? []);
    title = current().draft?.title ?? "";
    passages = [];
    reload();
  } };
}
