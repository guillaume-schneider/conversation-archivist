# Évolution de l’architecture : socle découplé, système de plugins et extraction du relais web

Ce document décrit comment faire évoluer l’architecture actuelle ([docs/architecture.md](architecture.md)) d’une extension Chromium monolithique vers un **cœur autonome extensible par plugins**, permettant notamment d’extraire le **relais web** dans un plugin strictement privé hors du produit public.

Il s’inscrit dans la trajectoire définie dans [Plateformes, déploiement et modèle économique](produit/plateformes-et-modele.md) et [Stratégie produit](produit/synthese-strategique.md).

---

## 1. Constat sur l’architecture actuelle

Aujourd’hui, le cœur métier (`src/data/`, `src/render/`, `src/engines/`, `src/views/library/`) cohabite dans le même bundle que :
- la capture DOM des sites IA (`src/capture/`);
- le relais d’envoi et les fenêtres d’arrière-plan (`src/capture/relay.ts`, `src/capture/web-relay-controls.ts`, `src/background/service-worker.ts`);
- les API spécifiques à Chromium (`chrome.storage`, `chrome.tabs`, `chrome.runtime`, `chrome.identity`, IndexedDB d’extension).

Conséquences :
- le cœur de Brinfolio ne peut pas tourner hors de Chrome/Chromium ;
- le produit public porte directement la dette de maintenance DOM et le risque contractuel liés au relais web ;
- l’ajout de nouvelles sources (`IN`) ou destinations (`OUT`) impose de modifier le cœur de l’application.

---

## 2. Architecture cible en quatre couches

```text
 ┌──────────────────────────────────────────────────────────────────────┐
 │  VUES UNIQUES (src/views/library/, src/views/export/)                │
 │  Aucune dépendance directe à chrome.* ni aux adaptateurs DOM         │
 └───────────────────────────────┬──────────────────────────────────────┘
                                 │ PlatformBridge (src/platform/)
 ┌───────────────────────────────▼──────────────────────────────────────┐
 │  CŒUR BRINFOLIO (autonome, 100 % conforme)                           │
 │  • Données : sources, brins, fils, folios, mémoire, recherche        │
 │  • Rendu : traducteurs purs bf-*, dérivés, exports                   │
 │  • Distillation : primitives partagées (passages, deltas, vérif.)    │
 │  • Moteurs natifs : API officielles (BYOK / Cloud), Ollama / local   │
 │  • Entrées/Sorties natives : imports officiels, Markdown/Git, MCP    │
 └───────────────┬───────────────────────────────┬──────────────────────┘
                 │                               │
    API locale / Bus d’extensions           Serveur MCP
   (127.0.0.1 + jeton par instance)        (stdio / HTTP)
                 │                               │
 ┌───────────────▼───────────────────────────────▼──────────────────────┐
 │  EXTENSIONS / PLUGINS (hors du cœur, isolés par protocole)           │
 │  • IN  (SourcePlugin)  : Readwise, Zotero, Jira, Linear, etc.        │
 │  • OUT (OutputPlugin)  : Notion, Confluence, Git PR, Anki, etc.      │
 │  • Moteur (EnginePlugin) : moteurs externes                          │
 │  • Packs déclaratifs   : profils d’Analyste, modèles de folios       │
 │  • Interface (UIPlugin) : thèmes CSS, actions déclarées, vues iframe │
 │  • [Privé / non distribué] Plugin compagnon relais web               │
 └──────────────────────────────────────────────────────────────────────┘
```

### Principe clé : isolation par protocole et bac à sable, pas par injection libre dans le DOM

Contrairement à une architecture où des plugins tiers injectent librement du JavaScript dans le processus de l’interface (modèle Obsidian, qui expose tout le coffre et les clés API), les plugins communiquent avec Brinfolio via des **frontières isolées** :
- **HTTP local + WebSocket / SSE** (authentifié par un jeton généré par instance) ;
- **MCP / stdio** pour les connecteurs locaux et agents ;
- **fichiers déclaratifs JSON/Markdown/CSS** pour les packs et thèmes sans code ;
- **`<iframe>` sandboxée + `postMessage` borné** (modèle VS Code Webview / Figma) pour les vues d’interface riches.

