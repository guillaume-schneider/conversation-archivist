// Simulation locale. Les observations sont écrites à l’avance et rattachées aux réponses de l’exemple.
const folio = [], pending = new Map(), dismissed = new Set();
const drawer = $("#folio"), toggle = document.querySelector("#compose");
let previousFold, automation = null;
const safe = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const articleKey = (t,id,text) => JSON.stringify([t,id,text]);
const sourceName = piece => models[piece.id]+" · Q"+(piece.t+1);
const current = () => active ?? 0;
function panel(show) {
  if (show === !drawer.hidden) return;
  if (show) {
    previousFold = main.classList.contains("collapsed");
    if (innerWidth<1550) fold(true);
  } else fold(previousFold);
  main.classList.toggle("panel",show);
  drawer.hidden = !show;
  syncDrawer();
  if (narrow.matches && show) $("#hide-folio").focus({preventScroll:true});
}
function syncDrawer() {
  const chatting = !$("#chat").hidden;
  const composing = !drawer.hidden && !chatting;
  toggle.setAttribute("aria-expanded",String(composing));
  toggle.textContent = composing ? "Fermer le folio" : "Composer";
  document.querySelector("#adviser").setAttribute("aria-expanded",String(!drawer.hidden && chatting));
  $("#to-folio").setAttribute("aria-pressed",String(!chatting));
  $("#to-chat").setAttribute("aria-pressed",String(chatting));
}
function showPane(chatting) {
  $("#chat").hidden = !chatting;
  for(const selector of ["#folio-title","#stats","#folio-body",".folio-end"]) $(selector).hidden=chatting;
  panel(true);
  syncDrawer();
}
toggle.onclick = () => !drawer.hidden && $("#chat").hidden ? panel(false) : showPane(false);
$("#to-folio").onclick=()=>showPane(false);
$("#hide-folio").onclick = () => panel(false);
const grip = $("#grip");
function sizeFolio(size) {
  const width = Math.min(innerWidth*.46,Math.max(310,size));
  main.style.setProperty("--folio-width",width+"px");
  grip.setAttribute("aria-valuenow",Math.round(width));
}
grip.onkeydown = e => {
  if (!["ArrowLeft","ArrowRight"].includes(e.key)) return;
  e.preventDefault();
  sizeFolio(drawer.offsetWidth+(e.key==="ArrowLeft"?20:-20));
};
grip.onpointerdown = e => {
  e.preventDefault();
  grip.setPointerCapture(e.pointerId);
  const right = drawer.getBoundingClientRect().right;
  const guide = document.createElement("div");
  guide.className = "resize-guide";
  guide.style.left = e.clientX+"px";
  main.append(guide);
  grip.onpointermove = event => guide.style.left = event.clientX+"px";
  grip.onpointerup = grip.onpointercancel = event => {
    guide.remove();
    grip.onpointermove = null;
    if (event.type==="pointerup") sizeFolio(right-event.clientX);
  };
};
grip.ondblclick = () => main.style.removeProperty("--folio-width");
window.addEventListener("resize",()=> {
  if (main.style.getPropertyValue("--folio-width")) sizeFolio(parseInt(main.style.getPropertyValue("--folio-width")));
});
function retain(t,id,text) {
  const key = articleKey(t,id,text);
  if (!saved.has(key)) saved.set(key,{t,id,text,kind:"brin"});
  pending.delete(key);
  syncBrins();
  renderPending();
  return saved.get(key);
}
function insertPiece(piece) {
  if (!folio.includes(piece)) folio.push(piece);
  showPane(false);
  renderFolio();
  const el = all(".item")[folio.indexOf(piece)];
  $("#folio-body").scrollTop += el.getBoundingClientRect().top-$("#folio-body").getBoundingClientRect().top-50;
  if (piece.kind!=="brin") el.querySelector("textarea,input").focus();
}
function locate({t,id,text}) {
  if (innerWidth<1080) panel(false);
  const state = states[t];
  let article = $("#response-"+t+' article[data-id="'+id+'"]');
  if (!article || !article.getClientRects().length) {
    if (state.ids.length>1 && state.ids[0]!==id) changeModel(t,1,id);
    article = $("#response-"+t+' article[data-id="'+id+'"]');
  }
  all("mark.source-hit").forEach(mark=>{ const parent=mark.parentNode; mark.replaceWith(mark.textContent); parent.normalize(); });
  const walker = document.createTreeWalker(article.querySelector("section"),NodeFilter.SHOW_TEXT);
  let target = article;
  while (walker.nextNode()) {
    const node=walker.currentNode, start=node.data.indexOf(text);
    if (start<0) continue;
    const range=document.createRange();
    range.setStart(node,start);
    range.setEnd(node,start+text.length);
    target=document.createElement("mark");
    target.className="source-hit";
    range.surroundContents(target);
    break;
  }
  target.scrollIntoView({block:"center"});
  if (target===article) {
    article.classList.add("selected");
    setTimeout(()=>article.classList.remove("selected"),1800);
  }
}
function renderFolio() {
  const n=folio.filter(p=>p.kind==="brin").length, other=folio.length-n;
  $("#stats").textContent = n+" brin"+(n===1?"":"s")+" · "+other+" ajout"+(other===1?"":"s")+" personnel"+(other===1?"":"s");
  $("#preview").disabled=!folio.length;
  $("#items").innerHTML=folio.map((p,i)=>`<div class="item ${p.kind}" data-index="${i}">
    <div class="row"><strong draggable="true" title="Déplacer">⠿ ${p.kind==="brin"?sourceName(p):p.kind==="note"?(p.origin || "Ma note"):"Section"}</strong>
      <button data-op="up" aria-label="Monter" ${i===0?"disabled":""}>↑</button>
      <button data-op="down" aria-label="Descendre" ${i===folio.length-1?"disabled":""}>↓</button>
      <button data-op="remove" aria-label="Retirer du folio">×</button></div>
    ${p.kind==="brin" ? `<blockquote>${safe(p.text)}</blockquote><button data-op="source">Voir le passage ↗</button>` :
      p.kind==="note" ? `<textarea rows="2" aria-label="Note personnelle" placeholder="Ce que j’en retiens…">${safe(p.text)}</textarea>` :
      `<input aria-label="Nom de section" value="${safe(p.text)}" placeholder="Nom de section">`}
    </div>`).join("") || '<p class="muted">Sélectionnez un passage dans une réponse et cliquez sur « ＋ Folio ».</p>';
}
$("#add-note").onclick=()=>insertPiece({kind:"note",text:""});
$("#add-section").onclick=()=>insertPiece({kind:"section",text:""});
function move(from,to) {
  if (to<0 || to>=folio.length) return;
  folio.splice(to,0,folio.splice(from,1)[0]);
  renderFolio();
}
const items=$("#items");
items.oninput=e=>folio[Number(e.target.closest(".item").dataset.index)].text=e.target.value;
items.onclick=e=>{
  const op=e.target.dataset.op;
  if (!op) return;
  const i=Number(e.target.closest(".item").dataset.index);
  if (op==="source") return locate(folio[i]);
  if (op==="remove") {folio.splice(i,1); renderFolio(); return;}
  const next=i+(op==="up"?-1:1);
  move(i,next);
  all(".item")[next].querySelector("button:enabled").focus();
};
let dragging;
items.ondragstart=e=>{dragging=Number(e.target.closest(".item").dataset.index); e.dataTransfer.setData("text/plain",String(dragging));};
items.ondragover=e=>{if(dragging!==undefined) e.preventDefault();};
items.ondrop=e=>{
  const target=e.target.closest(".item");
  if (dragging===undefined || !target) return;
  e.preventDefault();
  move(dragging,Number(target.dataset.index));
  dragging=undefined;
};
items.ondragend=()=>dragging=undefined;
function markdown() {
  return ["# "+($("#folio-title").value.trim()||"Folio"), ...folio.filter(p=>p.text.trim()).map(p=>
    p.kind==="brin"?"> "+p.text.replaceAll("\n","\n> ")+"\n\n— "+sourceName(p)+" · "+turns[p.t].title:
    p.kind==="section"?"## "+p.text:p.origin?p.origin+" — "+p.text:p.text)].join("\n\n");
}
$("#preview").onclick=()=>{
  const text=markdown();
  showDialog("Aperçu du folio",text);
  $("#content").insertAdjacentHTML("beforeend",`<p class="muted">Seuls les brins retenus dans le folio et vos ajouts sont inclus.</p>
    <button id="export" class="solid">Télécharger le Markdown</button><button id="reuse">Insérer dans le brouillon</button>`);
  $("#export").onclick=()=>{
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([text],{type:"text/markdown;charset=utf-8"}));
    link.download="folio-support.md"; link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),10000);
  };
  $("#reuse").onclick=()=>{
    $("dialog").close(); panel(false); openRelay();
    $("#relay-text").value += ($("#relay-text").value?"\n\n":"")+text;
    updateDraft();
  };
};

