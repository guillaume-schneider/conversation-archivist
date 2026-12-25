# Stratégie produit, fondements du modèle et veille concurrentielle

Ce document synthétise la réflexion stratégique issue de la confrontation du projet Brinfolio aux modèles concurrents, à la littérature en sciences cognitives/HCI et aux contraintes d’exécution d’un développement indépendant. Il complète [Positionnement, concurrence et monétisation](positionnement.md), [Vision et modèle de connaissance](connaissance.md) et [Plateformes, déploiement et modèle économique](plateformes-et-modele.md).

---

## 1. Positionnement fondateur : souveraineté cognitive et capitalisation

### La distinction centrale : Production ≠ Capitalisation

Une confusion courante dans les outils IA consiste à mélanger l’espace où l’on **produit** de la matière intellectuelle (discussions, recherches, brouillons) et l’espace où l’on **capitalise** ce qui mérite d’être conservé, vérifié et réutilisé.

| Activité | Rôle | Exemples |
|---|---|---|
| **Production** | Explorer, questionner, confronter, expérimenter, résoudre | Conversations ChatGPT/Claude/Gemini, sessions Claude Code/Codex, lectures, entretiens |
| **Capitalisation** | Sélectionner, distiller, relier, arbitrer, réviser, mobiliser | Brins, fils, folios, contexte transmis aux agents ou à la documentation |

**Principe directeur :** Brinfolio ne cherche pas à remplacer tous les outils de production intellectuelle. Il se place comme **l’interface entre l’information brute et les projets** (documentation technique, agents de code, décisions d’architecture), afin de ne jamais repartir de zéro.

### Souveraineté cognitive : portabilité en entrée, capitalisation en rétention

> *« Les IA sont interchangeables. Vos connaissances ne devraient pas en dépendre. »*

- **Portabilité (motif d’adoption)** : douleur immédiate et compréhensible (changer de fournisseur IA sans perdre des mois de contexte, indépendance vis-à-vis des politiques ou tarifs d’un éditeur). Porte d’entrée 100 % conforme : **import des exports officiels** (ChatGPT, Claude, Gemini, sessions Claude Code/Codex).
- **Souveraineté (garantie)** : architecture *local-first*, formats ouverts et exploitables hors ligne, indépendance vis-à-vis des modèles.
- **Capitalisation (motif de rétention)** : exporter 2 000 conversations brutes ne produit pas 2 000 connaissances exploitables ; la valeur durable vient de l’élagage, de l’arbitrage humain et de la réutilisation ciblée.

### Rôle de l’IA : rendre maintenable ce qui serait trop coûteux à la main

La thèse technologique de Brinfolio est que l’IA générative absorbe la complexité **opérationnelle** (extraction, rapprochement, déduplication) et **structurelle** (suggestions de relations, mise en contexte), tandis que l’humain conserve la maîtrise **épistémique** (sélection, arbitrage, validation).

> *Automatiser le traitement de l’information sans déléguer le jugement intellectuel.*

---

## 2. Le pipeline `IN → (Brin · Fil · Folio) → OUT` : base personnelle et d’équipe pour l’ère des agents

À l’ère des agents IA, les particuliers comme les équipes font face à deux frictions qui se renforcent :
- **Dispersion des entrées (`IN`)** : les décisions et connaissances utiles naissent dans des outils éclatés (conversations IA, Claude Code/Codex, dossiers Markdown/Git, Slack/Teams, tickets Jira/Linear, PR GitHub, réunions, PDF, Notion/Confluence).
- **Effet *« garbage in, garbage out »* en sortie (`OUT`)** : brancher un agent IA sur un RAG brut (messages Slack non triés, wiki partiellement périmé) produit des réponses fragiles et réapplique d’anciennes règles.

Brinfolio se positionne comme **la couche de raffinage et d’arbitrage** entre ces sources et ces sorties — d’abord pour un individu (*bottom-up*, local-first ou auto-hébergé), puis naturellement comme **base de connaissances vérifiée d’équipe** :

