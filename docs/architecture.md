# Architecture

Principe : **ce qui est capturé ne change jamais ; tout le reste se recalcule.**

La capture relève une page et n'en fait rien d'autre. Les données qu'elle produit sont la seule
vérité, synchronisée entre navigateurs et écrite dans le dossier. L'affichage (lecteur,
exports, folios, brins, `conversation.html`) est calculé à partir d'elles par des traducteurs
versionnés. Une amélioration de l'affichage redessine toutes les archives sans retourner sur
les sites.

Cible décidée le 2026-12-19. Les archives d'avant ne sont pas migrées : elles seront refaites.

```
 Site (ChatGPT, Claude, Gemini)
        │  capteur : relève, ne met rien en forme
        ▼
 ┌──────────────── DONNÉES (vérité, synchronisées) ────────────────┐
 │  capture brute    │  ressources        │  données de la personne │
 │  (par message)    │  (fichiers, icônes)│  (titre, tags, brins,   │
 │                   │                    │   fils, folios)         │
 └─────────────────────────────────────────────────────────────────┘
        │  traducteurs : fonctions pures, versionnées
        ▼
 ┌──────────── DÉRIVÉS (cache local, jetables) ────────────┐
 │  document Brinfolio · texte de recherche · Markdown      │
 └──────────────────────────────────────────────────────────┘
        │
        ▼
 VUES : lecteur · exports · folios · brins · conversation.html du dossier
```

## 1. Capture

Le script de chaque site lit la page et produit, pour chaque message :

- **son balisage d'origine**, sérialisé en XHTML (`XMLSerializer`). Relu en XML, il redonne
  exactement l'arbre de la page. Relu en HTML, un bloc placé par la page dans un paragraphe
  (pastille de source) en sortirait ;
- son rôle, son identifiant, sa place ;
- **ce que seule la page vivante possède** : description des simulateurs ChatGPT et leur
  état, sources des pastilles et leurs dates, fiches d'entités. Ces données sont relevées en
  clair, à côté du balisage, et pas glissées dedans ;
- les **ressources** à garder : images, fichiers joints, icônes de sites. Elles sont
  téléchargées pendant la capture, quand la session du site y donne accès.

La capture ne met rien en forme. Le capteur est petit et change rarement : une amélioration de
l'affichage ne touche pas le code injecté dans les sites, et l'onglet n'a pas à être rechargé.

Ce qui relève de la capture et y reste : faire défiler un fil virtualisé, attendre qu'une
réponse soit dessinée, écarter la version de secours d'une réponse, retrouver l'ordre affiché.

## 2. Données

Une archive a trois parties, qui ne se mélangent pas :

| Partie | Contenu | Qui la change |
|---|---|---|
| **Capture brute** | conversation (titre du site, adresse), messages (balisage XHTML, données de page, texte relevé), historique des versions remplacées | une capture, par la fusion |
| **Ressources** | fichiers par empreinte de contenu (SHA-256), table « adresse d'origine → empreinte » | une capture |
| **Données de la personne** | titre choisi, dossier, tags, brins ; fils et folios à part (`fils.json`, `folios.json`) | la personne |

Seules les données voyagent : base centrale, dossier de sauvegarde, Drive. Une ressource n'est
stockée qu'une fois, même citée dans plusieurs messages ou plusieurs archives.

La **fusion** ne compare que des données : identifiants des messages, texte relevé, empreinte
de la capture brute. Elle choisit la meilleure capture d'un même message (dessinée plutôt que
de secours, complète plutôt que vide) et garde l'historique des textes remplacés.

## 3. Traduction

Un traducteur par fournisseur : `capture brute → document Brinfolio`.

- **Pur et déterministe** : sans réseau ni écriture, il se teste sur des fixtures.
- **Exécuté dans l'extension**, jamais dans le site. Le balisage est relu dans un document
  inerte (`createHTMLDocument`) : rien ne s'y charge ni ne s'y exécute. Le code écrit par un
  modèle (simulateurs) est lu comme du texte, jamais exécuté.
- **Versionné** par `RENDER_VERSION`.

