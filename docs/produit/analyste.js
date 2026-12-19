// Dialogue de démonstration. La simulation utilise uniquement les extraits et règles de cet exemple.
const chatLog = $("#log"), chatField = $("#chat-text"), scope = $("#scope");
const messages = [];
const memoryKey = "brinfolio.demo.support.decisions.v1";
let decisions = [], tabMemory = false, focusSource = null, enabled = true;
let custom = [];
try {
  const values = JSON.parse(sessionStorage.getItem(memoryKey) || "[]");
  if (Array.isArray(values)) decisions = values.filter(item => typeof item==="string");
  tabMemory = true;
} catch { /* Le lecteur fonctionne aussi quand le navigateur interdit le stockage local. */ }

function saveDecisions() {
  if (tabMemory) {
    try { sessionStorage.setItem(memoryKey,JSON.stringify(decisions)); }
    catch { tabMemory=false; }
  }
  $("#memory").textContent="Décisions · "+decisions.length;
}
function editDecision(text="",index=-1) {
  showDialog(index<0?"Mémoriser une décision":"Modifier la décision");
  $("#content").innerHTML=`<small>Pour cette consultation uniquement. Ce texte ne sera ajouté ni au folio ni aux relances sans action de votre part.</small>
    <p><label for="decision-text">Formulation à retenir</label><textarea rows="4" id="decision-text"></textarea></p>
    <button class="solid" id="confirm-decision">Confirmer</button>`;
  const field=$("#decision-text");
  field.value=text;
  field.oninput=()=>$("#confirm-decision").disabled=!field.value.trim();
  field.oninput(); field.focus();
  $("#confirm-decision").onclick=()=>{
    const value=field.value.trim();
    if (!value) return;
    if(index>=0) decisions[index]=value;
    else if(!decisions.includes(value)) decisions.push(value);
    saveDecisions();
    $("dialog").close();
    showMemory();
  };
}
function showMemory() {
  showDialog("Décisions de la consultation");
  $("#content").innerHTML=`<p>Ces décisions accompagnent vos prochaines questions à l’Analyste, quel que soit le contexte choisi.</p>
    <small>${tabMemory?"Conservées dans cet onglet, même après rechargement.":"Stockage indisponible. Conservées jusqu’au rechargement."} Une modification ne réécrit pas les anciens échanges.</small>
    ${decisions.map((value,i)=>`<div class="memory-row" data-index="${i}"><p>${safe(value)}</p>
      <button data-memory="edit">Modifier</button><button data-memory="copy">＋ Folio</button><button data-memory="forget">Oublier</button></div>`).join("")}
    <p><button id="new-decision" class="solid">＋ Nouvelle décision</button></p>`;
  $("#new-decision").onclick=()=>{ $("dialog").close();editDecision(); };
  for (const button of all("[data-memory]")) button.onclick=()=>{
    const i=Number(button.closest(".memory-row").dataset.index);
    $("dialog").close();
    if(button.dataset.memory==="edit") editDecision(decisions[i],i);
    if(button.dataset.memory==="copy") insertPiece({kind:"note",text:decisions[i],origin:"Ma décision"});
    if(button.dataset.memory==="forget") {decisions.splice(i,1);saveDecisions();showMemory();}
  };
}
$("#memory").onclick=showMemory;
saveDecisions();

