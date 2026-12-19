# Préparer les sources d’une page de documentation

## Le besoin à l’origine du produit

Le créateur de Brinfolio a utilisé une ancienne version pour extraire localement ses conversations brutes, puis les a données à Codex pour rédiger une documentation destinée à la base de connaissances de son entreprise. La relecture humaine est prévue. Le travail coûteux identifié en amont est de choisir, dans des centaines de conversations parfois très longues, les passages pertinents et d’expliquer à Codex ce qu’il doit en tirer. Une conversation ancienne peut contenir à la fois une règle périmée et une justification toujours utile.

Cet usage tient avec un seul fournisseur. Le bénéfice recherché est de publier une page fiable dont un collègue pourra se servir sans avoir participé à l’échange. Conserver la conversation brute en local et transmettre uniquement les sources sélectionnées permet aussi de choisir l’outil de rédaction.

## Ce que permet la copie de travail du 19 décembre 2026

| Objet | Geste dans Brinfolio | Usage pour la rédaction |
|---|---|---|
| **Brin** | Depuis le lecteur d’archives, retenir un passage ou un message entier. Le brin conserve sa copie Markdown, son ancrage au message, une note et des étiquettes libres. La vue Brins permet de rechercher, filtrer et revenir au passage. Le relais peut insérer le brin dans un brouillon avec sa note et sa source. | Retenir les deux extraits qui renseignent la même règle. Si un message change ou disparaît, la copie du passage reste lisible. Cet état décrit la source ; juger si la règle s’applique encore demande un arbitrage. [Repérage et conservation](../../src/data/brins.ts) · [Parcours du lecteur et des exports](../brins.md) |
| **Fil** | Formuler un énoncé dans ses mots, l’associer à un dossier, lui donner un statut et lui rattacher des brins. Le contexte du dossier distingue « Validé » et « À vérifier ». « Proposé », « Remplacé » et « Abandonné » en sont exclus. | Consigner « la synchronisation se déclenche automatiquement sous telle condition » et conserver les passages qui l’appuient. La personne choisit le statut. Relations explicites de remplacement ou de contradiction et revue automatique figurent au plan. [Modèle](../../src/data/fils.ts) · [Export du contexte](../../src/views/export/fil-exporter.ts) · [Étapes des fils](../fils.md) |
| **Folio** | Composer un folio depuis les brins affichés ou garder une composition nommée. Un folio gardé ordonne des références à des brins, y compris de plusieurs dossiers, et du texte libre. Les sorties comprennent la copie, le fichier Markdown lisible ou balisé pour une IA, et l’ouverture d’un brouillon de conversation. | Mettre la mission de Codex en tête, puis les citations à utiliser, avec les réserves du rédacteur. Une modification du brin se reflète dans le folio gardé ; un fichier déjà transmis représente son contenu au moment de l’export. Le contexte de fils du dossier a sa propre commande. [Édition des folios](../../src/views/library/folio-view.ts) · [Formats de sortie](../../src/views/export/folio-exporter.ts) |

Deux points de départ sont donc utilisables selon le degré de préparation : le « Format IA » de conversations entières pour l’export brut, ou un folio composé manuellement pour une mission ciblée. Le choix du corpus en fonction de la page, l’identification des contradictions et le suivi de ce qui a été remis à chaque destinataire restent des évolutions proposées.

**Vérification du 19 décembre.** Sur 31 tests ciblant les brins, fils et folios, 24 réussissent. Sept tests d’interface échouent à l’ouverture de la liste des archives, où `listRender` est lu avant son initialisation. La validation de bout en bout des vues Brins et Folios sur cette copie reste donc partielle.

## Premier essai multisource proposé