> **IN** *(conversations IA, agents, Markdown/Git, outils pro)* → **Brinfolio** *(Brins sourcés · Fils arbitrés · Folios ciblés)* → **OUT** *(agents IA via MCP, documentation vivante, collègues, projets)*.

### Pourquoi les sessions d’agents de code sont un levier majeur (plus solide que le relais web)

Connecter les agents de code locaux (Claude Code, Codex CLI, puis Gemini CLI, OpenCode, Cursor…) constitue l’un des angles les plus forts et les plus immédiats pour Brinfolio :

- **100 % local, 100 % conforme, zéro fragilité DOM** : les agents écrivent leurs sessions directement sur le disque (`~/.claude/projects/*.jsonl`, `~/.codex/sessions/.../rollout-*.jsonl`). Aucune dépendance aux interfaces web, aucun risque contractuel, aucun contournement anti-bot.
- **Git garde le *quoi*, Brinfolio capture le *pourquoi*** : le code final est committé, mais les contraintes découvertes, les pistes écartées et les compromis d’architecture restent enfouis dans les fichiers de session. Brinfolio les transforme en décisions traçables et réutilisables.
- **Boucle fermée `Agent → Brinfolio → Agent`** :
  - *IN* : lecture automatique des sessions d’agents locales, avec pré-filtrage du bruit mécanique (sorties d’outils) avant la distillation et rattachement automatique au bon projet via `cwd` et `gitBranch` (croisé avec la documentation Markdown du même dépôt) ;
  - *Transformation* : extraction assistée des décisions, contraintes et pièges découverts → arbitrage humain en **Fils** ;
  - *OUT* : restitution ciblée par projet via le serveur **MCP** à tous les agents suivants (Claude Code, Codex, Cursor…) ou vers la documentation (`CLAUDE.md`, `AGENTS.md`, wiki). En équipe, ce qu’un développeur découvre avec son agent profite immédiatement aux agents de ses collègues.
- **Posture produit claire** : Brinfolio ne cherche pas à remplacer le terminal ni l’IDE pour piloter l’agent, mais à fournir **la mémoire projet souveraine, vérifiée et multi-agents** qui relie toutes les sessions.

### Le signal terrain le plus révélateur : le flux « conversations brutes → agent de code → doc »

L’usage réel de l’auteur lui-même met en évidence le véritable **concurrent n°1** de Brinfolio au quotidien : plutôt que de surligner des brins et rédiger des fils à la main, le réflexe naturel à T0 consiste à exporter un dossier au **Format IA** et à le donner en brut à un agent de code pour générer de la documentation Markdown dans Git.

- **Pourquoi ce flux gagne à T0** : friction quasi nulle, très bonne synthèse sur 3 à 5 conversations, livrable directement versionné dans Git.
- **Où il finit par craquer à T+3 mois (30+ conversations et sessions)** :
  1. *Contradictions silencieuses entre documents* : sans suivi de remplacement, deux documents du même dépôt peuvent porter des décisions incompatibles sans qu’un nouvel agent sache laquelle fait encore foi (ex. ancien tarif/positionnement vs nouvelle stratégie).
  2. *Perte des pistes écartées et de leurs sources* : un texte plat perd le lien aux passages d’origine et expose à voir un futur agent reproposer une idée déjà rejetée.
  3. *Effet « lissage » par l’agent* : l’agent reformule tout en un bloc ; une simple hypothèse non validée peut s’infiltrer comme décision établie sans arbitrage explicite.
  4. *Mur de volume* : au-delà de quelques conversations, tout coller en brut ne tient plus dans le contexte et impose une couche déjà distillée.