function setAnalystEnabled(value) {
  enabled=value;
  $("#to-chat").disabled=!value;
  $("#advise").disabled=$("#suggest").disabled=!value;
  if (!value) showPane(false);
  updateMode();
}
function contexts(selected) {
  scope.innerHTML=turns.map((t,i)=>`<option value="turn-${i}">Question ${i+1} · ${records(i).length>1 ? records(i).length+" réponses" : "Aparté avec Claude"}</option>`).join("")+
    '<option value="common">Consultation · hors aparté</option><option value="folio">Folio en cours</option>'+
    '<option value="saved">Bibliothèque de brins de la démo</option><option value="custom">Sélection personnalisée…</option>'+
    (focusSource ? `<option value="source">${focusSource.quote?"Passage":"Réponse"} · ${sourceName(focusSource)}</option>` : "");
  scope.value=selected || "turn-"+current();
  refreshScope();
}
function contextData() {
  const key=scope.value;
  if (key==="common") return {t:0,rows:[...records(0),...records(2)],hint:"Questions 1 et 3 · 10 réponses communes"};
  if (key==="custom") return {t:custom[0]?.t??0,rows:custom,hint:custom.map(sourceName).join(", ") || "Aucune réponse choisie"};
  if (key==="saved") return {t:current(),rows:[...saved.values()].map(p=>({...p,pro:"Brin retenu pendant la consultation.",con:"Confirmer que la citation s’applique au cas étudié."})),hint:"Brins retenus dans cette page uniquement"};
  if (key==="folio") return {t:current(),rows:folio.filter(p=>p.kind==="brin").map(p=>({...p,pro:"Passage retenu dans le folio.",con:"Vérifier sa portée avant publication."})),hint:$("#folio-title").value,notes:folio.filter(p=>p.kind==="note"&&p.text.trim()).map(p=>p.text)};
  if (key==="source") {
    const {t,id,quote}=focusSource;
    const source=records(t).find(r=>r.id===id);
    return {t,rows:quote?[{t,id,text:quote,pro:"Extrait choisi pour la discussion.",con:"Le passage seul ne suffit pas à vérifier cette proposition."}]:[source],hint:quote||turns[t].title};
  }
  const t=Number(key.slice(5));
  return {t,rows:records(t),hint:turns[t].title};
}
function refreshScope() {
  const {hint}=contextData();
  $("#scope-hint").innerHTML=hint.length>95?`<details><summary>${safe(hint.slice(0,68))}…</summary>${safe(hint)}</details>`:safe(hint);
  if(scope.value==="custom") {
    const edit=document.createElement("button");
    edit.textContent="Modifier";
    edit.onclick=()=>scope.onchange();
    $("#scope-hint").append(edit);
  }
  $("#ideas").innerHTML=["Comparer","Limites","Brins","Relance","Décisions"].map(label=>`<button>${label}</button>`).join("");
  if (!messages.length) chatLog.innerHTML=`<div class="agent"><strong>✧ Analyste</strong>
    <p>Que voulez-vous retenir pour votre plan de révision ?</p>
    <p>Je peux comparer les propositions, signaler un risque ou préparer une sélection de brins.</p>
    <small>Exemple interactif avec réponses simulées. Aucun texte n’est transmis à un modèle.</small></div>`;
}
scope.onchange=()=>{
  refreshScope();
  if(scope.value!=="custom") return;
  const rows=turns.flatMap((_,i)=>records(i));
  showDialog("Choisir les réponses");
  $("#content").innerHTML=rows.map((p,i)=>`<label><input type="checkbox" value="${i}" ${custom.some(c=>c.key===p.key)?"checked":""}>
    ${sourceName(p)} · ${p.title}${p.t===1?" (aparté)":""}</label>`).join("")+
    '<button id="use-sources" class="solid">Utiliser la sélection</button>';
  $("#use-sources").onclick=()=>{
    custom=all("#content :checked").map(el=>rows[el.value]);
    $("dialog").close();refreshScope();
  };
};
function openChat(selected) {
  if(!enabled) return configure(current());
  showPane(true);
  contexts(selected || scope.value);
  chatLog.scrollTop=chatLog.scrollHeight;
  if(!narrow.matches) chatField.focus({preventScroll:true});
}
function discussSource(t,id,quote) {
  if(!enabled) return configure(t);
  focusSource={t,id,quote};
  openChat("source");
}
$("#to-chat").onclick=()=>openChat();
document.querySelector("#adviser").onclick=()=>openChat();
$("#chat-settings").onclick=()=>configure(contextData().t);
$("#clear-log").onclick=()=>{
  if (!messages.length && !chatField.value) return;
  showDialog("Effacer le dialogue ?");
  $("#content").innerHTML='<p>Le brouillon et les échanges avec l’Analyste seront effacés. Les décisions confirmées, les brins et le folio seront conservés.</p><button id="confirm-clear">Effacer</button>';
  $("#confirm-clear").onclick=()=>{
    messages.length=0; chatField.value=""; chatField.oninput();
    $("dialog").close(); refreshScope();
  };
};

