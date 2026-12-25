# Capitalisation assistée : réutiliser la R&D mémoire pour les Brins, Fils et Folios

Ce document explique comment capitaliser sur la R&D déjà réalisée pour la mémoire par conversation ([docs/memoire.md](memoire.md), `src/data/memory.ts`, `bench/memoire/synthese.mjs`, `bench/memoire/run.mjs`) afin de construire la **semi-automatisation de la connaissance** (`Brins`, `Fils`, `Folios`) sans repartir de zéro ni réinventer un moteur de distillation.

---

## 1. Le principe partagé : « le modèle comprend, le code fait le reste »

La mémoire par conversation et la capitalisation de la connaissance restent **deux couches distinctes** (la mémoire est une copie de travail jetable par conversation ; la connaissance est durable, multi-sources et arbitrée par l’humain).

En revanche, **80 à 90 % de la mécanique de distillation est identique**. La seule différence se situe en bout de chaîne :

| Étape | Mémoire (automatique) | Connaissance (`Brin · Fil · Folio`, semi-automatique) |
|---|---|---|
| 1. Découpage & numérotation `[id.k]` | Par le code (messages d’une conversation) | Par le code (messages, sections Markdown, documents) |
| 2. Extraction / opérations par deltas | Modèle (tranches bornées) | Modèle (tranches bornées + fils existants du dossier) |
| 3. Résolution des repères & contrôle des faits | Par le code (mot pour mot, faits chiffrés/dates/noms) | Par le code (identique) |
| 4. Passe de vérification de sens | Petit modèle (*fidèle / déformé / non soutenu*) | Petit modèle (identique — filtre le bruit avant l’humain) |
| 5. **Application finale** | **Appliquée seule** (sauf conflit avec un élément épinglé) | **Soumise à l’arbitrage humain** (`Proposé` / `À revoir`) |

Cette séparation garantit que l’utilisateur n’est jamais dérangé par des propositions mal soutenues (réduction directe du coût de vérification humain), tout en conservant le dernier mot sur ce qui entre dans son patrimoine.

---

## 2. Inventaire des briques R&D réutilisables

Toutes les briques ci-dessous existent déjà dans `src/data/memory.ts`, `bench/memoire/synthese.mjs` et `bench/memoire/run.mjs`. L’objectif est de les extraire progressivement dans un socle partagé (ex. `src/engines/distill/`) au lieu de les dupliquer.

### A. Découpage en passages numérotés (`split`, `passages`)
- **Existant** : `bench/memoire/synthese.mjs` découpe un texte en passages `[n.k]` en préservant les blocs de code et les tableaux, et en découpant les paragraphes longs par phrases.
- **Réutilisation connaissance** :
  - généraliser le repère `[source.passage]` pour couvrir à la fois un message de conversation **et** une section/paragraphe d’un fichier Markdown ou d’un document importé ;
  - résoudre automatiquement chaque repère vers un `BrinQuote` (`exact`, `prefix`, `suffix`) ou une `SourceRef` exacte : le modèle n’a plus besoin de recopier des citations longues sans erreur.

### B. Détection déterministe des faits (`facts`) et contrôle des pertes
- **Existant** : `facts(text)` dans `bench/memoire/synthese.mjs` repère sans LLM les nombres, versions, dates, noms propres, fichiers et liens pour vérifier qu’un delta n’altère ou ne perd pas un détail critique.
- **Réutilisation connaissance** :
  - contrôler qu’une proposition de **Fil** ou de mise à jour de **Folio** ne déforme pas un chiffre, une version ou une contrainte présente dans ses brins sources ;
  - détecter les pertes silencieuses lors de la synthèse d’un folio pour un agent ou une documentation.

### C. Moteur d’opérations par deltas (`ajouter`, `préciser`, `réviser`, `invalider`)
- **Existant** : les passes de mémoire produisent des opérations atomiques d’une ligne plutôt qu’une réécriture complète (qui détruit des détails et fait passer des erreurs pour établies).
- **Réutilisation connaissance** : appliquer le même format d’opérations sur les **Fils existants du dossier** lors d’un « Tirer les fils » ou d’une revue multisource :
  - `add` → nouveau **Fil** au statut `Proposé`, relié aux brins extraits (`soutient`) ;
  - `refine` → proposition d’ajout d’un brin (`nuance`) ou de conditions d’application sur un Fil existant ;
  - `revise` / `contradict` → signalement dans **« À revoir »** qu’une nouvelle source contredit ou remplace un Fil validé ;
  - `close` → proposition de clore une question ouverte d’un Fil quand une source y répond.

### D. Passe de vérification séparée (*fidèle / déformé / non soutenu*)
- **Existant** : seconde demande courte jugeant chaque opération uniquement face aux extraits qu’elle cite, avec gestion dédiée des petits modèles locaux (`think: false` en génération, `thinkVerify: true` en jugement dans `bench/memoire/run.mjs`).
- **Réutilisation connaissance** :
  - filtrer automatiquement les propositions de **Brins** et de **Fils** avant de les présenter à l’utilisateur ;
  - éliminer les généralisations abusives (*déformé*) et les extrapolations (*non soutenu*) ;
  - rendre viable la capitalisation assistée sur un **modèle local** (ex. Qwen 8–9B sous Ollama) autant que sur une API.

### E. Attribution « Porté par » (`person` / `ai` / `decided`)
- **Existant** : `MemoryHolder` dans `src/data/memory.ts` distingue ce que la personne a dit, ce qu’une IA a proposé (sans que cela décide quoi que ce soit) et ce qui a été décidé.
- **Réutilisation connaissance** :
  - préserver cette provenance sur chaque **Brin** issu d’une conversation IA (ne jamais confondre une suggestion d’IA avec une preuve primaire ou une décision humaine) ;
  - alimenter le **niveau de preuve** d’un **Fil** indépendamment de son statut de validation humaine ;
  - permettre une promotion **Mémoire → Fil** en un clic en conservant les citations déjà vérifiées mot pour mot et le porteur.