**Conséquence directe pour le design produit (règle d’ergonomie critique) :**
Ne jamais lutter contre ce comportement naturel ni faire de `Brin · Fil · Folio` une corvée manuelle préalable *avant* de parler à l’agent. Le modèle doit s’inscrire **dans** ce flux via **MCP** :
1. l’utilisateur rassemble ses nouvelles sources (zéro tri manuel) ;
2. l’agent (connecté à Brinfolio en MCP) confronte ces sources aux **Fils déjà validés**, signale les contradictions ou remplacements et propose les **5 décisions clés** à arbitrer ;
3. la personne valide ou corrige ces décisions en quelques secondes (plutôt que de relire des pages de prose) ;
4. l’agent met à jour la documentation **et** Brinfolio enregistre les Fils arbitrés (avec leurs sources exactes et le statut `Remplacé` sur les anciens), qui nourriront tous les agents suivants.

### Stratégie connecteurs pro (éviter le piège du middleware infini)

Maintenir d’emblée 15 connecteurs propriétaires (OAuth, webhooks, permissions, quotas) absorberait toute la capacité d’un créateur indépendant. L’approche retenue est progressive :

1. **Socle 80/20 des équipes techniques** :
   - *Entrées (`IN`)* : imports officiels IA (ChatGPT, Claude, Gemini), sessions d’agents (Claude Code, Codex) et **dossiers Markdown / dépôts Git**.
   - *Sorties (`OUT`)* : **serveur MCP** (un seul protocole qui alimente Claude Code, Codex, Cursor, Claude, ChatGPT…) et **Markdown / Git** (documentation versionnée, compatibilité Obsidian).
2. **Porte d’ingestion universelle** : exposer une petite **API d’ingestion / CLI / outil MCP en écriture** permettant aux équipes (ou via n8n, Make, GitHub Actions, un agent) de pousser des tickets, comptes-rendus ou PR dans Brinfolio sans attendre un connecteur dédié.
3. **Connecteurs natifs pro en palier Équipe** : développer un par un les connecteurs natifs (Linear/Jira, Notion/Confluence, Slack/Teams) uniquement lorsqu’ils sont tirés par des équipes clientes.

---

## 3. Veille concurrentielle élargie (constat et zone de différenciation)

Au-delà des extensions d’archivage (Vulto, Cubby, AI Exporter), la convergence entre PKM, multi-LLM, recherche d’entreprise et mémoire IA est déjà avancée.

| Concurrent | Centre de gravité | Points de recouvrement et écart avec Brinfolio |
|---|---|---|
| **Msty Studio** | Orchestration IA locale / BYOK | *Split Chats* (parallélisation), *Shadow Personas* (assistant observateur proche de l’Analyste), *Knowledge Stacks* (bases multisources), *Turnstiles* (pipelines LLM), modèles locaux et BYOK. |
| **Guru** | Connaissance vérifiée B2B | Collecte multisource, citations précises, validation humaine, détection de contradictions et d’obsolescence, journal d’audit, **MCP** (2 000+ organisations). Approche *top-down* grands comptes, Cloud propriétaire. |
| **Glean / Notion AI** | Recherche & RAG d’entreprise | Indexation large d’outils pro, mais recherche sur du brut avec peu d’arbitrage explicite entre hypothèses anciennes et décisions qui font foi. |
| **Obsidian** *(+ plugins)* | PKM local-first en Markdown | Fichiers locaux, graphes, Canvas, Bases, extensions proches (*Discourse Graph*, *Research Source Review*, *Research Hub*) et connecteurs MCP. |
| **SiYuan / Logseq** | PKM local-first granulaire | Open source, références de blocs, API locale / MCP, annotations. |
| **Tana / Capacities** | Structuration d’objets typés | Graphe sémantique, Supertags, extraction IA soumise à validation, MCP (orientés Cloud). |
| **AnythingLLM / Dify / TypingMind** | Workflows IA et RAG | Pipelines agentiques, RAG, multi-modèles, MCP. |

### Enseignements majeurs

