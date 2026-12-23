# Moteurs — plan de mise en œuvre

Un **moteur** est ce qui répond quand Brinfolio pose une question à une IA. C'est une fiche que la personne nomme elle-même : « Opus via claude.ai », « Qwen3 4B local », « Sonnet API perso ». Aujourd'hui, un seul genre de moteur existe : le relais, qui écrit dans claude.ai, ChatGPT ou Gemini avec les comptes de la personne. Ce plan en fait un genre parmi d'autres, à côté des modèles locaux et des API à clé, et le rend disponible partout où l'app choisit aujourd'hui un site, y compris pour converser.

Les docs produit prévoient déjà « trois modes d'exécution » : le [moteur local facultatif](produit/annotation-locale.md), le relais et une API configurée ([composition-et-evaluation.md](produit/composition-et-evaluation.md#réglages-et-profils)). Ce document dit comment les réunir, dans quel ordre, et où en est chaque étape.

| Étape | Contenu | État |
|---|---|---|
| 1 | Le moteur, et le relais comme premier moteur | Fait |
| 2 | Choisir un moteur partout où l'on choisit un site | Fait |
| 3 | Moteur local, par le programme local | Fait |
| 4 | Conversations tenues dans Brinfolio, avec n'importe quel moteur | Fait |
| 5 | Moteurs à clé d'API | Fait |
| 6 | Usages automatiques | Fait : le bilan de fin de tour |
| 7 | Essais | Prêts, à faire avec de vrais modèles |
| 8 | Passer d'un site à un moteur local et revenir, dans une même conversation | Fait, essais à faire |
| 9 | Une seule page pour la première question, plusieurs voix d'un même moteur | Fait |
| 10 | Paramètres en volets | Fait |

**Choix proposés.**
- Le mot est « moteur », déjà employé dans les docs produit.
- Le relais reste un moteur comme les autres. Il garde une seule exclusivité : continuer une conversation *sur son site*.
- Tout échange avec un moteur laisse une archive, ou une trace plus légère pour les appels par lots. Les brins, les folios et les provenances fonctionnent donc sans cas particulier.
- Les fiches des moteurs voyagent d'un navigateur à l'autre, les clés jamais.
- Un moteur indisponible ne bascule jamais sur un autre sans que la personne le choisisse. En particulier, un usage « sur la machine seulement » ne part jamais par le relais.

## Où Brinfolio appelle une IA

| Usage | Aujourd'hui | Ce qu'il demande au moteur |
|---|---|---|
| « Répondre », « Nouvelle conversation » ([library.ts](../src/views/library/library.ts)) | relais | Converser : un dialogue qui se poursuit |
| Consultations ([consultations.ts](../src/views/library/consultations.ts)) | relais, plusieurs sites | Plusieurs destinataires pour une même question |
| Analyste ([analyst-panel.ts](../src/views/library/analyst-panel.ts)) | relais | Un dialogue, des réponses qu'on peut retenir comme brins |
| Tirer les fils ([fil-proposals-dialog.ts](../src/views/library/fil-proposals-dialog.ts)) | relais | Une réponse structurée, analysée par `parseProposals` |
| Annotation locale ([annotation-locale.md](produit/annotation-locale.md)) | prévu | Petits lots, JSON imposé, rien ne quitte la machine |
| Analyser les réponses, bilan, présélection ([composition-et-evaluation.md](produit/composition-et-evaluation.md)) | prévu | Parfois sans clic de la personne |

## Étape 1 — Le moteur, et le relais comme premier moteur

**La fiche** ([engine.ts](../src/engines/engine.ts)).

```ts
interface Engine {
  id: string;
  name: string;                       // choisi par la personne
  kind: "relay" | "openai" | "anthropic";
  site?: Site;                        // relais
  url?: string;                       // openai : http://localhost:11434/v1, https://api.mistral.ai/v1…
  model?: string;                     // vide : le modèle par défaut du moteur
  power?: string;                     // puissance du relais, effort d'une API, « think » d'Ollama
  contextTokens?: number;
}
```

**Les capacités**, déduites du genre et de la configuration, puis corrigeables par la personne :

| Capacité | Relais | Local | API |
|---|---|---|---|
| `leavesDevice` : les données quittent la machine | oui | non, si l'adresse est locale | oui |
| `keepsDialogue` : le moteur garde l'historique | oui | non | non |
| `structured` : sortie JSON imposée | non (demandée, pas garantie) | oui | oui |
| `background` : marche sans fenêtre visible | non | oui | oui |
| `images` : accepte une image en entrée | selon le site | selon le modèle | selon le modèle |
| `cost` : chaque appel est facturé | non | non | oui |

**L'interface** ([engines.ts](../src/views/library/engines.ts)). `EngineSession` reprend les opérations que les consultations demandaient déjà à `RelaySession` : `reply`, `models`, `chooseModel`, `stop`, `close`. `openEngine(moteur, source)` ouvre une session, dans la conversation de la réponse précédente s'il y en a une. `ConsultationRun` ouvre désormais un moteur et non plus un site. Le relais est encore le seul moteur qui répond. Pour les autres, `openEngine` dit qu'ils ne peuvent pas encore répondre. `reply` ne reçoit que la question, ce qui suffit à un moteur qui garde l'historique (`keepsDialogue`). L'étape 3 lui ajoutera le dialogue, reconstruit à partir des messages de l'archive, pour les moteurs qui ne le gardent pas.

**Les moteurs implicites.** Chaque site donne un moteur de relais tout fait, nommé comme lui : « Claude », « ChatGPT », « Gemini », d'identifiants `relay:claude`, `relay:chatgpt`, `relay:gemini`. Rien n'est à configurer pour qui utilise Brinfolio aujourd'hui. À l'étape 2, la personne pourra les renommer, ou en ajouter d'autres pour le même site avec un modèle et une puissance fixés (« Opus · High sur Claude »). Cela réglera au passage l'entrée du [TODO](../TODO.md) « Retenir le modèle et la puissance par site ».