Les clés API et le stockage complet restent **exclusivement dans le cœur** : un plugin ne reçoit jamais que les données nécessaires à son contrat.

---

## 3. Les cinq contrats d’extension (alignés sur `IN → Brin · Fil · Folio → OUT`)

### 1. `SourcePlugin` (Entrée `IN`)
Transforme une source externe en contenu normalisé ancrable, sans accès en lecture au reste de la base.
- **Sortie attendue** : une archive de conversation normalisée **ou** un document structuré (identifiant stable, métadonnées de provenance incluant `cwd`/`gitBranch` pour les agents de code afin d’associer automatiquement le bon projet, passages/sections ancrables, ressources éventuelles).
- **Point d’entrée cœur** : `POST /api/ingest` (HTTP local), CLI (`brinfolio ingest`), ou outil MCP en écriture.
- **Natif dans le cœur** : imports officiels ChatGPT/Claude, sessions d’agents locaux (Claude Code, puis Codex CLI), dossiers Markdown/Git.
- **Exemples de plugins** : autres agents de code locaux (Gemini CLI, OpenCode, Cursor…), Readwise, Zotero, Linear/Jira, PDF/YouTube, transcriptions de réunions.

### 2. `EnginePlugin` (Fournisseur de moteur)
Expose un ou plusieurs modèles capables de répondre à une question ou d’exécuter une passe (Analyste, distillation).
- **Contrat minimal** :
  - `listModels()` → identifiants, noms, capacités (contexte, réflexion, streaming) ;
  - `send(messages, options)` → flux de réponse (SSE / WebSocket) + métadonnées ;
  - `health()` → disponibilité / état de connexion.
- **Natif dans le cœur** : APIs officielles (Anthropic, OpenAI, Gemini, Mistral, OpenRouter…) et serveurs locaux compatibles OpenAI (Ollama, LM Studio, llama.cpp).
- **Exemples de plugins** : adaptateurs d’entreprise internes, passerelles personnalisées — et, en usage privé uniquement, le **relais web**.

### 3. `OutputPlugin` (Sortie `OUT`)
Reçoit uniquement la sélection choisie par la personne (un `Folio` ou un jeu de `Fils`) pour la publier ou la formater vers un outil cible.
- **Contrat minimal** :
  - `publish(folio, targetOptions)` → retourne un identifiant de cible externe + date/version (permettant la détection ultérieure de mise à jour).
- **Natif dans le cœur** : serveur **MCP** en lecture, exports Markdown / HTML / ZIP / Format IA, écriture dans un dossier Markdown/Git.
- **Exemples de plugins** : publication Notion, Confluence, création de ticket Linear/Jira, cartes Anki.

### 4. `Pack` déclaratif (zéro code exécutable)
Fournit des réglages et méthodes partageables sans risque de sécurité :
- grilles d’analyse pour l’Analyste ;
- consignes spécialisées pour « Tirer les fils » (ex. revue d’architecture, recherche utilisateur, veille scientifique) ;
- modèles de folios par métier.

### 5. `UIPlugin` (Extensions d’interface — thèmes, actions et vues isolées)
Permet à la communauté d’enrichir et de personnaliser l’interface sur deux niveaux sûrs (sans injection JS libre dans le DOM principal) :
- **Niveau 1 — Thèmes CSS & contributions déclaratives (zéro JS tiers)** :
  - *Thèmes* : surcharge des variables CSS (couleurs, typographie, densités, mode lecture) ;
  - *Contributions déclaratives* : un plugin déclare dans son manifeste un bouton dans la barre d’un folio (ex. « Publier vers Notion »), une commande, une pastille ou un formulaire de réglages typé (JSON) — le cœur Brinfolio se charge du rendu pour garantir cohérence UX et sécurité.