1. **Le trio « local-first + multi-LLM + Analyste/workflows » ne suffit plus à différencier Brinfolio.** Se lancer dans une course aux fonctionnalités d’orchestration (éditeur visuel de workflows à la n8n, débat multi-agents, GraphRAG, RAPTOR…) face à Msty Studio ou Dify serait un gouffre sans avantage défendable.
2. **Ne pas attaquer Guru frontalement** sur les grandes organisations, ni **tenter de cloner Obsidian** sur la prise de notes libre.
3. **La question différenciante à trancher par des essais pratiques** (après test direct de Msty Studio, Guru et Obsidian + MCP) :
   > *« Pourquoi un ingénieur ou un développeur préférerait-il capitaliser et maintenir ses décisions dans Brinfolio plutôt que d’utiliser Msty Studio ou un coffre Obsidian branché en MCP ? »*

### Les 5 différenciateurs et points forts face au marché

1. **Connaissance arbitrée vs information brute** *(face à Glean, Notion AI et aux RAG classiques)* : séparation explicite entre l’information qui passe (Couche 1) et les décisions qui font foi (Couche 2), avec conditions d’application, contradictions et historique.
2. **IA assistée, humain souverain** *(face aux mémoires boîtes noires comme ChatGPT/Claude Memory ou Supermemory)* : l’IA extrait, rapproche et signale les tensions, mais l’humain arbitre et tout reste ancré à sa source exacte.
3. **Double couche native sans friction** *(face à Obsidian et Tana)* : mécanique *Brin → Fil → Folio* prête à l’emploi sans imposer de taxonomie ni de schéma manuel au démarrage.
4. **Continuité des décisions plutôt qu’empilement de workflows** *(face à Msty Studio et Dify)* : optimisation de la durée de vie d’une connaissance (pourquoi une décision a été prise, quoi réviser quand une source évolue, comment la réinjecter) plutôt que de la seule génération de réponses.
5. **Bottom-up, local-first et prêt pour l’équipe** *(face à Guru)* : adoption individuelle souveraine (BYOK, Ollama, MCP, formats ouverts), extensible en base de connaissances vérifiée d’équipe branchée aux outils pro et aux agents.

**Atouts concrets déjà acquis** : un modèle mental court et non-rigide (*Brin · Fil · Folio*), un timing fort avec l’essor des agents de code via **MCP**, un ADN anti-lock-in crédible (formats ouverts, auto-hébergement gratuit), et une base technique déjà largement fonctionnelle au quotidien (brins ancrés, fils + relations + « À revoir », folios dynamiques, mémoire explicite, Analyste, MCP, Claude Code, BYOK/Ollama).

---

## 4. Enseignements des sciences cognitives et du terrain (traduction UX)

Plusieurs résultats issus de la recherche HCI/PIM et de pratiques industrielles éclairent directement la conception de Brinfolio :

| Référence | Enseignement clé | Implication directe pour Brinfolio |
|---|---|---|
| **Formalisation progressive** *(Shipman & Marshall, 1999)* | Imposer trop tôt une structure formelle provoque l’abandon. | Le niveau L0 (archive brute + recherche) doit être utile seul ; aucune structuration n’est imposée à la capture. |
| **Sensemaking** *(Pirolli & Card, 2005)* | La compréhension procède par boucles d’exploration, d’extraction et de reformulation. | Autoriser les allers-retours fluides entre espace de travail (brut) et espace de connaissances (arbitré). |
| **Unakite** *(UIST 2019)* & **Strata** *(CSCW 2021)* | Structurer une décision autour des options, critères, preuves, contexte et fiabilité réduit nettement le coût de reprise par soi-même ou un pair. | Faire du **Fil** une fiche de décision/investigation légère (question, conclusion actuelle, pour/limites, conditions d’application, questions ouvertes). |
| **Confiance calibrée** *(Kim et al., CHI 2025)* | Les explications générées par un LLM renforcent la sur-confiance dans des réponses fausses ; la présence de sources réduit cet effet. | Toujours ancrer les propositions dans les passages sources (brins) et séparer **statut de validation humaine** et **niveau de preuve** (une réponse IA est une origine, pas une preuve primaire). |
| **Coût de vérification** *(Buçinca et al., 2021)* | L’automatisation peut déplacer la charge cognitive vers la validation humaine. | Éviter de multiplier les micro-validations ; concentrer l’arbitrage humain sur les décisions importantes (les Fils). |
| **KCS** *(Knowledge-Centered Service)* | Maintenir une base « par principe » échoue ; la révision fonctionne quand elle a lieu au moment de la réutilisation. | Déclencher les propositions de révision lorsqu’un fil ou un folio est mobilisé (ex. mise à jour d’une doc ou nouveau projet). |