Le **document Brinfolio** est du HTML restreint au vocabulaire `bf-*`
([composants](composants.md)) : balises, classes, attributs et forme de leurs données
(sources, état d'un simulateur) sont fixés par un schéma, que le sanitizer applique. Rien
d'autre n'en sort.

## 4. Dérivés

À partir du document : texte pour la recherche, Markdown, format IA, extraits.

Ils sont mis en cache localement, sous la clé (empreinte de la capture brute, `RENDER_VERSION`),
recalculés à la demande puis en arrière-plan quand la version change. Ils ne sont jamais
synchronisés et peuvent être effacés sans rien perdre.

## 5. Vues

- **Une bibliothèque de composants** : `components.css` pour l'aspect, un module de
  comportements (curseurs vivants, bulles de sources). Le lecteur, les exports et les folios
  l'utilisent tous.
- **`conversation.html` du dossier** : une vue figée, pour lire une archive sans l'extension.
  L'application la régénère quand `RENDER_VERSION` change.
- **Brins** : ancrés sur la donnée (message, texte exact, 32 caractères avant et après), jamais
  sur une position dans le HTML affiché. Ils se retrouvent quel que soit le rendu.

## Trois versions indépendantes

| Version | Change quand… | Conséquence |
|---|---|---|
| **Schéma** (`SCHEMA_VERSION`) | le format des données change | migration à la lecture |
| **Capture** (par fournisseur) | le capteur apprend à relever une donnée nouvelle | recapture proposée pour les seuls messages concernés |
| **Rendu** (`RENDER_VERSION`) | un traducteur, le schéma du document ou un composant change | dérivés et `conversation.html` recalculés, sans rien demander |

## Organisation du code

```
src/capture/                 lecture des pages : contenu, extracteurs, versions de capture, favicons
src/capture/<fournisseur>/   adaptateur du site (ChatGPT : fil, script de page dil-state)
src/data/                    schéma, migrations, stockage local, fusion, empreintes, brins, folios, fils, dossiers, tags, recherche
src/render/                  rendu (render.ts), version, dérivés, sanitizer, normaliseurs, Markdown
src/render/<fournisseur>/    traducteurs vers le vocabulaire bf-*
src/views/export/            lecteur, exports, components.css
src/views/library/           page des archives (lecteur, brins, folios, fils, relais)
src/views/popup/             fenêtre de l'extension
src/sync/                    dossier, base centrale, Drive, document offscreen : données seules
src/background/              service worker
src/shared/                  utilitaires sans domaine (dates, formats, thème, jetons CSS)
```

## Décisions constantes

- Aucun script distant, aucune dépendance à l'exécution, aucune télémétrie.
- Les données incertaines restent absentes ou accompagnées d'un avertissement.
- Les sélecteurs propres à un site restent dans son capteur ; ses formes propres, dans son
  traducteur.

## Mise en œuvre

Chaque étape se livre seule, tests au vert.

| # | Étape | Contenu |
|---|---|---|
| 1 | **Rendu séparé** | `src/render` : capture XHTML, `renderMessage` (document inerte, traducteurs, sanitizer → document, texte, Markdown), `RENDER_VERSION`. Exports, lecteur et dossier rendent depuis la capture brute ; le HTML, le texte et le Markdown gardés ne sont qu'un cache, marqué de la version de rendu qui l'a fait. Icônes gardées à côté de la capture (`message.icons`) ; pages du dossier réécrites quand `RENDER_VERSION` change. **Fait le 2026-12-19.** |
| 2 | **Données de page en clair** | descriptions des simulateurs (code, état des curseurs, sources et dates) : dans `message.page.layouts`, par `data-dil-source-message-id`, plus dans des attributs du balisage ; la capture les en retire et le rendu les donne aux traducteurs. Icônes : `message.icons`, vérifiées au rendu (images matricielles en données seulement). **Fait le 2026-12-19.** |
| 3 | **Ressources par empreinte** | Icônes : une table par archive (`archive.icons`, adresse d'origine → image en données), donnée au rendu, qui remplace les adresses par les icônes gardées. Fichiers : empreinte SHA-256 relevée à chaque téléchargement ou restauration (`attachment.sha256`) ; la table « adresse d'origine → fichier » reste celle des pièces jointes. **Fait le 2026-12-19.** Un magasin commun à toutes les archives n'est pas fait : chaque sous-dossier de conversation doit rester lisible seul, et les copies identiques entre conversations sont rares. |
| 4 | **Trois versions** | Versions de capture réservées au capteur (`capture/capture-version.ts` : les anciennes entrées de traduction retirées). `conversation.html` régénéré par version de rendu (étape 1). Schéma 2.0.0 : migration à la lecture (`data/migrate.ts`, depuis la base locale, un dossier ou la base centrale) ; une archive d'un schéma plus récent est refusée plutôt que réécrite appauvrie. **Fait le 2026-12-19.** |
| 5 | **Cache des dérivés** | Le HTML, le texte et le Markdown de chaque message sont son cache, marqué `render`. Affichage, exports (HTML, Markdown, format IA) et dossier rendent à la demande ce qui est périmé (`renderMessage`, cache en mémoire). La page des archives remet les caches à jour en arrière-plan, une archive à la fois (`render/derived.ts`, `refreshCache`), sans changer `updatedAt` : rien n'est synchronisé pour ça. Le résumé de chaque archive note la version vérifiée, pour ne relire que les archives périmées. **Fait le 2026-12-19.** Écart assumé : le cache voyage avec l'archive dans le JSON (texte nécessaire à la fusion et à la recherche, et lisible sans l'extension) au lieu d'un magasin local à part. |
| 6 | **Réorganisation** | Fichiers déplacés vers `capture/`, `data/`, `render/`, `views/`, `sync/`, imports et références réécrits. Les pages de l'extension ont changé d'adresse (`src/views/library/library.html`, `src/views/popup/popup.html`, `src/sync/offscreen.html`). **Fait le 2026-12-19.** |