**Dans les réponses.** `Answer.site` ([consultations.ts](../src/data/consultations.ts)) s'accompagne d'un `engine: { id, name, kind }`. C'est une copie, et non un simple renvoi, pour qu'une fiche synchronisée reste lisible dans un navigateur où ce moteur n'existe pas. Le modèle reste dans `requestedModel`. `answerEngine` lit les anciennes réponses comme venant du moteur implicite de leur site. `answerName` donne le nom à afficher partout où une réponse montre son auteur. Là où le site désigne un lieu (« Vérifier sur Claude », « Répondre à Claude »), il reste le site. La copie est vérifiée à la lecture de `consultations.json` et de `analyses.json`. Une version plus ancienne de Brinfolio l'ignore. Rien ne change à l'écran à cette étape.

## Étape 2 — Choisir un moteur partout où l'on choisit un site

Partout où l'on choisissait un site, on choisit un moteur. Les sites restent là, chacun sous la forme de son propre moteur. Seuls les relais existent à cette étape, donc tous les moteurs conviennent à tous les usages. Le filtrage par capacités arrive à l'étape 3 avec le premier moteur qui n'est pas un relais.

- **Stockage et synchronisation** (fait, [engines.ts](../src/data/engines.ts)). Les moteurs créés par la personne sont gardés comme les folios et les fils : une liste dans les réglages, partagée par `moteurs.json` avec la base centrale et le dossier de sauvegarde. La version la plus récente l'emporte, une suppression à date égale. Le moteur implicite d'un site n'est stocké que si la personne le modifie, sous l'identifiant du site. Le supprimer lui rend le nom du site.
- **Paramètres → Moteurs** (fait, [engine-settings.ts](../src/views/library/engine-settings.ts)) liste les moteurs, avec leur genre, leur site, leur modèle et leur puissance. « Nouveau moteur » crée un relais avec un nom, un site, et si on le veut un modèle et une puissance. « Lire les modèles du site » remplit les suggestions à partir du menu du site. « Modifier » change un moteur, « Supprimer » retire un moteur créé, « Rétablir » rend son nom au moteur d'un site. Seuls les relais se créent à cette étape.
- **Consultations et Analyste** (fait). Les destinataires d'une consultation sont des moteurs : une case par moteur, avec son nom et l'icône de son site. Le menu de l'Analyste liste les moteurs. Chaque moteur garde sa propre conversation, y compris deux moteurs du même site. `previous` cherche la réponse précédente par moteur, et les anciennes réponses comptent pour le relais de leur site. Le modèle d'un moteur sert quand aucun autre n'est demandé pour la question. Sa puissance est réglée sur le site après le modèle, puis vérifiée : si le site ne la propose pas ou ne la confirme pas, la question ne part pas. Un dialogue de l'Analyste dont le moteur a été supprimé l'affiche « (supprimé) » et ne peut plus continuer.
- **Tirer les fils** (fait). Le menu « Moteur » liste les relais qui peuvent ouvrir une conversation d'ici. Le dernier choisi est retenu (une valeur gardée avant les moteurs, un site, se lit comme le relais de ce site). Le modèle et la puissance du moteur sont réglés sur le site avant l'envoi.
- **Nouvelle conversation et Reprendre ailleurs** (fait). Un bouton par moteur au lieu d'un par site. L'adresse garde le site pour le moteur d'un site (`?new=claude`), et prend l'identifiant pour un moteur créé (`?new=own:…`). Le dernier choisi est retenu. Le modèle et la puissance du moteur sont réglés avant le premier message, et vérifiés comme dans une consultation. Un choix fait à la main dans le menu des modèles l'emporte. « Répondre » reste le relais du site de la conversation : continuer avec un autre moteur, c'est l'étape 4.
- **Le réglage du modèle et de la puissance** est commun à tous ces usages : `prepareEngine` ([engines.ts](../src/views/library/engines.ts)).
- **Un moteur par défaut par usage.** Chaque fenêtre retient déjà son dernier choix. Un réglage par usage dans Paramètres n'est pas fait : il ne sera utile qu'avec les usages automatiques (étape 6).

**Reporté à l’étape 3**, faute de moteur concerné avant (ce qui en est fait y est dit) :
- **Le filtrage par capacités.** Les listes de destinataires ne montrent que les moteurs compatibles avec l'usage et grisent les autres, avec la raison (« ne garantit pas une réponse JSON », « envoie hors de la machine »).
- **Le volume.** La ligne « ≈ N tokens » compare la taille à `contextTokens` du moteur, au lieu du seuil unique de 60 000. Pour un moteur payant, elle ajoute une estimation du coût.
- **Le modèle qui a répondu.** Le relais garde « non confirmé ». Une API dit quel modèle a répondu, et c'est ce nom qui est noté.

## Étape 3 — Moteur local, par le programme local

Le premier moteur qui n'est pas un relais. Le genre `openai` parle à `/v1/chat/completions`, qu'Ollama, LM Studio, llama.cpp et vLLM servent tous. Fait, et essayé avec un vrai modèle le 21 décembre 2026 : ça marche. Les tests utilisent un faux serveur qui répond comme Ollama.

