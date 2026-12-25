# Plateformes, déploiement et modèle économique

Ce document rassemble la réflexion menée autour de l’évolution de Brinfolio au-delà de l’extension de navigateur : architecture hybride, web, mobile, offre Cloud gérée, auto-hébergement gratuit et pistes de monétisation. Il prolonge [Positionnement, concurrence et monétisation](positionnement.md), [Priorités produit et pistes d’expansion](priorites.md) et [Stratégie produit, fondements du modèle et veille concurrentielle](synthese-strategique.md).

---

## 1. Sortir de l’extension pure : constat et arbitrages

Brinfolio a commencé comme une extension Chromium Manifest V3 de capture DOM, mais le produit a largement dépassé ce cadre pour devenir un **poste de travail de connaissance multi-IA** : bibliothèque, brins, fils, folios, carte de connaissances, mémoire, Analyste, moteurs locaux et API, import Claude Code et serveur MCP.

### Limites actuelles de Manifest V3

- Besoin d’un programme hôte natif (`host/`) pour partager la base entre navigateurs et exposer le serveur MCP.
- Complexité de synchronisation entre l’IndexedDB de chaque navigateur et les fichiers sur disque.
- Contournements CORS pour les modèles locaux (`OLLAMA_ORIGINS`) et certaines API.
- Contraintes du cycle de vie MV3 : service worker éphémère, document `offscreen`, fenêtre d’arrière-plan à laisser ouverte sans la réduire pour le relais.
- Dépendance aux revues du Chrome Web Store (permissions d’hôtes larges, `scripting`, `nativeMessaging`).

### Ce qu’apporte une application hors extension

- **Source de vérité unique sur disque** : fin de la double base IndexedDB + synchronisation fichiers, stockage unifié (fichiers et/ou SQLite) partagé directement avec le serveur MCP et les agents locaux.
- **Zéro friction avec le local et les API** : appels directs à Ollama, LM Studio et aux API sans CORS, lecture directe de `~/.claude/projects` et des dossiers locaux, sans script `install.ps1` par navigateur.
- **Vrai espace de travail** : fenêtre dédiée (façon Obsidian), ouverture naturelle vers le multisource, le web et le mobile.

### Ce que l’extension conserve comme avantage unique

L’extension offre un accès direct aux **abonnements web** de l’utilisateur (ChatGPT Plus, Claude Pro, Gemini) dans son navigateur habituel : cookies, gestionnaire de mots de passe, passkeys et validation Cloudflare déjà présents, capture DOM au fil de l’eau et badge `+N`.

Tenter de remplacer totalement l’extension par une application desktop avec WebViews embarquées (Electron / Tauri) se heurterait à trois obstacles :
- blocages fréquents de Google OAuth et de Cloudflare Turnstile dans les WebViews ;
- absence des extensions habituelles de l’utilisateur (gestionnaires de mots de passe, etc.) ;
- friction d’adoption (obliger l’utilisateur à quitter son navigateur habituel).

---

## 2. Le meilleur des deux mondes : un seul cœur, plusieurs surfaces

Plutôt que d’opposer extension et application autonome, l’objectif est de **partager un seul code métier et une seule interface** déclinés sur plusieurs cibles, sans maintenir deux produits qui divergent.

### Trois modes de fonctionnement complémentaires

1. **Extension seule** : démarrage sans friction dans le navigateur, sans rien installer sur la machine.
2. **Application autonome seule** : usage complet avec clés API, modèles locaux (Ollama), agents (Claude Code, Codex) et serveur MCP, y compris hors Chromium.
3. **Application autonome + extension compagnon** : l’application devient la source de vérité unique ; l’extension reste un connecteur léger dédié à la capture DOM et au badge `+N`.

### Architecture en trois couches

- **Cœur partagé (~85–90 % du code)** : `src/data/`, `src/render/`, `src/engines/` et l’interface `src/views/library/`, rendus indépendants des API `chrome.*`.
- **Couche d’adaptateurs (`src/platform/`)** couvrant quatre contrats :
  - *Stockage* : IndexedDB (+ Drive) en extension seule ↔ stockage disque / serveur en mode application.
  - *Réseau / moteurs* : service worker ↔ appels natifs sans CORS.
  - *Capture / relais web* : onglets du navigateur ↔ pont vers l’extension compagnon.
  - *Fichiers / agents* : sélecteur navigateur ↔ accès disque direct (`~/.claude/projects`, dossiers locaux, MCP).
