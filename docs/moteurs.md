# Moteurs — plan de mise en œuvre

Un **moteur** est ce qui répond quand Brinfolio pose une question à une IA. C'est une fiche que la personne nomme elle-même : « Opus via claude.ai », « Qwen3 4B local », « Sonnet API perso ». Aujourd'hui, un seul genre de moteur existe : le relais, qui écrit dans claude.ai, ChatGPT ou Gemini avec les comptes de la personne. Ce plan en fait un genre parmi d'autres, à côté des modèles locaux et des API à clé, et le rend disponible partout où l'app choisit aujourd'hui un site, y compris pour converser.

Les docs produit prévoient déjà « trois modes d'exécution » : le [moteur local facultatif](produit/annotation-locale.md), le relais et une API configurée ([composition-et-evaluation.md](produit/composition-et-evaluation.md#réglages-et-profils)). Ce document dit comment les réunir, dans quel ordre, et où en est chaque étape.

| Étape | Contenu | État |
|---|---|---|
| 1 | Le moteur, et le relais comme premier moteur | Fait |
| 2 | Choisir un moteur partout où l'on choisit un site | Fait |
| 3 | Moteur local, par le programme local | À faire |
| 4 | Conversations tenues dans Brinfolio, avec n'importe quel moteur | À faire |
| 5 | Moteurs à clé d'API | À faire |
| 6 | Usages automatiques | À faire |
| 7 | Essais | À faire |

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

**Reporté à l'étape 3**, faute de moteur concerné avant :
- **Le filtrage par capacités.** Les listes de destinataires ne montrent que les moteurs compatibles avec l'usage et grisent les autres, avec la raison (« ne garantit pas une réponse JSON », « envoie hors de la machine »).
- **Le volume.** La ligne « ≈ N tokens » compare la taille à `contextTokens` du moteur, au lieu du seuil unique de 60 000. Pour un moteur payant, elle ajoute une estimation du coût.
- **Le modèle qui a répondu.** Le relais garde « non confirmé ». Une API dit quel modèle a répondu, et c'est ce nom qui est noté.

## Étape 3 — Moteur local, par le programme local

Le premier moteur qui n'est pas un relais. Le genre `openai` parle à `/v1/chat/completions`, qu'Ollama, LM Studio, llama.cpp et vLLM servent tous.

- **Par le [programme local](../host/archivist-host.mjs)** : une demande de plus, qui relaie l'appel et renvoie la réponse au fil de son écriture. Ollama refuse par défaut les requêtes venant d'une extension tant que `OLLAMA_ORIGINS` n'est pas réglé, alors que le programme local n'a pas ce problème.
- **Sans le programme local**, le service worker appelle directement l'adresse, avec la permission d'hôte demandée à la création du moteur. La fiche explique comment régler `OLLAMA_ORIGINS` si l'appel est refusé.
- **Premiers usages** : Tirer les fils (avec une sortie JSON imposée, que `parseProposals` n'a plus à deviner), puis le [pilote d'annotation locale](produit/annotation-locale.md), qui attend précisément ce moteur.
- **Une réponse, une archive** : voir l'étape 4. Pour les lots de l'annotation, une trace légère (moteur, consigne, passages, réponse) gardée à côté, comme les dialogues de l'Analyste.

## Étape 4 — Conversations tenues dans Brinfolio, avec n'importe quel moteur

« Nouvelle conversation » propose tous les moteurs, pas seulement les sites. Le choix d'un relais ouvre la conversation sur le site, comme aujourd'hui. Le choix d'un autre moteur ouvre une conversation que Brinfolio tient lui-même.

**Une archive comme les autres.** Elle est rangée dans un dossier, porte des tags, se lit dans le lecteur, accepte les brins, s'exporte et se synchronise. Son origine est Brinfolio : `provider` prend une valeur de plus, `"brinfolio"`. Le principe de l'[architecture](architecture.md) tient : la donnée brute d'un message est ce que le moteur a renvoyé (Markdown, modèle réellement utilisé, tokens, raison d'arrêt, durée). Elle ne change plus ensuite, et l'affichage se calcule à partir d'elle par le traducteur Markdown.

**Le moteur se choisit à chaque message.** Un moteur sans mémoire reçoit tout l'historique de toute façon, donc changer de moteur entre deux questions ne coûte rien. Chaque réponse porte le nom du moteur qui l'a écrite.

**Continuer ailleurs une conversation archivée.** Dans « Répondre », le destinataire par défaut reste le site de la conversation, par le relais. Choisir un autre moteur crée une **suite** : une nouvelle conversation Brinfolio qui renvoie à l'archive d'origine et au message où elle s'en détache. L'archive capturée n'est jamais modifiée. L'historique part sous forme de messages par rôle, ou en Format IA s'il dépasse la taille du moteur. C'est le prolongement de « Reprendre une conversation archivée sur un autre site », déjà fait, sans passer par un autre site.

**Ce que ces conversations n'ont pas**, dit au moment du choix : la recherche web, les artefacts, les fichiers et les outils des sites, la mémoire des comptes. Brinfolio n'en reproduit aucun au départ. L'écran se limite au texte, au Markdown, à l'écriture en direct, à « Arrêter », à la copie et à « Retenir ». Les images viennent ensuite, pour les moteurs qui les acceptent.

**Positionnement.** [positionnement.md](produit/positionnement.md) relève déjà que l'accès à plusieurs assistants depuis une interface commune peut motiver l'installation. Ces conversations en sont la forme la plus directe. Elles font aussi de Brinfolio un client de conversation, ce qu'il n'était pas. Ce document propose de s'en tenir à ce client minimal tant que les essais ne demandent pas plus.

## Étape 5 — Moteurs à clé d'API

- **Genres.** `anthropic` pour l'API Messages, `openai` pour OpenAI, Mistral, OpenRouter et les autres services compatibles.
- **La clé** reste sur l'appareil : gardée par le programme local quand il est installé, sinon dans `chrome.storage.local`, hors de toute sauvegarde, synchronisation et export. Un moteur arrivé par synchronisation sans sa clé s'affiche « clé à saisir sur cet appareil ».
- **Le coût.** Les tokens consommés sont notés sur chaque réponse. Paramètres → Moteurs montre le total par moteur et par mois. Un plafond facultatif bloque l'envoi au-delà.
- **[PRIVACY.md](../PRIVACY.md)** dit ce qui part, vers qui, et où les clés sont gardées.

## Étape 6 — Usages automatiques

Le bilan d'une consultation, la présélection après chaque réponse et l'analyse en arrière-plan envoient sans clic. Ils n'acceptent que des moteurs `background`. Leur destinataire est annoncé quand on les active, comme le prévoit [analyste.md](produit/analyste.md). Par défaut, ils sont limités aux moteurs qui ne quittent pas la machine. Si le moteur choisi est indisponible, l'usage s'arrête et le dit, sans en prendre un autre.

## Étape 7 — Essais

- Tests unitaires : capacités, filtrage par usage, reconstruction du dialogue, copie du moteur dans les réponses, synchronisation de `moteurs.json` sans les clés.
- Relais : aucun changement visible pour une personne qui n'a créé aucun moteur.
- Ollama sur Windows, CPU seul : Tirer les fils avec Qwen3 4B, et comparaison de la qualité avec le relais.
- Une conversation Brinfolio avec deux moteurs, puis la suite locale d'une conversation Claude archivée.
- Une clé d'API saisie dans un navigateur, absente du dossier de sauvegarde, de Drive et de la base centrale.