1. **Partir du document à mettre à jour.** Choisir une page d’un dossier Markdown existant, préciser son public et formuler la mission, par exemple « Documenter la synchronisation des archives entre navigateurs ». Cela donne un critère concret pour sélectionner les informations.
2. **Rapprocher la page et les archives.** Pour chaque point à documenter, proposer des passages avec leur source, leur date et du contexte autour de la citation. Pouvoir conserver un brin, écarter un résultat ou élargir le passage. Le rédacteur doit pouvoir retrouver un élément utile dans une conversation qu’il n’aurait pas sélectionnée en bloc.
3. **Arbitrer ce qui fait foi.** Exemple fictif : un ancien échange décrit une synchronisation manuelle, un autre propose de l’automatiser, et la page parle des deux. Présenter les passages ensemble. Le rédacteur peut établir un fil validé pour le comportement confirmé, garder une exception, ou laisser une question à vérifier. La date seule ne suffit pas à transformer une proposition en fonctionnalité livrée.
4. **Préparer et réutiliser le dossier de rédaction.** Fournir à Codex la page cible, la consigne, les extraits retenus, les arbitrages et les points ouverts. Le rédacteur relit le brouillon avant publication. Lors d’une deuxième mise à jour, présenter les nouveaux éléments depuis la dernière transmission et les décisions susceptibles d’affecter la page.

Ce premier essai élargit Brinfolio au-delà des assistants avec une seule source supplémentaire, la documentation que l’équipe entretient déjà. L’intérêt d’un ticket, d’un compte rendu ou d’une nouvelle intégration se mesure ensuite par la question qu’il permet de trancher. Préserver une entrée par fichier ou texte collé permettrait aussi de servir des personnes qui travaillent dans un éditeur, un outil métier ou avec des agents si leur usage du chat web diminue.

## Publication et contextes distribués

Un premier connecteur envisagé relierait un dossier Brinfolio à une base Notion existante. Pour une décision, choisir les colonnes, prévisualiser le contenu transmis et conserver la référence à la ligne créée. Lors d’une révision, proposer sa mise à jour, montrer une modification faite par un collègue et laisser le rédacteur arbitrer. Tester dix créations puis deux révisions : vérifier les doublons, les modifications concurrentes et l’accès effectif aux sources. La destination prioritaire dépend de l’outil réellement utilisé par l’équipe pilote.

Le même projet peut alimenter une page pour un client, un folio pour un agent de développement et des cas de test pour un autre agent. La piste à évaluer consiste à mémoriser la version transmise à chacun et les fils cités pour signaler précisément les destinataires concernés par un changement. Une archive complète peut rester locale alors qu’une procédure sélectionnée circule dans l’entreprise.

## Décider si le besoin dépasse le cas personnel

Le premier public à rencontrer est la personne qui entretient une documentation vivante : responsable support, référent technique, consultant ou chef de projet. Commencer par « Montre-moi la dernière procédure que tu as tirée d’une conversation ». Si l’équipe fait occasionnellement un copier-coller en quelques minutes, ce parcours a peu de valeur pour elle. Les offres voisines illustrent des usages commerciaux de l’annotation et de la conversion d’échanges en documentation ; elles ne mesurent ni la fréquence de ce besoin précis ni la disposition à payer pour Brinfolio. [Guru et Slack](https://www.getguru.com/integrations/slack) · [Readwise](https://readwise.io/pricing/) · [Fabric](https://fabric.so/pricing-and-plans-for-individuals)

Reconstituer cinq couples conversation/document dans l’entreprise d’origine. Relever les passages écartés, reformulés ou vérifiés et identifier qui utilise ensuite la page. Observer ensuite trois équipes extérieures sur une tâche réelle, avec leur méthode habituelle comme référence : export brut, consigne à Codex ou à leur assistant, relecture, publication. Mesurer le temps de préparation des sources, les informations périmées encore présentes après rédaction et les retours au passage original. Refaire l’essai sur une seconde transmission du même projet pour évaluer la valeur des arbitrages conservés.

Le signal commercial attendu est une page effectivement réutilisée par un collègue, suivie d’une deuxième demande et d’un engagement à payer pour un pilote. Le prix de 29 € reste une hypothèse historique. Ces essais doivent éclairer le choix entre assistance à la sélection, connecteur de publication, nouveau fournisseur ou mobile.