---

## 5. Architecture en double couche et optimisation du modèle

### La double couche : Information / Documentaire ↔ Connaissance

Plutôt que d’imposer d’emblée un modèle formel, Brinfolio articule **deux couches complémentaires d’un même patrimoine**, sans cloisonnement ni duplication :

| Dimension | Couche 1 — Information / Documentaire | Couche 2 — Connaissance |
|---|---|---|
| **Finalité** | Collecter, explorer, rédiger et produire librement | Distiller, arbitrer, relier et capitaliser |
| **Contenus** | Conversations IA, sessions d’agents, notes libres, documents Markdown, sources externes | Brins, Fils, Folios, provenance et relations |
| **Organisation** | Libre (dossiers, tags, recherche) | Sémantique et argumentative |
| **Unité** | Document ou conversation | Connaissance traçable et révisable |
| **Structuration** | Facultative (utilisable seule dès le premier jour) | Progressive et assistée par l’IA sous arbitrage humain |
| **Temporalité** | Immédiate | Cumulative et évolutive |

**Une boucle bidirectionnelle :**
- **Couche 1 → Couche 2 (capitalisation)** : l’utilisateur travaille librement dans l’espace documentaire. Quand une information mérite de durer, il la retient (ou l’IA la propose) pour l’intégrer en brin, fil ou folio après arbitrage humain.
- **Couche 2 → Couche 1 (mobilisation)** : les connaissances validées réinjectent du contexte fiable dans les nouvelles conversations IA, recherches, rédactions, documentations et agents de la Couche 1.

**Principes directeurs :**
- *La complexité du modèle doit être accessible, mais jamais imposée* : une information de faible valeur peut rester indéfiniment en Couche 1 (L0 Archive), tandis qu’une décision stratégique traverse les niveaux progressifs (L1 Capture → L2 Suggestions → L3 Arbitrage → L4 Mobilisation → L5 Révision à l’usage).
- *Pas de silos ni de duplication* : les brins restent ancrés dans leurs documents et conversations d’origine, et toute connaissance peut être manipulée comme un contenu ordinaire ou exportée en Markdown.

### Le modèle Brin – Fil – Folio retenu

1. **Brin (unité de capture)** : rapide à créer, sans imposer d’atomicité rigide (garder assez de contexte pour rester intelligible). Enrichir la provenance avec la **question d’origine** qui a suscité la réponse et distinguer source IA vs source primaire.
2. **Fil (unité de compréhension et d’arbitrage — cœur de la R&D)** :
   - Peut exister dès le stade de **question / investigation** avant toute conclusion arrêtée.
   - Structure légère inspirée d’*Unakite* : conclusion actuelle, arguments/brins à l’appui, limites et conditions d’application, questions ouvertes.
   - Relations limitées à cinq types lisibles : `soutient`, `contredit`, `nuance`, `dépend de`, `remplace`.
   - Distinction explicite entre **validation humaine** (validé, à vérifier, proposé, remplacé, abandonné) et **niveau de preuve**.
3. **Folio (unité de mobilisation)** :
   - Peut mobiliser directement des brins ou des fils (pas de séquence obligatoire Brin → Fil → Folio).
   - Deux modes complémentaires : **Dynamique** (suit les évolutions des connaissances référencées) et **Figé** (photographie reproductible d’un livrable passé).