- **Par le [programme local](../host/archivist-host.mjs)**, version 4, à réinstaller avec `install.ps1`. `chatStart` lance la demande et rend aussitôt la main. `chatRead` rend le texte déjà écrit, et `chatStop` arrête la demande. Le programme répond à une demande à la fois : une réponse longue ne bloque donc pas les écritures de la base. Ses demandes n'ont pas d'en-tête d'origine, et Ollama les accepte. Par défaut, il refuse celles d'une extension (`chrome-extension://` n'est pas dans ses origines admises). `chatModels` lit la liste des modèles. Une réponse que personne ne relit pendant 10 minutes est oubliée.
- **Ollama par sa propre API.** Par son API compatible OpenAI, Ollama ignore la taille de contexte demandée (`num_ctx`) et coupe sans prévenir ce qui dépasse celle de son serveur : 4 096 tokens, sauf si `OLLAMA_CONTEXT_LENGTH` dit plus. Brinfolio comptait sur 8 192 : la moitié d'une demande pouvait disparaître, les consignes en premier. Un moteur local sur le port d'Ollama (11434), avec un modèle nommé, est donc demandé par `/api/chat`, avec `num_ctx` égal au contexte de sa fiche (8 192 si elle n'en dit rien) et la puissance en `think`. Depuis la page, ou par le programme local à partir de sa version 7 (`numCtx` dans `chatStart`) ; une version plus ancienne passe encore par `/v1`, où Ollama coupe à sa taille. Essayé le 23 décembre 2026 avec qwen3:8b : la fenêtre chargée suit la fiche, et un texte de 10 000 tokens est lu entier.
- **Sans le programme local**, ou avec une version plus ancienne, la page appelle directement l'adresse. La politique de contenu de l'extension autorise `http://localhost:*` et `http://127.0.0.1:*`, et aucune permission nouvelle n'est demandée. Si Ollama refuse, le message dit de le lancer avec `OLLAMA_ORIGINS=chrome-extension://*` ou d'installer la base centrale. S'il ne répond pas, le message demande s'il est lancé.
- **La session** ([openai-session.ts](../src/views/library/openai-session.ts)) suit la même interface `EngineSession` que le relais ([engines.ts](../src/views/library/engines.ts)). `reply` reçoit en plus l'historique. La réponse s'affiche au fil de son écriture, et le modèle qui a répondu est noté. `canAnswer` dit quels moteurs peuvent répondre d'ici : les relais et les moteurs compatibles OpenAI.
- **Une réponse gardée ici.** Un moteur local n'a pas de conversation à archiver. Sa réponse prend l'état `answered` (« Gardée ici ») : sans site, sans archive, avec `answeredModel`. La lecture de `consultations.json` et `analyses.json` l'accepte seulement pour un moteur qui n'est pas un relais. Attention : une version plus ancienne de Brinfolio refuse ces fichiers dès qu'ils contiennent une telle réponse. Il faut donc mettre à jour tous les navigateurs synchronisés.
- **L'historique.** À chaque question, un moteur local reçoit ses propres échanges précédents de la consultation ou du dialogue, mais pas ceux des autres moteurs (`history` dans [consultations.ts](../src/views/library/consultations.ts)). Un dialogue de l'Analyste reste attaché à son moteur dès la première réponse, archivée ou gardée ici (`continues`).
- **Paramètres → Moteurs** crée un « modèle local ». Ses champs sont le nom, l'adresse (par défaut `http://localhost:11434/v1`), le modèle (proposé par « Lire les modèles du moteur ») et la taille de contexte. La liste dit s'il reste « sur cette machine » ou part « hors de cette machine ».
- **Usages.** Le moteur local répond dans les consultations, à l'Analyste et à « Tirer les fils ». « Nouvelle conversation » ne le propose pas encore : c'est l'étape 4.
- **Le volume.** Dans l'Analyste, la ligne « ≈ N tokens » se compare à la taille de contexte du moteur quand elle est indiquée, sinon au seuil de 60 000.

**Pas fait, à reprendre :**
- **La sortie JSON imposée pour Tirer les fils.** `parseProposals` lit toujours son format texte, demandé dans la consigne. Imposer un schéma (`response_format`) demanderait un second lecteur.
- **La trace légère des appels par lots**, pour le [pilote d'annotation locale](produit/annotation-locale.md), qui n'est pas encore construit.
- **Retenir un brin dans une réponse gardée ici.** Fait à l'étape 4 (4c) : ces réponses sont désormais des archives.
- **Le filtrage par usage** se limite à `canAnswer`. Aucun usage n'exige encore de rester sur la machine : ce sera l'étape 6.

## Étape 4 — Conversations tenues dans Brinfolio, avec n'importe quel moteur

« Nouvelle conversation » propose tous les moteurs, pas seulement les sites. Le choix d'un relais ouvre la conversation sur le site, comme aujourd'hui. Le choix d'un autre moteur ouvre une conversation que Brinfolio tient lui-même.

**Une archive comme les autres.** Elle est rangée dans un dossier, porte des tags, se lit dans le lecteur, accepte les brins, s'exporte et se synchronise. Son origine est Brinfolio : `provider` prend une valeur de plus, `"brinfolio"`. Le principe de l'[architecture](architecture.md) tient : la donnée brute d'un message est ce que le moteur a renvoyé (Markdown, modèle réellement utilisé, tokens, raison d'arrêt, durée). Elle ne change plus ensuite, et l'affichage se calcule à partir d'elle par le traducteur Markdown.

**Le modèle de données** (4a, fait, [held-conversations.ts](../src/data/held-conversations.ts)). Une archive d'origine `brinfolio`, de clé `brinfolio:<uuid>`, sans adresse. `newHeldConversation` la crée vide. `withExchange` en rend une copie avec une question et sa réponse de plus. La réponse est gardée telle que le moteur l'a écrite : son Markdown, son moteur (`message.engine`, aussi dans `authorName`), son modèle. Son HTML est calculé à partir du Markdown par le même rendu que les brins, qui ne laisse passer aucun balisage. `heldHistory` donne toute la conversation au moteur suivant, quel que soit le moteur qui a écrit chaque réponse. `conversation.continues` est prévu pour la suite (4c). Une telle archive n'est jamais mise à jour depuis un site : elle est écartée des mises à jour groupées, son bouton est masqué, et la mise à jour dit pourquoi. Les exports signent chaque réponse du nom de son moteur : l'en-tête en HTML, `assistant (Qwen local)` en Markdown, `moteur="…"` au Format IA. À la lecture d'une copie, un moteur illisible est retiré du message, et la réponse reste. Le serveur MCP les nomme « Brinfolio ». Attention : une version plus ancienne de Brinfolio refuse ces archives dans la base (« conversation.json illisible »).

**Le moteur se choisit à chaque message.** Un moteur sans mémoire reçoit l'historique de toute façon (ce qui en tient, sa [mémoire](memoire.md) avant), donc changer de moteur entre deux questions ne coûte rien. Chaque réponse porte le nom du moteur qui l'a écrite.

**Nouvelle conversation et réponses** (4b, fait). « Nouvelle conversation » propose, à côté des sites, les moteurs qui peuvent répondre sans site (un modèle local, aujourd'hui), avec l'icône de Brinfolio. La page de la première question dit où le moteur répond (« sur cette machine », ou l'adresse). Il n'y a ni fenêtre ni site : la réponse s'écrit en direct, puis l'archive est créée à la première réponse et rangée là où la liste était. Dans le lecteur d'une telle conversation, « Continuer la conversation » reprend le champ « Répondre ». Son bouton de modèle devient un menu, avec les moteurs d'abord, puis les modèles du moteur choisi. Le moteur proposé est celui de la dernière réponse, s'il peut encore répondre. Chaque envoi donne toute la conversation au moteur ([relay.test.mjs](../tests/unit/relay.test.mjs) : deux moteurs, la seconde question reçoit les trois messages d'avant). L'archive est relue juste avant d'être réécrite, pour que le dossier, les tags ou les brins changés pendant la réponse ne se perdent pas. Une réponse continue et est gardée même si l'on quitte le lecteur ; quitter la page des archives l'arrête, après avertissement. Une réponse arrêtée ou en échec n'est pas gardée : la question revient dans le champ si rien n'avait été écrit. Les relais n'y étaient pas proposés : un site garde sa propre conversation. L'étape 8 les y ajoute, en leur redonnant ce qu'ils n'ont pas vu.

**Continuer ailleurs une conversation archivée.** Dans « Répondre », le destinataire par défaut reste le site de la conversation, par le relais. Choisir un autre moteur crée une **suite** : une nouvelle conversation Brinfolio qui renvoie à l'archive d'origine et au message où elle s'en détache. L'archive capturée n'est jamais modifiée. L'historique part sous forme de messages par rôle, ou en Format IA s'il dépasse la taille du moteur. C'est le prolongement de « Reprendre une conversation archivée sur un autre site », déjà fait, sans passer par un autre site.

**Suites et réponses gardées** (4c, fait). Dans « Répondre » d'une conversation archivée, le bouton « Autre moteur » proposait les moteurs sans site (depuis l'étape 8, ils sont dans le menu des modèles). En choisir un prépare une suite : le champ devient « Continuer avec … », et le brouillon est gardé. Le menu permet de revenir au site tant que rien n'est envoyé. À la première réponse, une archive `brinfolio` est créée sous le titre « Suite : … », avec `conversation.continues` (l'archive d'origine et son dernier message), dans son dossier et avec ses tags. L'original n'est pas modifié. À chaque question, le moteur reçoit l'original jusqu'à ce message, puis la suite (`continuedHistory`, relu au moment de l'envoi). Sous le titre de la suite, « Suite de « … » (Claude) » ramène à l'original, sur le message où elle s'en détache. Dans les consultations et l'Analyste, une réponse d'un moteur local est gardée dans une conversation tenue ici, une par moteur et par consultation, continuée d'une question à l'autre comme un site garde la sienne. Elle passe à l'état `saved`, avec un `source` vers cette archive (`brinfolio:…`, sans adresse), donc « Retenir » et « Voir le message » marchent comme pour un site. Si l'archive ne peut pas être enregistrée, la réponse reste dans la consultation, à l'état `answered`. La synchronisation accepte ces `source`, et seulement vers une archive `brinfolio`. Attention : une version plus ancienne de Brinfolio les refuse.

**Reste ouvert.** Envoyer l'historique en Format IA quand il dépasse la taille du moteur : aujourd'hui, il part toujours message par message. Laisser répondre un relais dans une conversation tenue ici : c'est l'étape 8. Garder une réponse arrêtée en cours de route.

**Ce que ces conversations n'ont pas**, dit au moment du choix : la recherche web, les artefacts, les fichiers et les outils des sites, la mémoire des comptes. Brinfolio n'en reproduit aucun au départ. L'écran se limite au texte, au Markdown, à l'écriture en direct, à « Arrêter », à la copie et à « Retenir ». Les images viennent ensuite, pour les moteurs qui les acceptent.

**Positionnement.** [positionnement.md](produit/positionnement.md) relève déjà que l'accès à plusieurs assistants depuis une interface commune peut motiver l'installation. Ces conversations en sont la forme la plus directe. Elles font aussi de Brinfolio un client de conversation, ce qu'il n'était pas. Ce document propose de s'en tenir à ce client minimal tant que les essais ne demandent pas plus.

## Étape 5 — Moteurs à clé d'API

- **Genres.** `anthropic` pour l'API Messages, `openai` pour OpenAI, Mistral, OpenRouter et les autres services compatibles.
- **La clé** reste sur l'appareil : gardée par le programme local quand il est installé, sinon dans `chrome.storage.local`, hors de toute sauvegarde, synchronisation et export. Un moteur arrivé par synchronisation sans sa clé s'affiche « clé à saisir sur cet appareil ».
- **Le coût.** Les tokens consommés sont notés sur chaque réponse. Paramètres → Moteurs montre le total par moteur et par mois. Un plafond facultatif bloque l'envoi au-delà.
- **[PRIVACY.md](../PRIVACY.md)** dit ce qui part, vers qui, et où les clés sont gardées.

**Les clés** (5a, fait). Paramètres → Moteurs propose quatre genres : un site, un modèle local, une API compatible OpenAI avec une clé, l'API d'Anthropic ([anthropic-session.ts](../src/views/library/anthropic-session.ts) : l'API Messages en flux, `max_tokens` 8192, l'en-tête `anthropic-dangerous-direct-browser-access` qu'elle demande à une page). La fiche ne dit que `usesKey` ; la clé est saisie dans un champ masqué et gardée dans `chrome.storage.local` ([keys.ts](../src/engines/keys.ts)), que rien ne synchronise. Laisser le champ vide garde la clé ; « Oublier la clé de cet appareil » l'efface, comme la suppression du moteur. La liste dit « clé sur cet appareil » ou « clé à saisir sur cet appareil » ; un envoi sans clé dit où la saisir. Les messages d'erreur disent une clé refusée (401, 403), une limite atteinte (429) et ce que l'API en dit.

**Ce que la page peut joindre.** La règle de sécurité (CSP) des pages de l'extension nomme les API une à une (`directApis` : Anthropic, OpenAI, Mistral, OpenRouter, Groq, DeepSeek, xAI, Gemini), plutôt que d'ouvrir toutes les adresses `https:` ; un test vérifie que le manifeste et la liste concordent. L'accès à ces services est une permission facultative, demandée quand un tel moteur est enregistré ou ses modèles lus : sans elle, seul un service qui accepte les appels des pages (CORS) répond, comme ceux d'Anthropic et d'OpenAI. Une autre API compatible OpenAI passe par la base centrale, version 5 : elle reçoit la clé avec chaque demande et ne la garde pas. Une API d'Anthropic n'est jointe qu'à son adresse. Écart avec le plan : la clé n'est pas gardée par la base centrale quand elle est installée ; elle l'est par le navigateur, et ne va à la base que pour une API hors de la liste.

**Le coût** (5b, fait). Le décompte vient de l'API : Anthropic le donne dans son flux (la question, avec ce qui est lu ou écrit dans le cache, puis la réponse) ; une API compatible OpenAI le donne quand on le lui demande (`stream_options`), sauf Mistral, qui refuse les champs qu'il ne connaît pas et le donne de lui-même ; la base centrale le demande et le transmet aussi. Il est gardé sur chaque réponse (`usage` d'une réponse de consultation, d'un message d'une conversation tenue ici) et ajouté au compte du moteur pour le mois ([engine-usage.ts](../src/data/engine-usage.ts)). Ce compte est celui de l'appareil : il n'est pas synchronisé, chaque navigateur compte ce qu'il a envoyé. La fiche d'une API peut dire ses prix ($ par million de tokens, en entrée et en sortie) et un plafond par mois, en tokens ; Paramètres → Moteurs montre, pour les trois derniers mois, les tokens, le nombre de réponses, l'estimation du coût et le plafond. Une fois le plafond atteint, aucune question ne part vers ce moteur, et le message dit où le relever. Un modèle local n'est pas compté. Reste ouvert : l'estimation du coût dans la ligne « ≈ N tokens » de l'Analyste, le décompte affiché sous chaque réponse, et un compte commun à tous les navigateurs.

## Étape 6 — Usages automatiques

Le bilan d'une consultation, la présélection après chaque réponse et l'analyse en arrière-plan envoient sans clic. Ils n'acceptent que des moteurs `background`. Leur destinataire est annoncé quand on les active, comme le prévoit [analyste.md](produit/analyste.md). Par défaut, ils sont limités aux moteurs qui ne quittent pas la machine. Si le moteur choisi est indisponible, l'usage s'arrête et le dit, sans en prendre un autre.

**Le bilan de fin de tour** (fait, [consultation-review.ts](../src/views/library/consultation-review.ts)), premier et seul usage automatique, dans la première version que décrit [analyste.md](produit/analyste.md#le-bilan-de-fin-de-tour) : une présélection de brins. Quand un tour de consultation est fini, la question et les réponses écrites partent sans clic au moteur du bilan, qui propose au plus 8 passages, cités mot pour mot avec le numéro de leur réponse et une raison. Seules les citations retrouvées dans leur réponse sont gardées (Markdown, guillemets et espaces mis à part) ; les autres sont comptées « introuvables ». Les passages attendent sous le tour, dans « À examiner » : « Retenir » en fait un brin de l'archive de la réponse (retrouvé dans le texte archivé malgré les différences d'espaces), « Écarter » le retire. Le bilan est gardé sur le tour (`turn.review`, synchronisé dans `consultations.json`) et fait partie de l'Analyste : il en suit le réglage de sauvegarde et disparaît avec lui.
- **Le moteur.** Paramètres → Analyste → « Préparer un bilan à la fin de chaque tour de consultation » (actif par défaut), « Moteur du bilan » et « Autoriser un moteur hors de cette machine ». Seuls les moteurs sans fenêtre sont proposés (`background` : un modèle local, une API ; jamais un relais) ; une API n'est choisissable qu'une fois autorisée. Sans choix, c'est le premier modèle de cette machine ; sans modèle local, aucun bilan n'est fait, et rien ne le dit dans la consultation, pour ne pas encombrer chaque titre. Un moteur choisi puis supprimé, ou une API qui n'est plus autorisée, n'est jamais remplacé : la consultation dit pourquoi il n'y a pas de bilan.
- **L'annonce.** Sous le titre de la consultation : « Bilan de fin de tour : les réponses de chaque tour partent sans clic à « Qwen local », sur cette machine », avec « Couper pour cette consultation » (`reviewOff`, gardé avec elle) ou « Le rétablir ».
- **Arrêter et relancer.** Un bilan en cours s'arrête par son bouton, quand on le coupe ou quand on ferme la consultation, et se dit « Arrêté ». Un bilan arrêté, en échec, ou resté « en préparation » parce que sa page a été fermée, se relance d'un clic.
- **Corrigé en passant.** Retenir un passage d'une réponse d'un moteur local échouait depuis 4c : `sourceMessage` attendait l'archive du site de la réponse, qui n'en a pas. Il attend désormais une conversation tenue ici.
- **Reste ouvert.** Les autres rubriques du bilan (accords et désaccords, relance suggérée), la présélection après chaque réponse, l'analyse en arrière-plan, et un usage par lots avec sa trace légère.

## Étape 7 — Essais

Les tests unitaires couvrent chaque étape (capacités, filtrage, reconstruction du dialogue, moteur copié dans les réponses, `moteurs.json` sans les clés, décompte, plafond, bilan). Les essais vérifient le reste avec de vrais modèles et de vraies clés. Les faire dans l'ordre : chacun prépare le suivant. Noter pour chacun ce qui diffère de « Attendu ».

**Avant de commencer.** Recharger l'extension. Pour l'essai 6 seulement, réinstaller la base centrale (version 5) : `powershell -ExecutionPolicy Bypass -File host\install.ps1 -ExtensionId <id de l'extension>`.

1. **Rien n'a changé pour qui n'a créé aucun moteur.** Dans un profil sans moteur, ouvrir une conversation archivée, « Répondre », une consultation à deux sites, « Tirer les fils ». *Attendu :* comme avant, sans mention de bilan sous le titre des consultations.
2. **Un modèle local, en conversation.** « Nouvelle conversation » → le moteur local → une question, puis une deuxième en choisissant un autre modèle dans le menu. *Attendu :* aucune fenêtre ; la conversation apparaît dans la liste, icône Brinfolio ; chaque réponse signée de son moteur et de son modèle ; la deuxième tient compte de la première.
3. **Une suite locale.** Une conversation Claude archivée → menu des modèles → « Continuer ici avec un autre moteur » → le modèle local → une question. *Attendu :* une archive « Suite : … », le lien « Suite de « … » (Claude) » sous son titre ; la conversation Claude inchangée ; le modèle connaît ce qui s'y disait.
4. **Une clé d'API.** Paramètres → Moteurs → « L'API d'Anthropic, avec une clé » (ou OpenAI, Mistral…) : la clé, « Lire les modèles du moteur », un modèle, des prix, un plafond. *Attendu :* le navigateur demande l'accès au service ; « clé sur cet appareil » dans la liste. Puis une « Nouvelle conversation » avec ce moteur : la réponse s'écrit en direct ; Paramètres → Moteurs montre les tokens du mois et leur coût estimé, à comparer avec la console du service.
5. **La clé reste ici.** Après une synchronisation : chercher la clé dans `moteurs.json` (dossier de sauvegarde, Drive, base centrale) et dans un export. *Attendu :* introuvable ; dans un autre navigateur synchronisé, le moteur est là, « clé à saisir sur cet appareil », et un envoi dit où la saisir.
6. **Une API hors de la liste** (Together, Fireworks…), genre « API compatible OpenAI ». *Attendu :* sans la base centrale version 5, le message dit de l'installer ; avec elle, la réponse arrive.
7. **Le plafond.** Mettre un plafond plus bas que le total du mois, puis envoyer. *Attendu :* rien ne part, le message dit le plafond et où le relever.
8. **Le bilan avec le modèle local.** Une consultation à deux sites. *Attendu :* sous le titre, le moteur du bilan annoncé ; après les réponses, « Bilan · En préparation », puis des passages cités mot pour mot. « Retenir » en fait un brin (visible dans « Brins ») ; « Écarter » le retire ; « Couper pour cette consultation » : plus de bilan au tour suivant. Juger la qualité : passages pertinents ? combien d'« introuvables » ?
9. **Tirer les fils avec le modèle local** (Ollama, CPU seul, Qwen3 4B par exemple), puis avec un site, sur la même conversation. *Attendu :* des fils « Proposé » dans les deux cas ; comparer leur nombre, leur justesse et la durée.
10. **Aller et retour entre un site et un modèle local** (étape 8). Une conversation Claude archivée → menu des modèles → « Continuer ici avec un autre moteur » → le modèle local → deux questions. Puis « Moteur : … » → Claude → une question. *Attendu :* la fenêtre de Claude rouvre la conversation d'origine ; le message collé commence par « [Brinfolio · contexte] » et ne contient que les deux échanges locaux ; Claude répond à la question, pas au contexte ; sa réponse apparaît dans la suite sous « Claude ». Dans la conversation Claude archivée, la question montre « Contexte redonné par Brinfolio · 4 messages », replié. Refaire depuis une conversation tenue ici avec ChatGPT, jamais vu : une nouvelle conversation sur ChatGPT, rangée dans le même dossier, reçoit tout l'historique. Noter la longueur au-delà de laquelle chaque site refuse ou coupe le message.

Ce que ces essais révèlent va dans [TODO.md](../TODO.md), ou corrige ce plan.

## Étape 8 — Passer d'un site à un moteur local et revenir, dans une même conversation

**Le besoin.** Aujourd'hui, on va d'un site vers un moteur local par une suite (4c), et l'on change de moteur à chaque message dans une conversation tenue ici (4b). On ne peut pas revenir vers un site. La personne veut alterner : avancer avec un modèle local, prendre l'avis d'un modèle frontière au moment utile, puis repartir en local, sans perdre le fil et sans tout recoller à la main.

**Le principe : un seul endroit fait foi.** C'est la conversation tenue dans Brinfolio. Un site y devient un **moteur à mémoire** : il garde sa propre conversation sur son site, et il ne connaît que ce qu'on lui a envoyé. Un moteur local ou une API reste un **moteur sans mémoire**, qui reçoit tout l'historique à chaque message, comme aujourd'hui. À chaque changement de moteur, on redonne au moteur choisi ce qui lui manque, et seulement cela.

**Le repère « vu jusqu'à ».** La conversation tenue ici garde, pour chaque site qui y a répondu, l'adresse de sa conversation sur le site et le dernier message qu'il connaît (`conversation.threads`, par moteur : `{ url, seen }`). Ce repère avance à chaque échange avec ce site. Il voyage avec l'archive : il ne contient rien de secret.

**Le rattrapage.** Quand on envoie à un site, le message part en deux parties :
1. Les messages que le site n'a pas vus, en Format IA, sous une consigne nette : « Contexte : la conversation a continué avec Qwen local. Lisez-le, n'y répondez pas. »
2. La question.

La première fois qu'un site répond dans la conversation, il n'a rien vu : une nouvelle conversation s'ouvre sur le site avec tout l'historique, comme « Reprendre ailleurs ». Ensuite, seuls les échanges écrits depuis son dernier passage partent. Un moteur sans mémoire ne reçoit jamais de rattrapage : il a déjà tout.

**Depuis une conversation d'un site.** Choisir un moteur local dans le menu « Modèle » transforme la conversation en conversation tenue ici, sans geste à part : une suite (4c) dont le site est déjà le premier moteur à mémoire, avec son repère au dernier message archivé. Le bouton « Autre moteur » disparaît. Revenir au site continue sa conversation d'origine, avec le rattrapage.

**Ce que garde l'archive du site.** Le fil sur le site contient désormais ces blocs de rattrapage. Le rattrapage porte une marque reconnaissable (une première ligne fixe). Dans le lecteur, un message qui la porte se replie en « Contexte redonné : 2 échanges avec Qwen local ». La conversation tenue ici reste la lecture de référence, et la réponse du site y est gardée sous son nom, comme celle d'un autre moteur.

**Limites à accepter.**
- Sur claude.ai ou ChatGPT, la conversation montre ces blocs : rouverte directement sur le site, elle paraît décousue.
- Un long rattrapage peut dépasser ce que le champ du site accepte. Au-delà d'un seuil, à mesurer pendant les essais, Brinfolio prévient avant d'envoyer. Il peut proposer un résumé par un moteur local, montré et modifiable avant de partir.
- Le site peut répondre au contexte au lieu de la question. La consigne et l'ordre (le contexte, puis la question) y parent ; l'essai dira si cela suffit.
- Un site garde des choses que Brinfolio ne voit pas : sa mémoire de compte, ses fichiers, ses artefacts. Le rattrapage ne les transmet pas dans l'autre sens.

**Sous-étapes.**

| | Contenu | État |
|---|---|---|
| 8a | Le repère par moteur, et le calcul du rattrapage : ce qui manque à un moteur, sous quelle forme. Fonctions pures, testées. | Fait |
| 8b | Les sites dans le menu « Moteur » d'une conversation tenue ici : nouvelle conversation sur le site avec tout l'historique, puis rattrapage. | Fait |
| 8c | Depuis une conversation d'un site, choisir un moteur local la transforme en conversation tenue ici ; revenir au site reprend sa conversation. « Autre moteur » disparaît. | Fait |
| 8d | Dans le lecteur, les messages de rattrapage repliés. Le seuil de taille et l'avertissement. | Fait |
| 8e | Essais : un aller-retour Claude → Qwen local → Claude, puis le même avec ChatGPT ; noter les réponses au contexte et la taille limite de chaque site. | À faire |

**Ce qui est fait** ([held-conversations.ts](../src/data/held-conversations.ts), [library.ts](../src/views/library/library.ts)).
- **Le modèle.** `conversation.threads` garde, par moteur à site, `{ key, url, seen }`. `withExchange` le pose ou l'avance quand un site répond. `siteThread` le retrouve ; dans une suite d'une conversation de ce site, sans repère encore, c'est la conversation d'origine, lue jusqu'au message où la suite s'en détache. Deux moteurs du même site partagent sa conversation. `conversationLine` met bout à bout l'origine d'une suite et la suite, chaque message signé (« Vous », le nom du moteur). `unseen` donne ce qu'un site n'a pas vu, tout pour un site nouveau, et tout aussi si son dernier message a disparu : mieux vaut trop que pas assez.
- **Le message.** `catchUpMessage` : la question seule quand le site a tout vu ; sinon `[Brinfolio · contexte]`, une consigne (« Lisez-la comme contexte, sans y répondre : ma question suit »), chaque message manqué entre `<message auteur="…">`, `[Brinfolio · fin du contexte]`, puis la question. La conversation tenue ici ne garde que la question.
- **L'envoi.** Le panneau « Qui répond » d'une conversation tenue ici (voir plus bas) propose aussi les sites. Un site choisi y montre ses modèles et ses niveaux de puissance tels qu'ils ont été lus la dernière fois sur cet appareil, où que ce soit ([site-models.ts](../src/views/library/site-models.ts) : des noms seulement, gardés à chaque lecture du menu d'un site) : « Celui du site », puis chaque modèle ; « Celle du site », puis chaque niveau. « Relire les modèles sur le site » ouvre sa fenêtre pour les lire à nouveau ; jamais sans ce clic. Le choix vaut pour les messages suivants, s'affiche sur le bouton (« Moteur : Gemini · Aide au quotidien · Moyen »), et est réglé puis vérifié sur le site avant l'envoi : non confirmé, la question ne part pas. Sans choix, c'est celui de la fiche du moteur, sinon celui du site. Au-delà de 60 000 caractères, Brinfolio demande avant d'envoyer. La conversation du site est archivée comme les autres, la première fois dans le dossier de la conversation tenue ici. Sa réponse est gardée ici sous le nom du moteur. Si l'archive du site n'a pas pu être mise à jour, la réponse est gardée quand même, et l'état le dit.
- **Depuis un site.** Le menu des modèles d'une conversation d'un site finit par « Continuer ici avec un autre moteur » : les moteurs sans site. Le bouton « Autre moteur » n'existe plus. Une suite pas encore commencée ne propose pas les sites (« Répondre plutôt sur … » y ramène) ; une fois commencée, choisir le site de l'origine reprend sa conversation, avec le rattrapage.
- **Le lecteur.** Dans l'archive d'un site, une question qui commence par `[Brinfolio · contexte]` montre « Contexte redonné par Brinfolio · N messages », replié, puis la question. Le contexte est affiché comme texte, jamais comme balisage.
- **La synchronisation.** À la lecture d'une copie, un repère n'est gardé que dans une conversation tenue ici, et seulement s'il pointe vers une adresse de claude.ai, chatgpt.com ou gemini.google.com, avec une clé de ce genre : sa conversation s'ouvre dans une fenêtre, jamais ailleurs.
- **« Qui répond »** ([who-answers.ts](../src/views/library/who-answers.ts)). La pastille du champ dit qui répondra : le logo du moteur (celui du site ou du fournisseur de l'API, sinon un écran pour cette machine, une clé pour une autre API), puis le moteur, son modèle et sa puissance. Elle ouvre un panneau posé sur le champ, de sa largeur et de taille fixe, qui monte en fondu ; seule la liste des modèles défile. Quand un long texte ne laisse plus de place au-dessus du champ, le panneau se pose sur le texte, au-dessus des boutons du champ. Le même panneau sert dans la conversation d'un site (répondre, nouvelle conversation, tirer les fils) : le site seul, ses modèles et sa puissance lus en l'ouvrant et réglés sur « Utiliser », sans « Celui du site » ni « Pour ce message seulement » ; pour une conversation archivée, les moteurs locaux et d'API en dessous, pour en faire une suite tenue ici ; et « Diagnostiquer le site… ». En haut, les quatre derniers choix envoyés sur cet appareil, en un clic. À gauche, les moteurs groupés : « Sur cette machine », « Avec une clé d'API », « Sur vos comptes ». À droite, le moteur choisi : où il répond, ses modèles en cartes (lus sur le moteur ; pour un site, tels que lus la dernière fois, avec « Relire sur le site »), la puissance en boutons (celle d'un site telle que lue ; pour une API ou un modèle local, « Par défaut », puis Basse, Moyenne, Haute, et chez Anthropic Très haute et Max), et ce qui partira avec la question : pour un site, ce qu'il a déjà vu et ce qui lui sera redonné ; pour un autre moteur, toute la conversation, avec le coût estimé en entrée et la part du plafond du mois pour une API qui a des prix ou un plafond. Rien ne change avant « Utiliser » ; « Pour ce message seulement » revient au choix d'avant une fois la réponse gardée. Sous le champ, une seule ligne, et seulement quand il y a quelque chose à savoir : un site qui n'a pas tout vu (« Voir » montre exactement ce qui partira), ou le coût d'une API. Chaque réponse est signée de son moteur, de son modèle et de sa puissance (`message.power`).
- **La puissance d'une API ou d'un modèle local** ([engine.ts](../src/engines/engine.ts), `API_POWERS`). Elle part avec la question : `output_config.effort` pour l'API d'Anthropic, `reasoning_effort` pour une API compatible OpenAI et pour Ollama. Un modèle qui ne réfléchit pas la refuse, et l'échec le dit. Par la base centrale, il faut sa version 6, qui ne transmet qu'un niveau connu (low, medium, high).
- **Reste ouvert.** Le résumé d'un long rattrapage par un moteur local. « Redemander à… » sous une réponse, pour poser la même question à un autre moteur. Une réponse de site arrêtée n'avance pas le repère : la question partie reste sur le site, et le rattrapage suivant la redonne.

Les parcours que ce changement modifie sont décrits dans [parcours.md](parcours.md).

## Étape 9 — Une seule page pour la première question

« + Nouvelle question » remplace « + Nouvelle conversation » et « + Nouvelle consultation » ([library.ts](../src/views/library/library.ts), `openComposer`). La page porte les destinataires en puces au-dessus du champ : un seul fait une conversation, deux ou plus une consultation. L'adresse les garde (`?new=claude,own:…`).
- **Ajouter.** « ＋ Ajouter » ouvre une recherche parmi tous les moteurs, groupés par l'endroit où ils répondent, les récents d'abord ([engine-search.ts](../src/views/library/engine-search.ts)) ; elle tient avec cinquante moteurs, et finit par « Ajouter un moteur… », qui mène à Paramètres → Moteurs.
- **Régler après l'ajout.** Un moteur ajouté prend les réglages avec lesquels il a servi la dernière fois. Sa puce ouvre « Qui répond » pour lui seul (sans la colonne des moteurs), avec « Changer de moteur… » et « Retirer ». Ajouté une seconde fois, il prend un autre modèle et son panneau s'ouvre aussitôt.
- **Les voix.** Une consultation peut interroger le même moteur plusieurs fois : Sonnet et Opus sur Claude, à des puissances différentes. Chaque voix a son modèle, sa puissance et sa propre conversation (`Answer.voice`, `id`, `id~2`… ; `history` et `previous` par voix). Une réponse sans `voice` vient de la voix du moteur.
- **Retenus.** Les derniers destinataires choisis ensemble (`archivist.compose.picks`) ; « + Nouvelle consultation » d'une consultation ouverte ramène à cette page avec eux.

## Étape 10 — Paramètres en volets

Quatre volets choisis à gauche (en haut sur un écran étroit), chacun avec son adresse : `?settings#moteurs`, `#sauvegarde`, `#analyste`, `#affichage`. Chaque réglage est une ligne ([settings-rows.ts](../src/views/library/settings-rows.ts)). Les moteurs sont des cartes groupées par l'endroit où ils répondent, avec des pastilles (intégré, clé sur cet appareil ou à saisir, sur ou hors de cette machine) ; un groupe vide dit quoi ajouter. Le formulaire commence par le genre, en tuiles. Les sessions Claude Code sont rangées sous Sauvegarde.

## Étape 11 — Le contexte de chaque moteur

La fenêtre d'un moteur (« Qui répond », [who-answers.ts](../src/views/library/who-answers.ts)) a deux onglets : « Modèle » (modèle et puissance) et « Contexte » ([engine-context.ts](../src/views/library/engine-context.ts)). « Contexte » a trois parties :
- **Déjà reçu.** Ce que le moteur a reçu ici.
  - Dans une consultation : les échanges de la voix depuis le début de sa conversation, avec la mémoire et les blocs qui les ont accompagnés (`voiceReceived`, [consultation-context.ts](../src/views/library/consultation-context.ts)).
  - Dans une conversation tenue ici, pour un site : les messages qu'il a lus. Les blocs joints à ses réponses sont enregistrés sur le message, par nom et par longueur (`ArchivedMessage.context`).
  - Un moteur sans dialogue ne garde rien, et la fenêtre le dit.
- **Part avec le prochain message.** Ce qui part d'office, sans demande : pour un site, ce qu'il n'a pas vu ; pour un moteur sans dialogue, la mémoire et les derniers messages selon le plan ([talk-context.ts](../src/views/library/talk-context.ts)).
- **À joindre au prochain message.** Des cases, comme le « Contexte » de l'Analyste. Chaque bloc part avant la question, sous son nom, et son poids est comparé à ce que lit le moteur.
  - Consultation : les autres réponses à la dernière question, la mémoire de chaque conversation source, les décisions confirmées. Une nouvelle voix reçoit d'emblée la mémoire de l'unique conversation source.
  - Conversation : les brins retenus pour tous les moteurs. Pour un site, aussi la mémoire et les fils liés, qui partent déjà d'office vers les autres moteurs.
  - Conversation propre à un site (capturée ou commencée dessus) : il l'a toute ; on peut lui joindre sa mémoire, ses fils liés et ses brins, que le site ne connaît pas (`siteOwnContext`). Un autre moteur choisi là commence une suite, avec ce qu'on lui a joint.
  - Page d'une nouvelle question : l'onglet dit qu'il n'y a encore rien.

Un moteur ajouté à une consultation commencée ouvre sa fenêtre sur « Contexte » quand il y a quelque chose à lui joindre : il arrive sans rien, et son modèle reprend déjà les réglages de la dernière fois. Une seconde voix d'un même moteur se distingue de la première par son modèle : sa fenêtre passe en deux étapes, « Modèle » puis « Suivant : Contexte → », où sont « ← Modèle » et « Utiliser ». Chaque voix a son propre contexte joint. Partout ailleurs, la fenêtre s'ouvre sur « Modèle », dont le résumé du bas (« Nouvelle conversation… ») mène à « Contexte ».

Les blocs joints s'affichent sur la puce du moteur (« +2 contextes »). Ils ne valent que pour le message suivant. Dans une consultation, ils restent sur la réponse (`Answer.joined`) et la voix les relit avec ses échanges.

## Pistes

- **La mémoire d'une conversation.** Un moteur sans mémoire reçoit l'historique tant qu'il tient, sa mémoire avant les derniers échanges au-delà : [memoire.md](memoire.md).