- **Niveau 2 — Panneaux et vues riches en `<iframe>` sandboxée (modèle VS Code Webview / Figma)** :
  - Permet à un plugin d’afficher sa propre interface (Kanban de fils, frise chronologique, autre carte/graphe, lecteur PDF annotable, éditeur de cartes Anki) dans un onglet ou un panneau latéral isolé (`sandbox="allow-scripts"`, sans accès au DOM parent ni au stockage local).
  - La communication passe exclusivement par un canal **`postMessage` borné** (lecture des seules données autorisées, déclenchement d’actions encadrées) : un plantage du plugin n’affecte jamais Brinfolio.

---

## 3 bis. Le kit d’outils appelables (*agent-native* : MCP + API locale)

Au-delà de la lecture simple (`host/brinfolio-mcp.mjs`), le cœur Brinfolio expose un **kit unifié d’outils métier appelables** (10 à 12 fonctions typées) qui permet à un agent d’intervenir à la fois en **`IN`**, en **moteur interne (Analyste / capitalisation)** et en **`OUT`**.

Le même kit d’outils est consommable de deux façons :
- **de l’extérieur via MCP** par l’agent que la personne utilise déjà (Claude Code, Codex, Cursor, Claude Desktop…) ;
- **de l’intérieur via *tool calling*** par le moteur propre de Brinfolio (Ollama, BYOK ou Cloud) pour les utilisateurs sans agent CLI.

| Rôle | Outils appelables | Contrôles déterministes assurés par le cœur |
|---|---|---|
| **IN** *(collecte)* | `ingest_source`, `link_deliverable` | Normalise la source, numérote les passages `[id.k]`, rattache `cwd` / `gitBranch` et lie les livrables (doc, PR) aux fils/folios utilisés. |
| **Moteur / Analyste** *(propositions)* | `search_sources`, `read_passages`, `list_fils`, `propose_brin`, `propose_fil_delta` (`add` / `refine` / `contradict` / `replace` / `close`), `update_memory_delta` | Résout et vérifie **mot pour mot** chaque repère `[id.k]`, contrôle les `facts` (chiffres, dates, noms), refuse toute écriture directe sur un élément validé ou épinglé. |
| **OUT** *(mobilisation)* | `get_project_context`, `get_folio`, `list_review_items`, `export_folio` | Sert les Fils selon leur statut (`Validé` / `À vérifier`), avec leurs conditions d’application, limites et sources. |

### Trois garde-fous non négociables

1. **Jamais de validation autonome (`propose_*`, jamais `validate`)** : un agent externe ou interne crée uniquement des propositions vérifiées (`Proposé` / `À revoir`). L’humain conserve toujours l’arbitrage final (dans l’interface ou par confirmation explicite dans son agent).
2. **Séparation tâches de fond vs tâches profondes** : réserver les agents CLI externes (via MCP) aux tâches riches et ponctuelles initiées par l’utilisateur (Analyste, « Tirer les fils », confrontation code ↔ documentation, mise à jour d’un Folio) ; garder un petit modèle local (Ollama) ou une API légère pour la mémoire automatique de fond.
3. **Intégrité portée par le code, pas par le prompt** : même lorsqu’un agent externe conduit l’exploration, le cœur rejette toute citation introuvable et protège les décisions établies (*« le modèle comprend, le code fait le reste »*).

### Cinq compléments essentiels pour l’usage réel multi-agents