### État actuel du modèle dans le code et 4 évolutions ciblées

Un audit du code actuel montre que **75 à 80 % de l’effort d’ingénierie** s’est concentré sur la Couche 1 et la plomberie (capture, relais, synchronisation, moteurs), tandis que la Couche 2 (`src/data/brins.ts`, `src/data/fils.ts`, `src/data/folios.ts`) reste une **v1 minimale** — ce qui est aussi une chance car le socle est propre et sans dette lourde :

- **`Brin` actuel** : couplé exclusivement à un `messageId` de conversation (impossible de créer un brin libre ou issu d’un fichier Markdown / document externe), sans question d’origine ni distinction origine IA vs source primaire.
- **`Fil` actuel** : énoncé plat avec une liste `sources[]` non qualifiée (sans distinguer *soutient*, *contredit*, *nuance*), sans conditions d’application/limites ni fil d’investigation préalable.
- **`Folio` actuel** : ne contient que des `brin` et du `text` libre (`FolioItem` ne peut pas encore inclure de **fils**), sans mode figé/dynamique ni propagation d’alerte « À revoir » quand un fil référencé évolue.

**Les 4 chantiers ciblés pour faire passer le modèle au niveau supérieur (sans sur-ingénierie) :**
1. **Brin multisource (`SourceRef`)** : découpler le brin de `messageId` (conversation IA + question d’origine, section Markdown, note personnelle, lien/doc externe) et distinguer origine IA vs source primaire.
2. **Liens qualifiés `Brin → Fil` + portée du Fil** : qualifier chaque source d’un fil (`soutient`, `contredit`, `nuance`) et ajouter un champ léger et facultatif *conditions d’application / limites*.
3. **Folio de 1re classe (Brins + Fils + Figé/Dynamique + propagation)** : permettre d’inclure des fils dans un folio, figer une version publiée, et signaler automatiquement « À revoir » les folios impactés quand un fil change ou est contredit.
4. **Activation par l’usage (boucle KCS)** : faire remonter les fils pertinents au moment d’ouvrir une conversation, d’interroger le serveur MCP ou de réviser une page Markdown.

### Articulation avec la mémoire par conversation et réutilisation de sa R&D

La mémoire par conversation (`src/data/memory.ts`, `docs/memoire.md`, `bench/memoire/`) est aujourd’hui le sous-système le plus abouti du dépôt : construction par deltas, repères `[message.paragraphe]` résolus par le code, vérification mot pour mot puis vérification de sens (*fidèle / déformé / non soutenu*), distinction « Porté par » (`person` / `ai` / `decided`), protection des éléments épinglés et banc d’essai quantitatif.

**Points de vigilance produit :**
- **Éviter la confusion mentale avec les Fils** : pour un utilisateur, les éléments de mémoire (*Décision, Contrainte, Fait établi, Question ouverte, Piste écartée* + file « À examiner ») peuvent ressembler à des mini-Fils locaux. La mémoire doit donc rester **en coulisse par défaut** (mécanisme automatique de reprise de contexte, de changement de modèle, de « Où on en est » et de « Séparer »), et non un 4e objet de connaissance à entretenir manuellement.
- **Passerelle fluide `Mémoire → Fil`** : rendre immédiate la promotion d’un élément de mémoire (déjà sourcé et vérifié mot pour mot) en Fil du dossier, sans double saisie.
- **Rééquilibrer l’effort d’ingénierie** : la mémoire étant déjà très mûre, ne plus y consacrer de lourds cycles pour le moment et reporter cette rigueur sur la Couche 2 (`Brin · Fil · Folio`).

