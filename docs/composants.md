# Composants communs (2026-12-19)

Inventaire fait le 2026-12-19, vocabulaire et décisions validés le même jour. L'état de
chaque étape est en fin de page.

## Principe

Brinfolio a une seule interface de lecture : le lecteur, les exports, les brins et les folios.
Elle repose sur un **vocabulaire de composants propre à Brinfolio** (`bf-*`), stylé une fois.

Chaque fournisseur a un **traducteur** : il transforme le balisage de son site vers ce
vocabulaire à la capture. Ce qui est propre à un fournisseur s'arrête là. L'interface ne
copie le style d'aucun site.

Traducteurs : ChatGPT (`src/render/chatgpt/widgets.ts`), Gemini
(`src/render/gemini/widgets.ts`), Claude (`src/render/claude/widgets.ts`). Les
styles des composants sont dans `src/views/export/components.css`, chargée après `reader.css` par
les exports et par la page Archives.

Une réponse en train de s'écrire dans la page Archives a son propre style (le fil, l'encre, le
nœud) : voir [animation-ecriture.md](animation-ecriture.md).

## Sources de l'inventaire

| Archive | Fournisseur | Messages | Ce qu'elle contient |
|---|---|---|---|
| 2026-12-19 « Test réussi » | ChatGPT | 24 | Réponses mises en page : cartes, grilles, tableaux, simulateur, pastilles, schéma |
| 2026-12-17 « Conversation avec Gemini » | Gemini | 314 | Pastilles de sources, notes en exposant, tableaux, suggestions de relance, images |
| 2026-12-18 « Claude » | Claude | 6 | Texte simple uniquement |

Claude est donc **à observer** : l'adaptateur prévoit des citations et des artefacts
(`claude-adapter.ts`), mais aucune archive n'en contient. Il faudra une conversation Claude
avec recherche web, artefact, code et réflexion pour compléter.

## Ce que fait chaque fournisseur aujourd'hui

### ChatGPT (format « DIL », composants `data-d-component`)

| Bloc du site | Occurrences | Rendu actuel dans Brinfolio |
|---|---|---|
| Boîte, rangée, grille, carte, espaceur | 190 / 36 / 17+66 / 1 / 2 | ✅ `dw-box`, `dw-row`, `dw-grid`, `dw-card` |
| Titre, légende, étiquette, badge | 66 / 60 / 50 / 20 | ✅ tailles et teintes conservées |
| Icône (svg) | 62 | ✅ jeu restreint de formes |
| Séparateur | 13 | ✅ `hr.dw-divider` |
| Tableau | 26 | ✅ vrai `<table>` |
| Liste, élément de liste, citation | 13 / 48 / 5 | ✅ HTML standard |
| Lien (avec fiche au survol) | 14 | ⚠️ lien simple, pas de fiche |
| Pastille de source | 20 | ✅ favicon et bulle des sources |
| Icône de site (favicon) | 26 | ✅ copiée à la capture |
| Vignette d'image | 5 | ⚠️ perdue si son téléchargement échoue (images.openai.com) |
| Curseur (simulateur) | 2 | ✅ interactif si les formules sont reconnues, figé sinon |
| **Schéma (`svg`)** | 2 | ✅ écrit dans la page (`bf-figure`), son texte suit le thème |
| **Mention d'entité (`pressable`)** | 8 | ⚠️ texte simple, la fiche de ChatGPT est perdue |
| Bloc de chargement | 5 | Retiré (bruit) |

### Gemini (composants Angular)

| Bloc du site | Occurrences | Rendu actuel dans Brinfolio |
|---|---|---|
| Pastille de source (`source-inline-chip`, « IMG_3422.png + 1 ») | 52 | ✅ dans son paragraphe. Fichiers joints : `bf-file-ref`, reliés aux images archivées ; pages web : `bf-cite` |
| Note en exposant (`source-footnote`) | 66 | ✅ retirée quand elle est vide |
| Tableau enrichi (`table-block`) | 2 | ✅ `<table>`, boutons d'export retirés |
| Question finale et réponses proposées (`follow-up`) | 9 | ✅ question gardée en paragraphe, réponses repliées (`bf-followups`) |
| Images jointes | 36 | ✅ fichiers téléchargés |
| Titres, listes, citations, gras | nombreux | ✅ HTML standard |

### Claude

Observé sur « Écran de projection motorisé » (2026-12-19, 16 messages).