1. **MCP Prompts + `SKILL.md` Brinfolio** : exposer des workflows prêts à l’emploi en commandes MCP (`/revue-session`, `/tirer-les-fils`, `/preparer-doc`) et fournir un `SKILL.md` (pour Claude Code, Codex, Cursor…) qui indique automatiquement à l’agent quand consulter les Fils validés avant de coder et comment proposer un nouveau Fil dès qu’une décision est prise.
2. **Traçabilité bidirectionnelle Code / Doc ↔ Fils** : via `link_deliverable` (chemin de fichier + empreinte ou commit Git), propager les alertes dans les deux sens — *Fil modifié → documentation à revoir*, et *code/doc modifié dans Git → Fil potentiellement obsolète à vérifier*.
3. **Journal de passes par agent et annulation atomique** : regrouper les propositions émises pendant une session d’agent sous un identifiant de passe (agent, modèle, date, raison) afin de pouvoir **tout rejeter ou annuler en un clic** en cas de bruit excessif (même logique que les passes de mémoire).
4. **Point d’écriture unique (concurrence multi-agents)** : faire transiter toutes les écritures (interface, serveurs MCP de plusieurs agents simultanés, plugins `IN`) par le serveur local unique (ou SQLite en mode WAL avec exports JSON/Markdown propres) pour éviter toute corruption de fichiers concurrente.
5. **Cloisonnement par projet (`cwd`)** : un agent connecté en MCP depuis un dépôt donné ne voit par défaut que les sources et Fils du projet rattaché à ce `cwd` (évite tout mélange entre projet personnel et projet client), sauf élargissement explicite autorisé par la personne.

---

## 4. Cas concret : faire du relais web un plugin privé

### Répartition entre le cœur public et le plugin privé

| Composant actuel | Destination | Raison |
|---|---|---|
| `src/capture/<fournisseur>/`, `src/capture/relay.ts`, `src/capture/web-relay-controls.ts`, `src/capture/page-visible.ts`, `src/capture/diagnose.ts` | **Plugin privé (extension compagnon)** | Dépend du DOM des sites web et de l’automatisation d’onglets ; hors distribution publique. |
| Gestion des fenêtres d’arrière-plan dans `src/background/service-worker.ts` et permissions d’hôtes sites IA | **Plugin privé** | Supprime le risque Chrome Web Store et le risque contractuel du produit public. |
| `src/render/<fournisseur>/` (traducteurs purs vers `bf-*`) | **Reste dans le cœur** | Fonctions pures sans réseau ni DOM ; nécessaires pour relire les archives déjà capturées et les imports. |
| `src/engines/engine.ts`, registre de moteurs (`moteurs.json`), UI « Qui répond » | **Reste dans le cœur** | Consomme tout `EnginePlugin` enregistré de manière agnostique. |
| `src/data/`, `src/views/library/` (découplé via `PlatformBridge`) | **Reste dans le cœur** | Fonctionne de manière autonome sans connaître l’existence du relais web. |

### Fonctionnement à l’exécution

1. **Sans le plugin privé (cas de tous les utilisateurs publics)** :
   - le cœur démarre seul (local / self-hosted / Cloud) ;
   - les moteurs disponibles sont uniquement les APIs officielles (BYOK / crédits) et les modèles locaux (Ollama) ;
   - aucune option ni référence au relais web n’apparaît dans l’interface.
2. **Avec le plugin privé actif sur le poste de l’auteur** :
   - l’extension privée se connecte au serveur local Brinfolio (`127.0.0.1:<port>` avec jeton local ou Native Messaging) et s’enregistre comme fournisseur `EnginePlugin` + `SourcePlugin` ;
   - ses moteurs apparaissent automatiquement dans « Qui répond » et Paramètres → Moteurs ;
   - une capture ou une réponse envoie simplement les données brutes via le contrat standard `IN`, et le cœur se charge de la fusion, du rendu `bf-*`, des brins, des fils et du MCP.

### Règle de gouvernance et conformité

- Le dépôt public Brinfolio ne contient, ne distribue et ne promeut aucun code de relais web ou de contournement de conditions d’utilisation.
- Le plugin relais web reste **strictement privé** (usage personnel de l’auteur).
- Les contrats `SourcePlugin` / `EnginePlugin` / `OutputPlugin` sont neutres et génériques : si des développeurs tiers indépendants construisent ultérieurement leurs propres extensions autour de ces protocoles ouverts, ils en portent seuls l’hébergement et la responsabilité.

---

## 5. Trajectoire d’implémentation en trois temps

Pour éviter de sur-investir dans une plateforme de plugins avant d’avoir une communauté active :