**Réutilisation directe de la R&D mémoire pour la semi-automatisation de la connaissance :**
La quasi-totalité de l’architecture R&D de `memory.ts` et `bench/memoire/` (le principe *« le modèle comprend, le code fait le reste »*) est directement transposable à la capitalisation semi-automatisée (`Brins`, `Fils`, `Folios`), avec **une seule différence en bout de chaîne** : la mémoire applique seule ce qui passe la vérification ; la connaissance soumet ces opérations déjà filtrées à l’**arbitrage humain** (`Proposé` / `À revoir`). Le plan technique détaillé d’extraction et de réutilisation est documenté dans [docs/capitalisation-assistee.md](../capitalisation-assistee.md).

| Brique R&D mémoire déjà acquise | Réutilisation directe sur `Brin · Fil · Folio` |
|---|---|
| Repères `[id.paragraphe]` + résolution/rattrapage par le code | Extraction fiable de **brins** (conversations, puis Markdown/docs) sans citations inventées. |
| Opérations par **deltas** (`ajouter`, `préciser`, `réviser`, `invalider`) | Mise à jour incrémentale des **Fils** existants (nouveau fil proposé, nuance/condition ajoutée, contradiction ou remplacement signalé dans « À revoir », question close) sans jamais réécrire la base. |
| Passe de vérification (*fidèle / déformé / non soutenu*) | Réduit fortement le **coût de vérification humain** (*Buçinca et al.*) en éliminant silencieusement les propositions mal soutenues avant de les montrer à l’utilisateur. |
| Distinction **« Porté par »** (`person` / `ai` / `decided`) | Empêche qu’une simple suggestion d’IA soit confondue avec une décision validée ou une preuve primaire (*Kim et al., CHI 2025*). |
| Tranches bornées + réglage petits modèles locaux (`think` / `thinkVerify`) | Permet de faire tourner l’extraction et la revue de fils en **local-first** (ex. Qwen 9B / Ollama) sans dépendre d’une grosse API. |
| Méthodologie du banc d’essai (`bench/memoire/`) | Transposable en banc `bench/connaissance/` (taux de citations exactes, rappel des contradictions, bruit des propositions). |

### Garde-fous contre la sur-ingénierie (ce qu’on choisit de NE PAS faire)

- **Ne pas cloner Obsidian** : ne pas reconstruire un éditeur complet (Canvas, bases de données, écosystème de plugins) en Couche 1. Privilégier une prise de notes simple et une **interopérabilité native avec un dossier Markdown / coffre Obsidian** (fichiers locaux, liens `[[…]]`).
- **Ne pas introduire de « brins récursifs / sous-brins »** : cela brouille la frontière entre un « brin composite » et un « fil » pour la majorité des utilisateurs. Les relations existantes entre fils (`nuance`, `dépend de`, `remplace`) suffisent pour structurer la profondeur.
- **Ne pas disperser le développement dans un catalogue de pipelines LLM** : rester focalisé sur les quelques opérations à plus fort rendement pour la boucle de capitalisation (extraction ancrée aux sources, rapprochement/contradictions, composition de contexte).
- **Ne pas vendre le jargon conceptuel** : « paradigme épistémique » ou « Personal Knowledge Engineering (PKE) » sont des outils d’analyse interne, pas des messages commerciaux.

---

## 6. Feuille de route prioritaire et protocole de validation

### Cible prioritaire

**Ingénieurs, développeurs et profils techniques** travaillant sur des projets de longue durée avec des IA et des agents de code (Claude Code, Codex) et maintenant une documentation ou des décisions d’architecture. Ce segment correspond directement à l’expérience terrain de l’auteur (R&D, support technique, IIoT) et présente les cinq conditions où le modèle crée le plus de valeur : sources multiples, besoin d’interprétation, conclusions contestables, évolution dans le temps et forte probabilité de réutilisation.

### Les 5 actions à plus forte valeur immédiate (ordre conseillé)