// Chaque ligne associe un extrait vérifiable, une contribution et une limite.
const reviews = [
  [
    ["triez les signalements par fréquence","Prioriser les pages","Le tri exploite les tickets existants.","Une panne rare et grave peut passer inaperçue."],
    ["conservez la date de la dernière vérification","Garder une trace","La date rend la vérification traçable.","Il reste à choisir les premières pages à tester."],
    ["Observez un collègue qui tente de résoudre un vrai ticket avec la procédure seule.","Tester la procédure","Le test montre où un lecteur bloque.","Le choix des pages suppose de connaître leur fréquentation."],
    ["Chaque semaine, un rédacteur examine trois tickets rouverts.","Limiter la charge","Le volume de travail est borné.","Un ticket peut être rouvert pour une raison sans lien avec la documentation."],
    ["Joignez le numéro de version au signalement.","Préciser la version","Le support peut reproduire le défaut sur la bonne version.","Il faut ajouter un moyen de signalement sur les pages."]
  ],
  {1:["Comparez les instructions publiées au dernier ticket résolu sur la même version.","Vérifier la procédure","La comparaison porte sur la même version.","Un seul ticket peut décrire une exception."]},
  [
    ["Mesurez le temps de tri et le nombre de corrections publiables.","Mesurer l’effort","Deux indicateurs mesurent le travail effectué.","Ils ne mesurent pas la réussite des lecteurs."],
    ["Faites reproduire chaque écart par le second rédacteur.","Confirmer les écarts","Le second regard limite les corrections inutiles.","La disponibilité des deux rédacteurs est nécessaire."],
    ["Jeudi, faites-la essayer par deux autres personnes et comparez les hésitations.","Rejouer le test","Deux groupes limitent l’effet d’apprentissage.","Quatre participants sont nécessaires."],
    ["Réservez vingt minutes par jour à la lecture des tickets rouverts.","Prévoir du temps","La charge quotidienne est explicite.","Les tickets résolus du premier coup sont exclus."],
    ["Vérifiez si les retours permettent de reproduire le problème sans entretien complémentaire.","Évaluer les retours","La qualité des signalements devient observable.","Une semaine peut fournir trop peu de retours."]
  ]
];
const advice=[
  ["Combinez le tri des tickets, un essai sur une procédure réelle et une trace datée du contrôle.","Les réponses privilégient la fréquence, les changements produit ou l’usage réel. Aucune ne définit un seuil de gravité.","Comment faire passer un incident rare mais bloquant avant les problèmes fréquents ?"],
  ["Vérifiez la version du produit avant de conclure qu’une page est périmée.","Un contre-exemple unique demande confirmation.","Comment distinguer une exception d’une procédure dépassée ?"],
  ["Associez le temps passé au résultat observé chez le lecteur.","Les essais mesurent des résultats différents. Claude a reçu une relance supplémentaire.","Quel indicateur commun permettrait de comparer ces essais après une semaine ?"]
];
function records(t) {
  return Object.entries(reviews[t]).map(([index,[text,title,pro,con]])=>{
    const id=Number(index);
    return {t,id,text,title,pro,con,key:articleKey(t,id,text)};
  }).filter(p=>turns[t].answers[p.id].includes(p.text));
}
function updateMode() {
  $("#mode-info").textContent=$("#to-chat").disabled ? "Désactivé · Configurer pour réactiver" : (automation ? "Automatique · "+automation : "À la demande")+" · Question "+(current()+1);
  document.querySelector("#adviser").textContent=automation?"✧ Auto":"✧ Analyste";
}
function configure(t) {
  showDialog("Analyste · Question "+(t+1));
  $("#content").innerHTML=`<p>${turns[t].title}</p>
    <small>Simulation locale · Profil Documentation · ${records(t).length} réponse${records(t).length>1?"s":""}. Les analyses sont préécrites. Aucun envoi à une IA.</small>
    <fieldset><legend>Aide souhaitée</legend>
      <label><input id="with-advice" type="checkbox" checked>Me conseiller avant de choisir</label>
      <label><input id="with-picks" type="checkbox" checked>Présélectionner des brins</label>
    </fieldset>
    <label><input id="blind" type="checkbox">Masquer les noms dans le bilan</label>
    <label><input id="repeat" type="checkbox" ${automation?"checked":""}>Appliquer aux deux tours communs de cet exemple</label>
    <small>Les apartés sont exclus du traitement groupé. Les suggestions restent hors du folio tant que vous ne les acceptez pas.</small>
    <p><button id="run" class="solid">Appliquer</button><button id="open-chat">Dialoguer</button><button id="off">Désactiver l’Analyste</button></p>`;
  if ($("#to-chat").disabled) $("#open-chat").textContent="Réactiver le dialogue";
  $("#open-chat").onclick=()=>{ $("dialog").close(); setAnalystEnabled(true); openChat("turn-"+t); };
  $("#content").onchange=()=>{ if($("#run")) $("#run").disabled=!$("#with-advice").checked&&!$("#with-picks").checked; };
  $("#run").onclick=()=>{
    const adviceOn=$("#with-advice").checked,picks=$("#with-picks").checked,repeat=$("#repeat").checked,blind=$("#blind").checked;
    $("dialog").close();
    setAnalystEnabled(true);
    automation=repeat?(adviceOn&&picks?"Les deux":adviceOn?"Conseil":"Présélection"):null;
    const indexes=repeat?[0,2]:[t];
    for(const n of indexes) {
      if(adviceOn) report(n,blind);
      if(picks) suggest(n);
    }
    updateMode();
    if(picks) showPending();
    if(adviceOn && !(narrow.matches && picks)) showReport(indexes.includes(t)?t:0);
  };
  $("#off").onclick=()=>{
    $("dialog").close(); automation=null;
    all(".report").forEach(el=>el.hidden=true);
    pending.clear(); renderPending(); updateMode(); setAnalystEnabled(false);
  };
}
function report(t,blind=false) {
  const box=$("#report-"+t), list=records(t), [summary,gap,question]=advice[t];
  box.hidden=false;
  box.innerHTML=`<div class="row"><strong>✧ Conseil de l’Analyste</strong><small>Exemple simulé</small><button data-do="close" aria-label="Masquer le conseil">×</button></div>
    <p>${summary}</p><p><strong class="risk">À vérifier</strong> · ${gap}</p>
    <details open><summary>Forces et limites · ${list.length} réponse${list.length>1?"s":""}</summary>
    ${list.map((p,i)=>`<div class="point" data-index="${i}">
      <div class="row"><strong>${blind?"Réponse "+String.fromCharCode(65+i):models[p.id]}</strong>
        <button data-do="locate">Voir le passage ↗</button><button data-do="accept">＋ Folio</button></div>
      <p>${p.pro} <span class="risk">${p.con}</span></p></div>`).join("")}</details>
    <p><strong>Relance possible</strong> · ${question}</p>
    <div class="row"><button data-do="chat">✧ Discuter du bilan</button><button data-do="ask">Préparer la relance</button><button data-do="suggest">Présélectionner les brins</button></div>`;
  box.onclick=e=>{
    const action=e.target.dataset.do;
    if(!action) return;
    const p=list[Number(e.target.closest(".point")?.dataset.index)];
    if(action==="close") box.hidden=true;
    if(action==="chat") openChat("turn-"+t);
    if(action==="locate") locate(p);
    if(action==="accept") insertPiece(retain(t,p.id,p.text));
    if(action==="suggest") {suggest(t);showPending();}
    if(action==="ask") {
      openRelay(list.map(p=>p.id));
      $("#relay-text").value+=($("#relay-text").value?"\n":"")+question;
      updateDraft();
    }
  };
}
function showReport(t) {
  if(narrow.matches) panel(false);
  $("#report-"+t).scrollIntoView({block:"start"});
}
function suggest(t,selection=records(t)) {
  for(const p of selection) {
    if (!saved.has(p.key) && !dismissed.has(p.key) && !pending.has(p.key)) pending.set(p.key,p);
  }
  renderPending(true);
}
function showPending() {
  showPane(false); $("#folio-body").scrollTop=0;
}
function renderPending(showEmpty=false) {
  const list=[...pending.values()], box=$("#pending");
  box.hidden=!list.length&&!showEmpty;
  box.innerHTML=`<div class="row"><strong>À examiner · ${list.length}</strong><button id="hide-list">Masquer</button></div>
    <p class="muted">${list.length?"Seuls les extraits acceptés rejoignent le folio.":"Aucune nouvelle proposition pour cette sélection."}</p>
    ${list.length?'<button class="solid" id="accept-checked" disabled>Ajouter la sélection</button>':""}
    ${list.map((p,i)=>`<div class="candidate" data-index="${i}">
      <label><input type="checkbox" ${p.checked?"checked":""}> ${p.title}</label>
      <p>« ${p.text} »</p><small>${p.pro}</small>
      <div><button data-do="locate">${sourceName(p)} ↗</button></div>
      <div class="row"><button class="solid" data-do="accept">Ajouter</button><button data-do="dismiss">Écarter</button></div>
    </div>`).join("")}`;
  $("#hide-list").onclick=()=>box.hidden=true;
  const sync=()=>{
    if(!list.length) return;
    const count=list.filter(p=>p.checked).length;
    $("#accept-checked").disabled=!count;
    $("#accept-checked").textContent="Ajouter la sélection ("+count+")";
  };
  sync();
  box.onchange=e=>{list[e.target.closest(".candidate").dataset.index].checked=e.target.checked;sync();};
  box.onclick=e=>{
    const action=e.target.dataset.do;
    if(e.target.id==="accept-checked") {
      for(const p of list.filter(p=>p.checked)) {
        const b=retain(p.t,p.id,p.text);
        if(!folio.includes(b)) folio.push(b);
      }
      renderFolio(); return;
    }
    if(!action) return;
    const p=list[e.target.closest(".candidate").dataset.index];
    if(action==="locate") locate(p);
    if(action==="dismiss") {pending.delete(p.key); dismissed.add(p.key);renderPending();}
    if(action==="accept") {
      const b=retain(p.t,p.id,p.text);
      if(!folio.includes(b)) folio.push(b);
      renderFolio();
    }
  };
}
$("#settings").onclick=()=>configure(current());
$("#advise").onclick=()=>{const t=current();report(t);showReport(t);};
$("#suggest").onclick=()=>{suggest(current());showPending();};
root.host.dataset.ready="true";
updateMode();
// Un extrait déjà choisi manuellement et une note montrent le point de départ, sans analyse.
const example=records(0)[1];
folio.push(retain(example.t,example.id,example.text),{kind:"note",text:"Je veux tester deux procédures cette semaine avec le support."});
renderFolio();
if(longDemo) fold(true);
else if(innerWidth>=1140) panel(true);
