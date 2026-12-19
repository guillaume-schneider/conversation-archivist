# Brins et folios — plan de mise en œuvre

Le vocabulaire et le modèle en couches sont décrits dans [connaissance.md](produit/connaissance.md#vocabulaire). La connaissance consolidée à partir des brins, les fils, a son propre plan : [fils.md](fils.md). Ce document dit comment les construire dans le code, dans quel ordre, et où en est chaque étape.

**Principe.** Tout se construit dans l’extension avant de toucher aux sites. Les brins vivent dans l’archive. Le lecteur des archives sert à les retenir, et la zone de saisie du relais (« Répondre », « Nouvelle conversation ») sert à les réinsérer. La surcouche dans ChatGPT, Claude et Gemini vient après, avec le même modèle.

| Étape | Contenu | État |
|---|---|---|
| 0 | Vocabulaire dans la doc produit, ce plan, schéma | Fait |
| 1 | Modèle, stockage et synchronisation | Fait |
| 2 | Retenir dans le lecteur | Fait |
| 3 | Retrouver les brins d’un dossier | Fait |
| 4 | Insérer un brin dans le relais | Fait |
| 5 | Format IA d’un dossier, folio d’un dossier | Fait |
| 6 | Brins dans les exports | Fait |

## Étape 1 — Modèle, stockage et synchronisation

**Le brin** (`Brin`, [schema.ts](../src/data/schema.ts)) est rangé dans l’archive dont il vient, dans `StoredArchive.brins`, comme les tags. Il suit donc l’archive dans la base centrale, Google Drive, la sauvegarde et les ZIP, sans nouveau fichier.

```ts
interface Brin {
  id: string;                  // UUID
  messageId: string;           // le message d’où il vient
  quote: { exact, prefix, suffix };  // pour retrouver le passage
  markdown: string;            // copie exacte, structure comprise
  note?: string;
  labels?: string[];           // étiquettes libres, distinctes des tags d’archive
  createdAt: string;
  updatedAt: string;
  deleted?: true;              // pierre tombale, vidée de son texte
}
```

**Retrouver le passage** ([data/brins.ts](../src/data/brins.ts)). `quoteOf` relève le texte exact et 32 caractères de chaque côté. `findQuote` le retrouve sans tenir compte des espaces et des retours à la ligne. Si les mêmes mots reviennent, il choisit l’endroit dont le contexte correspond le mieux. `locateBrin` donne l’état du brin dans son archive :

- `found` : dans son message ;
- `moved` : dans un autre message, parce que l’identifiant du message a changé (les identifiants calculés d’après la position changent quand la conversation s’allonge) ;
- `changed` : son message n’a plus le passage, parce qu’il a été modifié ou retiré de la conversation. Le texte d’origine est cherché dans `revisions` ;
- `missing` : ni le message ni le passage ne sont plus là.

Dans les deux derniers cas, le brin reste lisible par sa copie.

**Modifier** ([views/library/brins.ts](../src/views/library/brins.ts)). `keepBrin`, `editBrin` et `deleteBrin` passent par `updateArchive` : une seule transaction, et la date de l’archive avance pour que la synchro emporte le changement. Une suppression laisse une pierre tombale (identifiant, message, dates, `deleted`), sans rien du texte.

**Fusion.** Les brins de deux versions sont réunis un par un. Pour un même brin, la modification la plus récente l’emporte, et une suppression l’emporte à égalité. C’est la règle des dossiers, désormais commune ([data/records.ts](../src/data/records.ts)). Elle s’applique à trois endroits :

- **`saveArchive`** ([store.ts](../src/data/store.ts)) réunit les brins de la version enregistrée et ceux de la version écrite, dans la même transaction. Une capture, une réponse du relais, une synchro ou un import réécrivent l’archive à partir d’une version lue plus tôt : sans cela, un brin retenu entre-temps serait perdu. Ce point unique couvre tous les chemins.
- **`mergeArchive`** ([merge.ts](../src/data/merge.ts)) réunit les brins des deux versions qu’il fusionne. Une capture de la page n’en porte aucun ; une autre version enregistrée, lors d’une synchro, peut en porter.
- **Lecture d’un fichier** (`restoreArchive`, `mergeVersions`). Les brins venus de la base ou d’un ZIP, qui ont pu être modifiés à la main, passent par `parseBrins` : tout ce qui est mal formé est écarté, les textes sont coupés à leur limite.

**Limites.** 50 000 caractères pour le passage et sa copie, 10 000 pour la note, 20 étiquettes de 40 caractères.

**Tests.** [brins.test.mjs](../tests/unit/brins.test.mjs) couvre le repérage, l’état, la fusion, la lecture de fichiers et la réécriture de l’archive. [central.test.mjs](../tests/unit/central.test.mjs) vérifie que deux navigateurs qui retiennent chacun un brin entre deux synchros les retrouvent tous les deux.

**Mise en garde.** Une version de l’extension antérieure aux brins ne connaît pas ce champ. Si elle reste chargée dans un autre navigateur et synchronise la même base, elle réécrit les archives sans leurs brins. Recharger l’extension dans tous les navigateurs avant de s’en servir.

**Pierres tombales.** Elles ne sont jamais purgées pour l’instant. Elles sont petites ; une purge demandera de savoir que tous les navigateurs les ont vues.

## Étape 2 — Retenir dans le lecteur

**Fait** dans [brin-reader.ts](../src/views/library/brin-reader.ts) et [brins.css](../src/views/library/brins.css), testé par [brins-reader.test.mjs](../tests/unit/brins-reader.test.mjs). Écarts au plan ci-dessous :

- **Surlignage par `<mark>`**, pas par l’API CSS Custom Highlight. Son rendu dans un shadow root n’a pas pu être vérifié, alors que `<mark>` marche partout et se teste avec jsdom. Les marques ne changent pas le texte de la section : la recherche du lecteur et son sommaire, qui le lisent, ne sont pas dérangés. Un brin qui recouvre plusieurs éléments (gras, paragraphes) reçoit une marque par morceau ; les espaces entre blocs sont laissés hors des marques.
- **Étiquettes dans un champ texte**, séparées par des virgules, avec les étiquettes en usage proposées (`datalist`). Des pastilles comme pour les tags viendront avec la vue « Brins ».
- **Raccourci R** quand un passage est sélectionné et que le focus n’est pas dans un champ.
- **Le résumé de l’archive** (`ArchiveSummary`) porte déjà `brinCount` et `brinLabels`, prévus pour l’étape 3 : les suggestions d’étiquettes viennent de là, sans lire les archives.
- **Faire connaître le geste.** Sélectionner du texte ne vient pas à l’idée de lui-même. L’en-tête de chaque message porte un bouton « Retenir », visible au survol, au clavier et toujours sur écran tactile : il retient la sélection faite dans ce message ou, sans sélection, explique le geste et propose « Retenir tout le message ». Une astuce, au-dessus de la conversation, le dit une fois ; elle disparaît au premier brin retenu ou à « Compris » (`archivist.brins.hint` dans le stockage local). L’onglet « Brins » des archives est toujours là, avec 0, et son message vide explique comment faire.
- **Une réponse du relais** reconstruit le lecteur : une fenêtre de brin ouverte est remise dans la nouvelle page avec ce qui y était tapé.

Le plan d’origine :

Le lecteur est la page de l’archive, construite dans un shadow root ([library.ts](../src/views/library/library.ts), `openReader`). Chaque message y est un `<article id=…>`.

- **Retenir.** Sélectionner du texte dans un message fait apparaître un bouton « Retenir » près de la sélection, avec un raccourci clavier. La sélection se lit avec `root.getSelection()` (Chrome) ou `getComposedRanges`. Le passage est relevé sur le texte affiché de la section du message (`quoteOf`), la copie est le HTML sélectionné converti en Markdown (`htmlToMarkdown`). Le brin est enregistré tout de suite.
- **Compléter.** Une petite fenêtre ancrée à la sélection propose la note et les étiquettes, avec « Annuler ». Échap la ferme et rend le focus au texte. Les étiquettes déjà utilisées sont proposées ; le nettoyage est celui des tags (« Contrainte » = « contrainte »).
- **Surligner.** L’API CSS Custom Highlight surligne sans modifier la page : la recherche du lecteur, son sommaire et le code des images lisent cette page et ne sont pas dérangés, et deux brins peuvent se chevaucher. À vérifier d’abord dans le shadow root ; sinon, entourer le passage de `<mark>`.
- **Repère en marge.** Un repère par message porteur de brins, avec leur nombre. Un clic les liste ; chacun se modifie ou se supprime. Le repère se commande au clavier, porte un nom accessible et ne dépend pas de la couleur.
- **États.** Un brin `moved` est surligné à sa nouvelle place. Un brin `changed` ou `missing` apparaît dans la liste du repère (ou en fin de conversation) avec sa copie et la mention « source modifiée ».

Risque à mesurer : `findQuote` compare avec `message.text`, alors que la sélection est relevée sur le texte affiché. Les espaces ne comptent pas, mais un rendu particulier (formules, code) pourrait différer. Tester sur les fixtures des trois sites.

## Étape 3 — Retrouver les brins d’un dossier

**Fait** dans [brin-list.ts](../src/views/library/brin-list.ts), testé par [brins-view.test.mjs](../tests/unit/brins-view.test.mjs). Deux onglets, « Conversations » et « Brins », sous l’en-tête du dossier ; ils n’apparaissent qu’une fois qu’une archive porte des brins. La vue suit le dossier et le tag affichés (adresse `?view=brins&label=…`), seules les archives dont le résumé compte des brins sont lues. Les étiquettes en haut filtrent, chacune dans sa première orthographe, comme les tags. La recherche de la page cherche dans les brins quand l’onglet est ouvert. Ouvrir un brin passe par `?key=…&brin=…` : le lecteur s’ouvre et le passage clignote. Un brin dont le passage a changé le dit.

Le plan d’origine :

Une vue « Brins » dans la page Archives, limitée au dossier affiché (le dossier sert de projet), filtrable par étiquette. Chaque brin montre sa copie, sa note, ses étiquettes et sa source (titre, logo du site, date). Un clic ouvre le lecteur sur le message (`openReader(key, "", messageId)`) et fait clignoter le passage. Ensuite, la recherche de la page trouve aussi les notes et les étiquettes.

Pour ne pas lire toutes les archives à chaque affichage, le résumé (`ArchiveSummary`) gagnera le nombre de brins, et les étiquettes en usage.

## Étape 4 — Insérer un brin dans le relais

**Fait** dans [brin-picker.ts](../src/views/library/brin-picker.ts), testé par [brins-relay.test.mjs](../tests/unit/brins-relay.test.mjs). Le bouton n’apparaît qu’une fois un premier brin retenu. Le panneau cherche d’abord dans le dossier de l’archive (ou celui choisi sur la page de première question) ; une pastille passe à tous les dossiers. Chaque choix montre la copie mise en forme (les liens n’y sont que du texte, pour ne pas quitter la page), la note et la source. Le brin s’insère au curseur, ou à la place de la sélection, comme un paragraphe à part, suivi d’une ligne vide pour continuer à écrire. La date de la source est celle où le brin a été retenu.

Le plan d’origine :

Un bouton « Insérer un brin » à côté du champ de « Répondre » et de « Nouvelle conversation ». Il ouvre une liste avec recherche, limitée au dossier courant, et un aperçu. Le brin s’insère là où se trouve le curseur :

```
> L’offre gratuite limite à 100 Go par mois.
Note : largement assez, on est à 5 Go.
(Source : « Choix de l’hébergeur », ChatGPT, 3 déc. 2026)
```

L’envoi reste manuel. C’est le premier parcours d’essai de la doc produit (retenir dans une archive Claude, insérer dans une question à Gemini), sans nouvelle intégration de site.

## Étape 5 — Format IA d’un dossier, folio d’un dossier

- **Format IA d’un dossier ou d’un tag.** [ai-exporter.ts](../src/views/export/ai-exporter.ts) produit une conversation ; les réunir sous un en-tête commun, avec un aperçu et l’estimation en tokens.
- **Folio du dossier.** Un aperçu des brins regroupés par étiquette, chacun avec sa case à cocher, et l’estimation en tokens. Trois sorties : « Copier » (Format IA), « Enregistrer (.md) », « Nouvelle conversation avec ce folio », qui ouvre la page de première question avec le folio comme brouillon. Cette dernière règle aussi « reprendre une conversation sur un autre site ».

```
<folio titre="Site vitrine" date="2026-12-18">
<brin étiquettes="contrainte" source="ChatGPT · Choix de l’hébergeur · message 12">
<citation>L’offre gratuite limite à 100 Go par mois.</citation>
<note>Largement assez : on est à 5 Go.</note>
</brin>
</folio>
```

**Fait** dans [folio-exporter.ts](../src/views/export/folio-exporter.ts), `exportManyForAi` d’[ai-exporter.ts](../src/views/export/ai-exporter.ts) et [gather-dialog.ts](../src/views/library/gather-dialog.ts), testé par [folio.test.mjs](../tests/unit/folio.test.mjs). Écarts au plan :

- **Deux boutons, une fenêtre.** « Format IA » est avec les exports : dans l’en-tête du dossier (ou de « Sans dossier »), à côté de « Exporter le dossier (ZIP) », sur la ligne du tag quand aucun dossier n’est choisi, et avec les boutons au-dessus de la liste (« Tout mettre à jour »…) pour « Toutes les archives ». Jamais deux à la fois. Il prend les conversations du dossier et du tag, ou celles que la recherche trouve. « Composer un folio » est à droite de la recherche, sous l’onglet « Brins », et prend les brins affichés (étiquette et recherche comprises). Une même fenêtre pour les deux : cases à cocher, aperçu exact du texte (coupé à 30 000 caractères, le texte entier part quand même), estimation en tokens, « Copier », « Enregistrer », « Nouvelle conversation ».
- **Deux formats de folio** : « Pour une IA » (balisé, ci-dessus, avec un en-tête YAML et une phrase qui dit que les citations sont des passages retenus et les notes celles de l’utilisateur) et « Lisible » (Markdown : `#` titre, `##` par étiquette, citations en `>`, note, source). Le titre se change ; par défaut l’étiquette filtrée, sinon le dossier ou le tag, sinon « Folio ».
- **Sections par première étiquette**, dans l’ordre où elles apparaissent (la liste montre les plus récents d’abord), « Sans étiquette » à la fin. Les autres étiquettes restent sur chaque brin.
- **Numéro de message** : `BrinRow` porte `messageNumber`, calculé d’après le message où le passage est retrouvé ; absent si le passage n’y est plus.
- **Nouvelle conversation** : le texte attend sous une ligne vide où se place le curseur, pour la question. Cette ligne nomme aussi la conversation en cours dans la liste, jusqu’à son archivage.
- **Format IA de plusieurs conversations** : un en-tête (`dossier:`, `tag:` ou `archives:`, nombre, date), puis chaque conversation dans `<conversation titre=… plateforme=… url=… créée=… mise_à_jour=… tags=…>`. Le Format IA d’une seule conversation ne change pas. Reprendre une conversation sur un autre site a ensuite eu son bouton dans le lecteur, « Reprendre ailleurs » : la même page de première question, sur un autre site que le sien, avec une phrase d’introduction en première ligne, le curseur à sa fin.

Ce premier folio n’est pas enregistré : il est calculé à partir des brins affichés. Les folios enregistrés (ordre choisi, texte libre, plusieurs dossiers) viendront ensuite, dans un `folios.json` qui voyagera comme `folders.json` (même fusion, même synchro).

## Folios gardés

**Fait** dans [folios.ts](../src/data/folios.ts) (modèle, fusion, `folios.json`), [folio-view.ts](../src/views/library/folio-view.ts) (onglet et page) et `keptFolioForAi` / `keptFolioMarkdown` d’[folio-exporter.ts](../src/views/export/folio-exporter.ts), testé par [folios.test.mjs](../tests/unit/folios.test.mjs). Format du fichier : [schéma](schema.md#folios-gardés).

- **Garder.** « Garder ce folio » dans la fenêtre « Composer un folio » : les brins cochés, dans l’ordre de l’aperçu, chaque section précédée de son titre en texte (« ## contrainte »), pour que le folio gardé se lise comme l’aperçu. « + Nouveau folio » dans l’onglet en crée un vide.
- **Un troisième onglet, « Folios ».** Il ne suit ni le dossier ni le tag : un folio réunit des brins de partout. Adresse `?view=folios`, et `&folio=…` pour la page d’un folio.
- **La page d’un folio.** Le titre se change sur place ; chaque élément a ↑, ↓ et « Retirer » ; « + Texte » ajoute un texte (enregistré en tapant), « + Brins » ouvre une recherche dans tous les brins pas encore dans le folio. En haut, le format (« Pour une IA » ou « Lisible », retenu d’une fois sur l’autre), « Copier », « Exporter (.md) », « Nouvelle conversation », « Supprimer ».
- **Des références, pas des copies.** Un brin modifié se montre modifié dans ses folios ; supprimé, le folio dit « Ce brin n’existe plus » et le laisse hors du texte, jusqu’à ce qu’on le retire.
- **Synchro.** `folios.json` passe par le même chemin que `folders.json` ([list-file.ts](../src/sync/list-file.ts), désormais commun aux deux) : base centrale et dossier de sauvegarde. Il n’entre pas dans les ZIP : un folio cite des brins de plusieurs archives.
- **Format pour une IA.** Sans sections : les éléments dans l’ordre, les textes entre `<texte>` et `</texte>`.

## Étape 6 — Brins dans les exports

Les brins entrent dans l’export Markdown (une section en fin de conversation) et dans le ZIP, qui les porte déjà par `conversation.json`. L’export HTML autonome viendra plus tard : [reader.ts](../src/views/export/reader.ts) doit y rester autonome, sans imports.

**Fait** dans [brins-export.ts](../src/views/export/brins-export.ts), testé par [brins.test.mjs](../tests/unit/brins.test.mjs). Écarts au plan :

- **HTML aussi, sans attendre** : la page exportée (fichier HTML, `conversation.html` du ZIP et des dossiers de copie) a une section « Brins (n) » après les messages, dépliée. Rien n’est ajouté à [reader.ts](../src/views/export/reader.ts) : c’est du HTML fixe, avec pour chaque brin un lien vers son message (`#id`). Les passages ne sont pas surlignés dans la conversation de la page exportée.
- **Le lecteur de l’extension retire cette section** : il construit sa page avec le même `offlineHtml` et surligne déjà les brins dans la conversation.
- **Ordre** : celui de la conversation (numéro du message, puis position du passage), les brins dont le passage a changé à la fin, avec la mention « le passage a changé depuis ».
- **Markdown** : `## Brins` après les messages ; la copie mise en forme en citation, la note, puis « — Message n · #étiquettes · retenu le AAAA-MM-JJ ».
- **JSON et ZIP** : `conversation.json` portait déjà les brins, suppressions comprises (elles servent à la fusion quand on réimporte le ZIP).

## Plus tard

Relations entre brins (remplace, contredit, précise, répond à), champs donnés à une étiquette, surcouche dans les sites, propositions automatiques de brins.