1. **Benchmark pratique + 5 à 10 entretiens utilisateurs *(0 code, ROI maximal)*** :
   - tester directement **Msty Studio** et **Obsidian + MCP** (et examiner **Guru**) pendant une demi-journée pour formuler concrètement l’écart de valeur de Brinfolio ;
   - échanger avec 5 à 10 profils cibles (ingénieurs/devs utilisant Claude Code ou Codex, et profils exprimant un besoin de souveraineté/portabilité lors des changements d’IA) pour identifier ce qui déclenche réellement l’adoption et le paiement (portabilité, contexte MCP, ou maintenance documentaire).
2. **Import des exports officiels ChatGPT et Claude *(levier acquisition n°1, 100 % conforme)*** :
   - ajouter des parseurs purs (avec tests unitaires) pour les exports officiels OpenAI (`conversations.json` / ZIP) et Anthropic ;
   - débloque immédiatement la promesse *« souveraineté cognitive / portabilité »* sans dépendance au DOM ni risque contractuel, et comble l’écart face à Vulto.
3. **Découpler `library` de `chrome.*` → première version locale autonome *(lève le frein n°1 aux tests)*** :
   - isoler les appels `chrome.*` de `src/views/library/` derrière une couche `src/platform/` (`PlatformBridge`) ;
   - faire servir l’interface `library` par un serveur local Node (évolution de `host/archivist-host.mjs`) connecté au disque, au serveur MCP (`host/brinfolio-mcp.mjs`) et aux appels API/Ollama sans CORS ;
   - permet à un testeur (Windows, macOS, Linux) de lancer Brinfolio sans mode développeur Chrome ni script d’extension, tout en gardant le relais web en usage privé, et pose le socle commun du futur Self-Hosted et du futur Cloud.
4. **Ajouter un dossier Markdown / dépôt Git comme entrée `IN` *(premier pas multisource + pont Obsidian)*** :
   - lire un dossier de documentation ou un coffre Obsidian à côté des conversations IA, y retenir des brins et servir les fils/folios en **MCP** à Claude Code ou Codex ;
   - démontre la boucle complète `IN → (Brin · Fil · Folio) → OUT` sur un cas professionnel concret et rend Brinfolio complémentaire à Obsidian.
5. **Soigner la première ouverture (Couche 1 simple) et mener le test comparatif A / B / C** :
   - vérifier qu’un nouvel utilisateur qui importe ses archives arrive dans une Couche 1 épurée sans surcharge cognitive ;
   - comparer sur deux itérations réelles d’un projet ou d’une documentation (4 à 6 semaines) :
     - *A* : notes libres + recherche + assistant IA ;
     - *B* : Brins + Folios (sans Fils structurés) ;
     - *C* : Brins + Fils + Folios + Analyste semi-automatisé.
   - *Indicateur décisif* : la quantité de travail intellectuel qu’on n’a plus besoin de refaire à la reprise, à qualité de décision égale ou supérieure (si B égale C avec moins d’effort, alléger le Fil).

### Seuils de validation avant passage à l’échelle (horizon 8 semaines)

- **10 utilisateurs actifs** sur des projets réels ;
- **5 utilisateurs qui reviennent spontanément après 4 semaines** ;
- **3 premiers clients payants** (licence Pro ou pilote équipe) avant d’investir dans une infrastructure Full Cloud complète.

### Ce qu’il faut volontairement mettre en pause pour l’instant

- **L’infrastructure Full Cloud / SaaS** (comptes multi-utilisateurs, facturation tokens/crédits, RGPD hébergé) : à déclencher après validation de la rétention en local/self-hosted.
- **Le relais web et de nouveaux adaptateurs DOM** : ne plus y investir de temps produit public (le relais reste un outil personnel).
- **Les connecteurs pro propriétaires** (Slack, Jira, Confluence, Notion), **un éditeur Markdown complet façon Obsidian** et **les pipelines LLM avancés** (éditeur visuel de workflows, GraphRAG, sous-brins récursifs) : à n’envisager qu’une fois tirés par des utilisateurs actifs.