### F. Sélection bornée du contexte et tranches (`planSend`, découpage en tranches)
- **Existant** : découpage en tranches bornées (avec chevauchement minimal) et sélection des éléments existants pertinents par mots-clés (et futurs embeddings) pour tenir dans un petit contexte.
- **Réutilisation connaissance** :
  - traiter de longues conversations ou des dossiers Markdown complets sans dépasser la fenêtre d’un modèle local ;
  - n’envoyer au modèle que les **Fils du projet réellement liés au sujet** lors de l’analyse d’une nouvelle source, afin de repérer contradictions et doublons sans saturer le prompt.

---

## 3. Application directe aux 4 fonctionnalités semi-automatiques

| Fonctionnalité cible | Pipeline réutilisé | Sortie présentée à l’humain |
|---|---|---|
| **1. Extraire des brins** *(conversation ou Markdown)* | Passages `[n.k]` → sélection par le modèle → résolution `BrinQuote` par le code → vérification *fidèle* | Liste courte de passages pré-ancrés à retenir en 1 clic |
| **2. Tirer les fils / Détecter les contradictions** | Fils existants pertinents + tranches `[n.k]` → deltas (`add`, `refine`, `contradict`, `close`) → contrôle `facts` + vérification *fidèle* | Nouveaux fils `Proposé` + alertes **« À revoir »** sur les fils impactés |
| **3. Promouvoir un élément de mémoire en Fil** | Citations déjà vérifiées mot pour mot + `MemoryHolder` → création du brin source + brouillon de Fil | Pré-remplissage immédiat, zéro double saisie |
| **4. Préparer la mise à jour d’une doc / d’un Folio (boucle KCS)** | Page cible + nouveaux brins/fils du projet → deltas proposés sur les fils/folios concernés → vérification des citations et des faits | Revue ciblée au moment de réutiliser le folio (modifications sourcées à valider) |
| **5. Boucle agent de code via MCP *(flux naturel observé)*** | Nouvelles conversations/sessions confrontées aux **Fils validés** du dossier via le kit d’outils appelables (`search_sources`, `read_passages`, `propose_fil_delta`, `link_deliverable`) → vérification mot pour mot et `facts` par le code | L’humain arbitre 3–5 décisions clés (au lieu de relire des pages de prose), puis l’agent met à jour la doc (`OUT`) et Brinfolio enregistre les Fils (`Remplacé` sur les anciens) |

### Brancher un agent comme Analyste via le kit d’outils (MCP / *tool calling*)

Les mêmes contrôles déterministes (`passages`, `facts`, résolution mot pour mot, refus de modifier un élément validé) servent directement de couche de validation derrière les outils appelables (`propose_brin`, `propose_fil_delta`, `update_memory_delta`) décrits dans [docs/plugins-et-architecture.md](plugins-et-architecture.md) :

- **Exploration active plutôt que prompt statique** : au lieu de deviner à l’avance quels fils ou passages glisser dans un prompt, l’agent (Claude Code, Codex, Cursor via MCP — ou l’Analyste interne via *tool calling*) cherche les sources pertinentes, relit un passage `[id.k]` et peut même **confronter un Fil au code source réel du dépôt** pour repérer des dérives.
- **Règle d’arbitrage préservée** : les outils appelables ne créent jamais de Fil `Validé` ; ils alimentent uniquement `Proposé` et `À revoir`, après passage par les contrôles déterministes du cœur.
- **Répartition des moteurs** : agents CLI externes via MCP pour les revues approfondies à la demande (Analyste, « Tirer les fils », revue doc/code) ; petit modèle local (Ollama) ou API légère pour les passes de fond (mémoire par conversation).

---

## 4. Transposer le banc d’essai (`bench/memoire/` → `bench/connaissance/`)

La discipline de mesure mise en place dans `bench/memoire/run.mjs` est un atout rare à conserver pour la Couche 2 :

- **Corpus de référence** : 3 à 5 mini-projets (conversations IA + fichiers Markdown + une contradiction introduite sur une seconde itération).
- **Vérité terrain** : liste des décisions/contraintes attendues, des contradictions à détecter et des passages sources correspondants.
- **Métriques suivies** (par moteur local ou API) :
  - taux de citations exactes retrouvées par le code ;
  - part d’opérations écartées par le contrôle déterministe (`facts`, repères) et par la vérification de sens ;
  - précision / bruit des propositions montrées à l’humain (objectif : minimiser le coût de vérification) ;
  - rappel des contradictions et des informations périmées lors d’une seconde mise à jour ;
  - tokens consommés et faisabilité sur modèle local (8–9B).

---

## 5. Ordre d’extraction recommandé (sans refonte globale)

1. **Extraire les utilitaires purs** de `bench/memoire/synthese.mjs` (`split`/`passages`, `facts`, normalisation/matching de repères) vers un module partagé testable sous `src/engines/` (couvert par `tests/unit/`).
2. **Brancher ces primitives sur « Tirer les fils »** (remplacer l’extraction en un bloc par des deltas ancrés `[n.k]` + vérification *fidèle*, en réutilisant la passe de vérification existante).
3. **Étendre le découpage `[n.k]` aux fichiers Markdown** dès que l’entrée dossier Markdown (`IN`) est ajoutée, afin que conversations et documents partagent exactement le même pipeline de capitalisation assistée.
4. **Créer `bench/connaissance/`** sur le modèle de `bench/memoire/` pour calibrer les prompts et les modèles locaux avant d’élargir les automatisations.