- **Cibles de build distinctes** depuis le même dépôt.

### Trajectoire technique progressive

1. **Découpler `library` de `chrome.*`** derrière une interface `PlatformBridge`, en conservant l’extension fonctionnelle.
2. **Faire évoluer `host/archivist-host.mjs` en petit serveur local** (`127.0.0.1`) qui sert l’interface `library`, le stockage et les appels moteurs — déjà ouvrable en fenêtre dédiée (PWA).
3. **Empaqueter ensuite en application desktop** (Tauri ou Electron) ou déployer en serveur web/Docker selon le mode de distribution retenu.

Le détail technique du découplage, des cinq contrats d’extension (`SourcePlugin`, `EnginePlugin`, `OutputPlugin`, `Pack`, `UIPlugin`) et de l’extraction du relais web en plugin privé figure dans [docs/plugins-et-architecture.md](../plugins-et-architecture.md).

---

## 3. Rôle du Web et du Mobile

Une fois l’interface découplée de `chrome.*`, le web et le mobile deviennent accessibles sans réécriture. Chaque surface joue sur ses forces propres.

### Web : deux niveaux possibles

- **Option A — Web App / PWA « local-first » (sans serveur de données)** : application statique branchée directement sur le Google Drive de l’utilisateur (scope `drive.file`, déjà amorcé dans `src/sync/gdrive.ts`) avec cache IndexedDB. Coût d’infrastructure quasi nul, respect total de la confidentialité, accès immédiat depuis un poste professionnel verrouillé ou un téléphone.
- **Option B — SaaS hébergé (comptes + base serveur)** : indispensable pour une offre Cloud clé en main (modèles inclus, synchronisation transparente) et pour la collaboration d’équipe, mais implique une responsabilité d’infrastructure, de sécurité et de conformité RGPD.

### Mobile : un compagnon, pas un clone du bureau

Sur téléphone, l’essentiel des échanges IA passe par les applications natives (ChatGPT, Claude, Gemini), isolées par iOS et Android : la capture DOM y est impossible, et l’édition complexe (carte de connaissances, comparaison côte à côte) y a peu d’intérêt.

Les usages à forte valeur sur mobile (cohérents avec [priorites.md](priorites.md)) sont :
1. **Consulter et réutiliser** : retrouver un brin, un fil ou un folio créé sur ordinateur et le copier en un geste.
2. **Relire ses archives** en déplacement.
3. **Capturer vite (« boîte de réception mobile »)** : partager un texte, un lien ou une image via « Partager vers Brinfolio », ou poser une question rapide via un moteur API.

**Chemin progressif** :
1. Commencer par une **PWA responsive** (issue de l’interface web). Sur Android, une PWA installée s’intègre déjà au menu système « Partager » (`web_share_target`).
2. Si l’usage mobile se confirme, emballer cette même PWA dans **Capacitor** ou **Tauri Mobile** pour disposer de la *Share Extension* native d’iOS et d’une présence sur les stores.

### Synthèse des quatre surfaces

| Surface | Rôle principal | Force unique |
|---|---|---|
| **Application locale / Self-hosted** | Poste de travail principal | Disque natif, agents (Claude Code / Codex), Ollama, MCP, zéro CORS |
| **Extension navigateur** | Capteur web léger *(optionnel / selon conformité)* | Capture web, badge `+N`, relais privé hors distribution publique |
| **Web App / PWA (bureau)** | Accès partout sans installation | Poste pro verrouillé, accès Cloud ou Google Drive |
| **Mobile (PWA → Capacitor si besoin)** | Compagnon de poche | Relecture, copie d’un brin en un geste, capture via « Partager » |

---

## 4. Orientation produit : Full Cloud géré + Self-Hosted gratuit

### Relais web gardé pour usage privé et risque contractuel sur l’extraction DOM

Ne pas distribuer publiquement le relais d’envoi automatisé vers les interfaces web (ChatGPT, Claude, Gemini) est un choix prudent et durable :
- **Conformité** : les conditions d’utilisation européennes d’OpenAI et celles d’Anthropic interdisent explicitement l’extraction automatique ou programmatique des données et réponses (*« Automatically or programmatically extracting data or Output »*), ainsi que l’accès automatisé hors interfaces autorisées. Cette clause met en zone à risque non seulement le **relais d’envoi**, mais aussi potentiellement l’**extraction DOM par extension**, même en local et sur le compte de l’utilisateur.
- **Maintenance** : chaque changement d’interface web casserait le relais ou l’extracteur chez tous les utilisateurs et créerait une charge de support permanente.