// Une relance courte reprend les sources de la précédente réponse dans ce même périmètre.
function simulate(question) {
  const {t,rows,notes}=contextData();
  const label=scope.selectedOptions[0].textContent;
  const query=normalize(question);
  const recent=messages.at(-1);
  const chosen=rows.filter(p=>query.includes(providers[p.id].toLowerCase()));
  const followUp=/^(et |pourquoi|developpe|approfondis|precise|reformule)/.test(query);
  const candidates=chosen.length?chosen:followUp && recent?.context===label && recent.sources.length?
    rows.filter(p=>recent.sources.some(r=>r.id===p.id && r.t===p.t && r.text===p.text)):rows;
  const useful=candidates.filter(p=>!dismissed.has(p.key));
  const sources=(useful.length?useful:candidates).slice(0,3);
  const result={question,context:label,sources,action:"note",text:""};
  const decisionText=decisions.map(item=>"• "+item).join("\n");
  if (/decide|decision|souviens|memoire|avons.nous retenu|acte/.test(query) && !query.startsWith("je decide")) {
    result.text=decisions.length?"Décisions confirmées pour cette consultation\n"+decisionText:"Aucune décision confirmée. Utilisez « Mémoriser » sous un message pour garder votre formulation.";
    result.sources=[]; result.action="memory"; return result;
  }
  if (/^je (decide|retiens|choisis)|^on (garde|retient)|^retiens |^memorise /.test(query)) {
    result.text="Vous pouvez conserver cette consigne avec « Mémoriser » sous votre message. Vous pourrez la modifier avant de confirmer.";
    result.sources=[];result.action="memory";return result;
  }
  if (!sources.length) {
    result.text=notes?.length?"Le folio contient vos notes, sans extrait source à comparer.\n"+notes.join("\n"):"Ajoutez d’abord un passage à ce contexte.";
    return result;
  }
  const specific=chosen.length || !scope.value.startsWith("turn-") || followUp;
  const compare=sources.map(p=>sourceName(p)+" · "+p.pro).join("\n");
  const gaps=sources.map(p=>sourceName(p)+" · "+p.con).join("\n");
  if (/brin|selection|extraire|garder|extrait/.test(query)) {
    result.sources=useful.filter(p=>!saved.has(articleKey(p.t,p.id,p.text))).slice(0,3);
    result.text=result.sources.length?"Voici les passages que je vous propose de revoir. Vous pouvez les examiner avant de les inclure dans le folio.":"Aucun nouvel extrait à proposer parmi ces passages. Les choix précédents sont conservés.";
    result.action=result.sources.length?"suggest":"note";
  } else if (/relanc|demande a|question suivante|poser|interrog/.test(query)) {
    result.text=specific?"Comment tester cette proposition en une semaine en tenant compte de cette limite ?\n"+sources[0].con:advice[t][2];
    result.action="draft";result.ids=[...new Set(candidates.map(p=>p.id))];
  } else if (/limit|oubli|risque|faible|criti|fragil|verifi|pourquoi|angle mort/.test(query)) {
    result.text=gaps;
  } else if (/compar|differ|diverg|desaccord|contradi|force|synth|choisir|conseil|recommand|pertinen|plan|approfond|explique|precise|priorit/.test(query)) {
    result.text=compare;
    if(!specific && scope.value!=="common") result.text+="\n\n"+advice[t][1];
    if(scope.value==="common") result.text+="\n\nLa première question porte sur la sélection des pages, la troisième sur le test. Claude a reçu une relance supplémentaire.";
    if(notes?.length) result.text+="\n\nNotes du folio\n"+notes.join("\n");
  } else {
    result.text="Dans cette maquette, je peux comparer les réponses, repérer leurs limites, proposer des brins et préparer une relance. Essayez les raccourcis sous le dialogue.";
    result.sources=[];return result;
  }
  if (decisions.length) {
    result.reminder=decisionText;
    const priority = /bloquant|critiqu|gravit|urgent/.test(normalize(decisionText));
    const frequency = candidates.find(p=>p.t===0 && p.id===0 && p.text.includes("fréquence"));
    if(priority && frequency) {
      if(result.action==="draft") result.text="Comment traiter les incidents bloquants en priorité sans oublier les problèmes fréquents ?";
      else if(result.action==="note") result.text+="\n\nÀ rapprocher de votre décision · Le tri par fréquence risque de reléguer un blocage rare. Vérifiez la gravité avant de classer les tickets.";
    }
  }
  return result;
}
function appendExchange(result) {
  if (!messages.length) chatLog.replaceChildren();
  messages.push(result);
  const exchange=document.createElement("div");
  const {text,question,sources,context,action,reminder}=result;
  exchange.innerHTML=`<div class="visitor"><p>${safe(question)}</p><button data-chat="remember">Mémoriser</button></div>
    <div class="agent"><strong>✧ Analyste</strong> <small>· ${safe(context)}</small>
    ${reminder?`<details><summary>Décisions à respecter</summary><p>${safe(reminder)}</p></details>`:""}
    <p>${safe(text)}</p>
    ${sources.map((p,i)=>`<div class="citation">« ${safe(p.text)} »<br>
      <button data-chat="locate" data-index="${i}">${sourceName(p)} ↗</button>
      <button data-chat="add" data-index="${i}">＋ Folio</button></div>`).join("")}
    ${action==="draft"?'<button data-chat="draft">Préparer le brouillon</button>':""}
    ${action==="suggest"?'<button data-chat="suggest">Examiner les brins</button>':""}
    ${action==="memory"?'<button data-chat="memory">Gérer les décisions</button>':'<button data-chat="note">Garder cet avis</button><button data-chat="decision">En faire une décision</button>'}
    </div>`;
  exchange.onclick=e=>{
    const op=e.target.dataset.chat, p=sources[Number(e.target.dataset.index)];
    if(op==="remember") editDecision(question);
    if(op==="decision") editDecision(text);
    if(op==="memory") showMemory();
    if(op==="locate") locate(p);
    if(op==="add") insertPiece(retain(p.t,p.id,p.text));
    if(op==="note") insertPiece({kind:"note",origin:"Avis de l’Analyste",text});
    if(op==="suggest") {
      const proposed=sources.map(p=>({...p,key:articleKey(p.t,p.id,p.text),title:p.title||"Extrait sélectionné"}));
      suggest(sources[0].t,proposed);
      showPending();
    }
    if(op==="draft") {
      panel(false); openRelay(result.ids);
      $("#relay-text").value+=($("#relay-text").value?"\n":"")+text;
      updateDraft();
    }
  };
  chatLog.append(exchange);
  chatLog.scrollTop=exchange.offsetTop-chatLog.offsetTop;
}
const prompts={
  Comparer:"Que proposent les différentes réponses ? Compare-les.",
  Limites:"Quelles limites dois-je vérifier ?",
  Brins:"Quels brins devrais-je retenir ?",
  Relance:"Quelle question poser ensuite ?",
  Décisions:"Qu’avons-nous décidé ?"
};
$("#ideas").onclick=e=>{
  const prompt=prompts[e.target.textContent];
  if (prompt && enabled) appendExchange(simulate(prompt));
};
chatField.oninput=()=>$("#chat-send").disabled=!chatField.value.trim();
chatField.onkeydown=e=>{
  if (e.key==="Enter"&&!e.shiftKey&&!e.isComposing) {
    e.preventDefault(); $("#chat-form").requestSubmit();
  }
};
$("#chat-form").onsubmit=e=>{
  e.preventDefault();
  const question=chatField.value.trim();
  if(!question || !enabled) return;
  appendExchange(simulate(question));
  chatField.value="";chatField.oninput();
};
