# Parcours — tout ce qu'on peut faire avec Brinfolio, à plat

Ce document met à plat les parcours que permet Brinfolio : d'où vient une conversation, ce qu'on peut en faire, comment on passe d'une forme à une autre, et ce qui en sort. Il dit pour chacun s'il est fait, proposé ou manquant, et relève les trous et les incohérences. Il sert à juger un changement : on regarde quels parcours il touche, et s'il en casse un.

Le vocabulaire est celui de [connaissance.md](produit/connaissance.md#vocabulaire). Un passage retenu est un **brin**, un assemblage de brins est un **folio**, le geste est **Retenir**. Un **fil** est une connaissance consolidée, jamais une conversation. Le détail de chaque fonction est dans les plans : [brins.md](brins.md), [fils.md](fils.md), [consultations.md](consultations.md), [analyste-conversations.md](analyste-conversations.md), [moteurs.md](moteurs.md), [agents.md](agents.md).

## Le processus en une phrase

**Converser → archiver → retenir → consolider → réemployer.** On converse avec un ou plusieurs moteurs, chaque échange devient une archive, on y retient des brins, on les consolide en fils, et l'on réemploie brins, fils et folios dans une nouvelle conversation, un export ou un autre outil. Chaque étape peut être la porte d'entrée, et la dernière nourrit la première.

## Les objets

| Objet | Ce que c'est | Où il vit |
|---|---|---|
| **Conversation d'un site** | Une conversation ChatGPT, Claude ou Gemini, capturée. Le site en garde l'original. | Archive `claude:…`, `chatgpt:…`, `gemini:…` |
| **Conversation tenue ici** | Une conversation dont Brinfolio garde l'original : un modèle local ou une API y répond, le moteur se choisit à chaque message. | Archive `brinfolio:…` |
| **Suite** | Une conversation tenue ici qui prolonge une conversation d'un site, sans la modifier. | Archive `brinfolio:…` avec `conversation.continues` |
| **Session d'agent** | Une session de Claude Code, lue depuis le disque. | Archive `claude-code:…` |
| **Consultation** | Une même question posée à plusieurs moteurs, tour après tour, côte à côte. | `consultations.json`, et une archive par moteur |
| **Dialogue de l'Analyste** | Une conversation séparée où l'on discute d'une conversation ou d'une consultation avec une IA. | Archive à côté de celle qu'il analyse |
| **Bilan de fin de tour** | Passages proposés sans clic sous chaque tour d'une consultation, à retenir ou écarter. | Dans le tour (`turn.review`) |
| **Brin** | Un passage retenu, avec sa note et ses étiquettes. | Dans l'archive d'où il vient |
| **Fil** | Ce que la personne tient pour établi, dans ses mots, appuyé par des brins. | `fils.json` |
| **Folio** | Un assemblage ordonné de brins et de texte libre, à réemployer. | `folios.json` |
| **Moteur** | Ce qui répond : un site par le relais, un modèle local, une API avec clé. | `moteurs.json` (les clés restent sur l'appareil) |

## Les entrées : comment une conversation arrive

| Entrée | Geste | Résultat | État |
|---|---|---|---|
| Capturer sur le site | Popup → « Enregistrer dans les archives », sur la page de la conversation | Conversation d'un site | Fait |
| Mettre à jour | Popup « Mettre à jour l'archive (+N) », ou « Mettre à jour » dans le lecteur, ou « Tout mettre à jour » | La même archive, complétée | Fait |
| Converser avec un site depuis Brinfolio | « + Nouvelle conversation » → un site | Conversation d'un site, archivée dès la première réponse | Fait |
| Converser avec un moteur local ou une API | « + Nouvelle conversation » → un moteur sans site | Conversation tenue ici | Fait |
| Prolonger ailleurs | Dans « Répondre » d'une conversation d'un site, « Autre moteur » | Suite | Fait |
| Reprendre sur un autre site | « Reprendre ailleurs » dans le lecteur | Nouvelle conversation d'un site, ouverte avec l'ancienne en Format IA | Fait |
| Comparer | « Nouvelle consultation » | Consultation, et une archive par moteur | Fait |
| Importer | « Importer une archive » (ZIP, `.jsonl`), « Importer un dossier » | Archives restaurées, sessions d'agent | Fait |
| Synchroniser | Automatique, ou « Synchroniser maintenant » | Les archives des autres navigateurs | Fait |
| Sessions d'agent en continu | « Archiver mes sessions Claude Code » | Sessions d'agent mises à jour à chaque synchronisation | Fait (Codex CLI à faire) |

## Les parcours

### P1 — Garder et retrouver

Archiver une conversation, la ranger dans un dossier, lui mettre des tags, la retrouver par la recherche, la lire, la mettre à jour quand elle a avancé sur le site. **Fait.** C'est le socle : tout le reste suppose une archive.

### P2 — Converser

| Variante | Comment | État |
|---|---|---|
| Continuer sur son site | « Répondre » dans le lecteur : le message part dans la vraie conversation, par une fenêtre en arrière-plan | Fait |
| Converser avec un moteur local ou une API | Conversation tenue ici : réponse écrite en direct, moteur et modèle au choix à chaque message (bouton « Moteur : … ») | Fait |
| Passer d'un site à un moteur local | « Autre moteur » crée une suite ; l'original ne change pas | Fait |
| Passer d'un moteur local à un site, et revenir | Le site rejoint le menu « Moteur » ; on lui redonne seulement ce qu'il n'a pas vu | Proposé : [moteurs.md, étape 8](moteurs.md#étape-8--passer-dun-site-à-un-moteur-local-et-revenir-dans-une-même-conversation) |
| Reprendre sur un autre site | « Reprendre ailleurs » : l'ancienne conversation en Format IA comme premier message | Fait |

### P3 — Comparer

Poser une question à plusieurs moteurs, lire les réponses côte à côte, poursuivre tour après tour avec certains, approfondir une réponse en aparté. Le bilan de fin de tour propose les passages à retenir. **Fait.** Le contexte commun transmis à tous les moteurs est prévu, pas développé.

### P4 — Discuter d'une conversation

Ouvrir l'Analyste à côté d'une conversation ou d'une consultation, lui demander une critique, une vérification, une distillation, sans toucher à la conversation analysée. Ses réponses se retiennent comme brins. **Fait.**

### P5 — Retenir

Sélectionner un passage dans le lecteur, « Retenir » (ou R), ajouter une note et des étiquettes. Les brins se retrouvent dans l'onglet « Brins », et « Voir dans la conversation » ramène au passage. Ils peuvent aussi venir du bilan de fin de tour ou de « Tirer les fils ». **Fait**, dans le lecteur. La surcouche sur les sites eux-mêmes est prévue ([usages.md](produit/usages.md)).

### P6 — Consolider

Faire d'un brin un fil (« En faire un fil »), rattacher d'autres brins, poser des relations entre fils, traiter « À revoir ». « Tirer les fils » demande à un moteur ce qu'une conversation établit : ses propositions deviennent des fils « Proposé », à valider. **Fait.**

### P7 — Réemployer

| Sortie | Geste | État |
|---|---|---|
| Insérer un brin dans un message | « Insérer un brin » à côté du champ | Fait |
| Contexte d'un dossier | « Contexte du dossier » : fils validés et à vérifier, avec leurs passages | Fait |
| Folio | « Composer un folio », « Garder ce folio », puis « Copier », « Exporter » ou « Nouvelle conversation » | Fait |
| Format IA | D'une conversation, d'un dossier, de tout | Fait |
| Exports | Markdown, HTML, ZIP réimportable ; fils en Markdown pour Obsidian ou Logseq | Fait |
| Agents | Le serveur MCP donne les fils à Claude Code ou à un autre agent | Fait |

### P8 — Partager entre navigateurs et appareils

Base centrale sur le disque, dossier Drive, OneDrive ou Dropbox, Google Drive par l'API, dossier de sauvegarde. Archives, brins, fils, folios, consultations et fiches des moteurs voyagent. Les clés d'API ne voyagent jamais. **Fait.**

## Ce que chaque conversation permet

| Geste | D'un site | Tenue ici | Suite | Session d'agent |
|---|---|---|---|---|
| Lire, ranger, tags, recherche | Oui | Oui | Oui | Oui |
| Mettre à jour depuis la source | Oui | Non : l'original est ici | Non | Oui, en réimportant |
| Répondre | Sur son site | Avec n'importe quel moteur sans site | Avec n'importe quel moteur sans site | Non |
| Changer de moteur | Par une suite | À chaque message | À chaque message | Non |
| Revenir à un site | Oui, c'est le sien | Proposé (étape 8) | Proposé (étape 8) | Non |
| Reprendre ailleurs | Oui | Oui | Oui | Oui |
| Retenir, fils, folios | Oui | Oui | Oui | Oui |
| Analyste, Tirer les fils | Oui | Oui | Oui | Oui |
| Exporter | Oui | Oui, chaque réponse signée de son moteur | Oui | Oui |

## Passer d'une forme à une autre

```mermaid
flowchart LR
  S[Conversation d'un site] -- "Autre moteur" --> U[Suite]
  S -- "Reprendre ailleurs" --> S2[Conversation d'un autre site]
  H[Conversation tenue ici] -- "Reprendre ailleurs" --> S2
  U -. "étape 8 : revenir au site" .-> S
  H -. "étape 8 : un site dans le menu" .-> S2
  C[Consultation] -- "réponse d'un site" --> S
  C -- "réponse d'un moteur local" --> H
  S & H & U --> B[Brins]
  B --> F[Fils]
  B --> P[Folio]
  F --> X[Contexte du dossier]
  P & X -- "Nouvelle conversation" --> S
  P & X -- "Nouvelle conversation" --> H
```

Les flèches pleines existent, les pointillées sont proposées. La boucle de droite à gauche est le cœur du processus : un folio ou le contexte d'un dossier ouvre une nouvelle conversation, et ce qu'on y retient revient à la base.

## Trous et incohérences

1. **Trois gestes voisins pour changer d'interlocuteur.** « Autre moteur » (une suite locale), « Reprendre ailleurs » (un autre site, en Format IA) et le menu « Moteur » d'une conversation tenue ici font des choses proches sous trois noms. L'étape 8 permettrait de n'en garder qu'un : le menu « Moteur », dans toutes les conversations. « Reprendre ailleurs » resterait pour partir d'une archive sans rien envoyer encore.
2. **Pas de retour vers un site.** Une conversation tenue ici ou une suite ne peut pas redonner la main à un site. C'est l'étape 8.
3. **Des boutons qui dépendent encore d'un site.** Dans le lecteur, « ✧ Analyste », « Tirer les fils » et « Reprendre ailleurs » sont masqués tant qu'aucun site n'est autorisé, même quand un modèle local pourrait répondre. Quelqu'un qui n'utilise que des modèles locaux ne les voit pas. Il faudrait les montrer dès qu'un moteur peut répondre.
4. **Le bilan reste aux consultations.** Une conversation, tenue ici ou d'un site, n'a pas de bilan, alors que le même moteur sans fenêtre pourrait proposer des passages après chaque réponse.
5. **Une réponse arrêtée est perdue.** Dans une conversation tenue ici, une réponse arrêtée en cours de route n'est pas gardée.
6. **L'historique part toujours en entier.** Une conversation tenue ici envoie tout son historique, message par message, même quand il dépasse la taille du moteur. Le Format IA ou un résumé sont prévus, pas faits.
7. **Le réemploi s'arrête au presse-papier pour les sites.** Un folio ouvre une nouvelle conversation, mais ne peut pas encore être inséré dans une conversation en cours sur le site même : c'est la surcouche, prévue.

## Trois parcours de bout en bout, pour les essais

**Un projet sur plusieurs IA.** Une conversation Claude archivée. On retient trois contraintes, on en fait un fil. On continue en local avec Qwen par une suite, puis on revient à Claude pour une question difficile (étape 8). On compose un folio de reprise et l'on ouvre une nouvelle conversation avec lui une semaine plus tard. *À observer :* le contexte est-il complet à chaque changement ? La personne retrouve-t-elle d'où vient chaque décision ?

**Une décision.** Une consultation à trois moteurs, dont un local. Le bilan propose des passages ; on en retient deux, on en écarte un. L'Analyste compare les réponses. On tire les fils, on valide celui qui tranche. *À observer :* combien de gestes entre la question et le fil validé ? Les passages du bilan sont-ils ceux que la personne aurait choisis ?

**Une documentation.** Les sessions Claude Code d'un projet, archivées en continu. On y retient des brins étiquetés `exigence`, on les consolide en fils, et le contexte du dossier part à un agent par le serveur MCP. *À observer :* l'agent dispose-t-il de ce qu'il faut, sans bruit ? Voir aussi [preparation-documentaire.md](produit/preparation-documentaire.md).