| Bloc du site | Occurrences | Rendu actuel dans Brinfolio |
|---|---|---|
| Citation (`[data-citations]` : lien nommé d'après le site ou la page, « +3 ») | 15 | ✅ `bf-cite` avec icône du site ; les sources du « +3 » ne sont pas dans la page, la bulle les signale |
| Icône dessinée par sa police (`[data-cds="Icon"]`, caractère privé U+E015) | 15 | ✅ retirée (elle s'affichait comme un carré) |

Texte, titres, listes et code passent par le traitement commun. Les artefacts, les blocs de
réflexion et les appels d'outils restent à observer.

### Déjà commun aux trois

Code (`code-normalizer.ts`), formules mathématiques (`math-normalizer.ts`), tableaux
(`table-normalizer.ts`), images et pièces jointes (`offline-assets.ts`), nettoyage
(`html-sanitizer.ts`).

## Vocabulaire proposé

Chaque composant est rattaché aux fournisseurs qui le produisent. **●** : observé et traduit.
**○** : observé, pas encore traduit. **?** : à observer.

| Composant `bf-*` | Rôle | ChatGPT | Gemini | Claude |
|---|---|---|---|---|
| **Mise en page** | | | | |
| `bf-box`, `bf-row`, `bf-grid`, `bf-card` | Empiler, aligner, grille de colonnes, carte encadrée | ● | | |
| `bf-table` (+ `bf-table-wide`) | Tableau sobre, comme sur les sites : filets entre les lignes, en-tête en gras, ni cadre ni fond ; large (plus de 4 colonnes, plus de 15 lignes ou débordant) : en-tête et première colonne fixes. Posé par le lecteur, sur toutes les archives | ● | ● | ● |
| `bf-block-tools` | Au survol d’un paragraphe, d’une liste, d’une citation, d’un titre, d’un code ou d’un tableau, des actions dans la marge : Copier (mise en forme gardée ; un tableau se colle en cellules), et pour un tableau Copier en Markdown, CSV (« ; »), Agrandir (s’il est large). Dans la page des archives, Retenir garde le bloc entier comme brin. Posé par le lecteur | ● | ● | ● |
| `bf-message-tools` | Sous chaque réponse (toujours, discrètes) et sous chaque question (au survol) : Copier le message entier, mise en forme gardée ; dans la page des archives, Copier en Markdown et Retenir (la sélection faite dans le message, sinon le message entier). Le compteur de brins reste dans l’en-tête | ● | ● | ● |
| `bf-typed` | Une question tapée ou collée en Markdown (titres, tableau, gras, liens, listes) : mise en forme dans sa bulle, titres modestes ; le texte tapé reste sur le bloc (`data-typed`) pour ses copies, et le bouton « texte d’origine » le montre tel quel (`bf-typed-raw`). Un lien qui ne mène pas au web garde ses mots | ● | ● | ● |
| `bf-divider`, `bf-spacer` | Séparer, pousser | ● | | |
| **Texte** | | | | |
| `bf-title`, `bf-caption`, `bf-label`, `bf-note` | Titre de bloc, légende, étiquette, note en petit gris | ● | | |
| `bf-tone-*`, `bf-size-*` | Teintes (succès, alerte, danger, discret) et tailles | ● | | |
| **Sources** | | | | |
| `bf-cite` (pastille + bulle) | Une ou plusieurs sources citées à un endroit du texte | ● | ● pages web | ● |
| `bf-file-ref` | Fichier joint cité (une image), relié à sa copie archivée | | ● | ? |
| `bf-footnote` | Renvoi numéroté vers une source | | ○ (vides jusqu'ici, retirés) | ? |
| `bf-site-icon` | Icône d'un site, copiée dans l'archive | ● | | ● |
| `bf-entity` | Mention d'un produit, d'une personne ou d'un lieu, avec sa fiche | ○ | | |
| **Médias** | | | | |
| `bf-thumb` | Vignette à côté d'un texte | ● | | |
| `bf-figure` | Schéma ou graphique, écrit dans la page | ● | | ? artefacts |
| `bf-icon` | Petite icône de l'interface du fournisseur | ● | | |
| **Interaction** | | | | |
| `bf-live`, `bf-range` | Simulateur à curseurs, recalculé par le lecteur | ● | | ? artefacts |
| **Hors réponse** | | | | |
| `bf-followups` | Réponses proposées par le fournisseur, repliées sous sa question | | ● | ? |
| `bf-thinking`, `bf-tool` | Réflexion et appels d'outils, repliés | | | ? |

Tableaux, code, formules, listes et citations restent en HTML standard, stylés par le socle.

## Décisions (validées le 2026-12-19)

1. **Homogénéité** : couleurs et typographie de Brinfolio ; du fournisseur, sa structure
   (cartes, grilles, sources) et une marque discrète dans l'en-tête de chaque réponse.
2. **Réponses proposées** : gardées, repliées sous la question du fournisseur.
3. **Mentions d'entités** (ChatGPT) : leur fiche sera relevée par le script de page, comme les
   sources (à faire).
4. **Préfixe `bf-*`.** Les archives en `dw-*` restent lisibles : le sanitizer lit `dw-*` et
   `data-dw-*` sous leurs noms actuels, à l'affichage, à l'import et à la synchronisation.

## État

| Étape | État |
|---|---|
| Inventaire, vocabulaire | ✅ |
| `dw-*` → `bf-*`, feuille `components.css`, archives anciennes lisibles | ✅ |
| Schéma ChatGPT : écrit dans la page, suit le thème, gardé à l'export | ✅ (recapture : version 7) |
| Pastilles, notes et question finale de Gemini | ✅ (recapture : Gemini version 2) |
| Fiches des entités ChatGPT (`bf-entity`) | À faire |
| Citations de Claude | ✅ (recapture : Claude version 2) |
| Observer les artefacts, la réflexion et les outils de Claude | À faire |