**Conséquence architecturale :** supprimer la *dépendance* du produit public au relais web et à l’extraction DOM. Le relais web peut rester un **module ou une extension privée** réservée à l’usage personnel de l’auteur. Pour le public, privilégier des entrées 100 % conformes et pérennes :
- **Import des exports officiels** (ZIP ChatGPT, exports Claude / Gemini) — également porte d’entrée idéale pour le positionnement *souveraineté cognitive / portabilité* ;
- **Sessions d’agents locales** (Claude Code `.jsonl`, Codex) et dossiers Markdown ;
- **Modèles locaux (Ollama / llama.cpp)**, **BYOK** (clés API personnelles) et **crédits Cloud** ;
- **Web assisté** (préparation de contexte et copier-coller guidé).

### Le duo « Cloud géré + Self-Hosted gratuit »

Ce modèle repose sur **une seule et même application web + backend** déployable de deux façons :
- **Self-Hosted (gratuit)** : `docker compose up` ou `npx brinfolio` sur la machine ou le serveur de l’utilisateur (SQLite + fichiers locaux, BYOK, Ollama, serveur MCP). Apporte confiance, absence de verrouillage (*lock-in*) et adoption organique chez les développeurs.
- **Full Cloud (géré)** : hébergé par Brinfolio (authentification multi-utilisateurs, Postgres + stockage objet, synchronisation web/mobile, accès aux modèles sans gestion de clés API, sauvegardes).

### Trois risques stratégiques à anticiper

1. **Changement de catégorie concurrentielle** : en Full Cloud avec modèles inclus, la concurrence n’est plus celle des extensions d’archivage (Vulto, Cubby), mais celle des interfaces multi-LLM et des ateliers IA (Msty Studio, Poe, T3 Chat, Kagi Assistant, TypingMind, Open WebUI, LibreChat, Guru en B2B) et des offres natives à 20 €/mois. La différenciation ne doit pas porter sur « le chat multi-modèles », mais sur **la couche connaissance** : brins, fils sourcés et versionnés, folios, mémoire transparente et alimentation des agents via MCP (cf. [synthese-strategique.md](synthese-strategique.md)).
2. **Économie des tokens (marges)** : les Consultations multi-modèles, l’Analyste et « Tirer les fils » consomment beaucoup de tokens. Un forfait « illimité » sur les modèles phares expose à des pertes importantes sur les gros utilisateurs. Il faut privilégier des **enveloppes de crédits transparentes** ou séparer l’abonnement plateforme de la consommation IA (BYOK ou crédits prépayés).
3. **Cannibalisation entre Self-Hosted gratuit et Cloud payant** : la cible technique initiale (utilisateurs de Claude Code / Codex / MCP) sait s’auto-héberger. La valeur payante doit donc reposer sur la commodité (Cloud/mobile/modèles clé en main) et surtout sur le passage à l’**équipe**.

### Séquence de déploiement recommandée (limiter le risque avant d’investir dans l’infra)

Compte tenu de ressources financières et de temps limitées, il est préférable de **ne pas construire immédiatement l’infrastructure Full Cloud** (comptes multi-utilisateurs, facturation tokens, RGPD hébergé) avant d’avoir validé la rétention :

1. **Phase 1 — Local-first / Self-Hosted (validation terrain à faible coût)** : valider la boucle *imports officiels + Markdown → Brins/Fils/Folios → MCP/agents* sur 10 à 15 profils techniques (BYOK + Ollama), et tester une première monétisation légère (licence Pro ou pilotes accompagnés).
2. **Phase 2 — Cloud géré + Mobile + Équipe** : une fois la rétention et la disposition à payer confirmées, déployer la même base applicative en SaaS géré (synchronisation web/mobile, crédits modèles, puis espaces partagés B2B).

---

## 5. Monétisation : frontière gratuit/payant et modèles possibles

### Règle de découpage des fonctionnalités