### Temps 1 — Maintenant : découplage et standards ouverts
1. Introduire `src/platform/` (`PlatformBridge`) pour isoler `src/views/library/` de `chrome.*`.
2. Faire évoluer `host/archivist-host.mjs` en **serveur local Brinfolio** exposant :
   - le stockage unifié sur disque ;
   - le point d’ingestion `IN` (`POST /api/ingest`) ;
   - l’enregistrement local d’un `EnginePlugin` (qui permet de rebrancher immédiatement le relais web en plugin privé) ;
   - le serveur MCP (`host/brinfolio-mcp.mjs`).
3. Extraire le code du relais web hors du dépôt/build public vers un dépôt compagnon privé branché sur ce serveur local.

### Temps 2 — Communauté naissante (100 à 500 utilisateurs actifs) : packs, thèmes et adaptateurs externes
1. Formaliser le format des **Packs déclaratifs** et des **Thèmes CSS** (zéro code) partageables via un dépôt GitHub communautaire.
2. Documenter le protocole des **adaptateurs `IN` / `OUT` isolés** (HTTP local ou MCP) et des contributions UI déclaratives avec un ou deux exemples de référence open source (ex. import Readwise ou export Notion).

### Temps 3 — Traction confirmée : Marketplace intégrée et vues sandboxées
1. Registre vérifié et installation en un clic depuis l’interface.
2. Support des **vues riches en `<iframe>` sandboxée** pour les plugins nécessitant une interface personnalisée.
3. Manifeste de **permissions explicites** affiché à l’installation (dossiers autorisés, domaines réseau autorisés, accès lecture/écriture strictement borné, **jamais d’accès aux clés API**).
4. Connecteurs officiels maintenus et certifiés pour l’offre **Équipe**.

---

## 6. Garanties de sécurité et de confidentialité dès la conception

La plupart des agents de code (Claude Code, Codex, Cursor…) envoient ce qu’ils lisent vers des modèles hébergés dans le Cloud. Brinfolio doit donc protéger activement les données locales avant toute sortie hors de la machine :

- **Politique de confidentialité par dossier (et surcharge par source/fil)** :
  - *Local uniquement* : strictement bloqué pour tout agent Cloud et toute API distante ; exploitable uniquement par les modèles locaux (Ollama / llama.cpp sur la machine).
  - *Fils et Folios uniquement* : un agent Cloud ne peut lire que les connaissances déjà arbitrées et relues par la personne (Fils validés, Folios), **jamais** les conversations brutes ni les documents sources complets.
  - *Accès projet autorisé* : accès complet (cloisonné par défaut au dossier lié au `cwd`, avec option de restriction par fournisseur/compte, ex. compte entreprise ZDR).
- **Contrôle explicite et transparence des sorties** :
  - confirmation requise la première fois qu’un agent Cloud demande l’accès à un dossier ou sort du `cwd` ;
  - indicateur clair « hors de cette machine » (cohérent avec l’indicateur déjà présent sur les moteurs) et **journal local des sorties** (quel agent a lu quels fils ou passages, et quand).
- **Filtrage déterministe avant sortie (secrets & données sensibles)** :
  - détection et blocage/masquage automatique des motifs de secrets (clés API, jetons Bearer, clés privées, extraits `.env`) avant toute réponse MCP, rétention en brin ou export vers un modèle externe ;
  - règle optionnelle d’anonymisation par dossier (emails, identifiants ou noms de clients définis par l’utilisateur).
- **Clés API inaccessibles aux plugins** : les secrets ne quittent jamais le gestionnaire du cœur (`src/engines/keys.ts` ou coffre serveur).
- **Isolation d’interface** : aucun script tiers n’est exécuté dans le DOM principal ; les vues riches tournent en `<iframe>` sandboxée avec `postMessage` typé et CSP stricte.
- **Jeton d’instance local** : le bus local (`127.0.0.1`) refuse toute requête non authentifiée (protection contre les pages web malveillantes locales / CSRF).
- **Principe du moindre privilège** : un `SourcePlugin` ne peut que pousser de nouvelles sources (pas lire la base) ; un `OutputPlugin` ne reçoit que le folio explicitement validé par la personne ; un agent MCP est cloisonné par défaut au projet de son `cwd`.