- **Laisser gratuit (en solo / self-hosted)** : tout le cycle individuel de connaissance (conversations, recherche, dossiers, tags, brins, fils, folios, mémoire, exports Markdown/ZIP, BYOK, Ollama, MCP local). Brider ces fonctions de base nuirait à l’adoption et empêcherait l’utilisateur d’atteindre le déclic de réutilisation.
- **Rendre payant là où la valeur ou le coût change d’échelle** :
  1. *Commodité d’infrastructure* : hébergement Cloud, synchronisation web/mobile, sauvegardes automatiques.
  2. *Inférence managée* : accès unifié aux modèles sans gérer plusieurs comptes API, crédits pour l’Analyste, les Consultations et « Tirer les fils », recherche sémantique hébergée.
  3. *Travail en équipe / organisation* : dossiers, fils et folios partagés, validation collaborative des décisions, serveur MCP d’équipe, connecteurs documentaires (GitHub, Notion, Confluence, Linear), permissions et SSO.

### Quatre modèles économiques évalués

| Modèle | Principe | Points forts | Limites |
|---|---|---|---|
| **A. « Obsidian » (Cloud Sync + BYOK)** | Self-hosted gratuit ; Cloud payant (~7–10 €/mois ou ~75–90 €/an) pour l’hébergement, la sync et le mobile ; clés API de l’utilisateur ou crédits en option. | Marges élevées et prévisibles, zéro risque token, excellente image. | Un peu plus de friction pour un public non technique sans clé API. |
| **B. Crédits prépayés (Pay-as-you-go)** | Accès Cloud gratuit (stockage raisonnable) ; recharges de crédits sans expiration avec marge de 15–25 % sur le coût API. | Lève la fatigue des abonnements, marge garantie sur chaque appel. | Revenus moins prévisibles ; les utilisateurs BYOK ne paient pas. |
| **C. Licence annuelle / achat unique** | Pas de SaaS au départ ; licence 49–79 € (version acquise à vie + 1 an de mises à jour) pour l’app complète. | Zéro infra, zéro RGPD hébergé, validation commerciale rapide. | Ne couvre pas le Cloud/mobile clé en main ni le collaboratif. |
| **D. Open-Core B2B / Équipe** | Solo gratuit (cheval de Troie) ; plan Équipe par siège (15–25 €/utilisateur/mois en Cloud ou Self-Hosted Enterprise). | Revenu par client très supérieur (budget outil d’entreprise, faible churn). | Demande les fonctions collaboratives et un cycle de vente B2B. |

### Grille hybride recommandée (combinaison A + B + D)

| Offre | Prix indicatif | Contenu |
|---|---|---|
| **Self-Hosted (Solo)** | **Gratuit** | Cœur complet : conversations, brins, fils, folios, mémoire, BYOK, Ollama, MCP local. |
| **Cloud Solo** | **~9–12 €/mois** *(ou ~90 €/an)* | Hébergé, sync web + mobile, sauvegardes, petit crédit IA mensuel inclus + recharges de crédits ou BYOK au choix. |
| **Équipe** *(Cloud ou Self-Hosted Pro)* | **~18–25 €/siège/mois** | Espaces/fils/folios partagés, validation collaborative, MCP partagé, connecteurs (GitHub, Notion, Confluence), droits et SSO. |

### Point juridique sur la licence du code

En cas de distribution « self-hosted gratuit », une licence totalement permissive (MIT / Apache) permettrait à un tiers d’héberger directement un Cloud concurrent à partir du code. Pour protéger l’offre Cloud tout en laissant l’auto-hébergement libre, il est recommandé d’évaluer une licence *source-available* (comme **FSL** ou **BSL**) ou **AGPL + licence commerciale** (interdiction de revente en SaaS concurrent, licence payante pour les fonctions Entreprise).

---

## 6. Décisions ouvertes

1. **Séquence commerciale (10 à 20 premiers utilisateurs)** : tester d’abord une licence Pro locale/self-hosted (zéro infra Cloud) ou démarrer directement par un pilote Cloud / équipe ?
2. **Cible prioritaire** : indépendants / ingénieurs solo ou petites équipes tech/produit (partage de fils, documentation et MCP partagé) ?
3. **Licence du dépôt** pour la version auto-hébergée (FSL / BSL vs AGPL + licence commerciale).
4. **Benchmark concurrentiel préalable** : essai pratique de Msty Studio, Obsidian + MCP et Guru avant toute nouvelle refonte majeure (cf. [synthese-strategique.md](synthese-strategique.md)).
5. **Premier jalon technique** : recenser les dépendances directes à `chrome.*` dans `src/views/library/` pour préparer l’extraction de `PlatformBridge`.
