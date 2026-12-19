# Des passages retenus à la connaissance multisource

**Direction proposée.** Les conversations IA sont la première source prise en charge par Brinfolio. La même question se pose quand une équipe consulte une procédure, un ticket ou une étude : « Que tenons-nous pour valable aujourd’hui, dans quelles conditions, et sur quelles sources pouvons-nous nous appuyer ? » La promesse à tester est de retrouver ce qui fait encore foi dans un projet, sources à l’appui.

## Entrées, transformation et sorties

| Étape | Fonction dans le pipeline | Périmètre |
|---|---|---|
| Entrée (IN) | Recueillir le contenu, sa provenance et un repère pour rouvrir le passage exact. | Aujourd’hui, conversations ChatGPT, Claude et Gemini. Première extension envisagée : un dossier Markdown. |
| Transformation | Retenir les passages comme **brins**, exprimer dans un **fil** ce qui est établi ou à vérifier, et préparer une sélection pour une mission. | Ces gestes restent facultatifs. Une archive peut sortir brute ; l’utilisateur peut aussi composer directement un **folio** à partir de brins et de texte libre. |
| Sortie (OUT) | Choisir le destinataire, la portée et le format du contenu. | Aujourd’hui, copie, exports et brouillon dans le relais. Un folio Markdown peut déjà être remis à Codex ou déposé dans une base documentaire. La publication directe dans Notion ou dans l’outil documentaire de l’entreprise est une piste de connecteur. |

Une entrée peut alimenter plusieurs sorties et une sortie peut réunir plusieurs entrées. Le rôle dépend de l’usage : Claude peut fournir la conversation source le matin et recevoir le lendemain un contexte préparé à partir d’autres sources. De même, une page documentaire publiée peut devenir l’entrée d’une révision ultérieure.

Dans une [consultation de plusieurs modèles](consultations.md), le même folio servirait de point de départ à plusieurs conversations. Les réponses deviendraient de nouvelles sources. L’auteur pourrait reprendre une recommandation, conserver une objection et expliquer son choix dans un fil avant de préparer la prochaine version du document.

**Exemple en équipe support.** Une conversation résout un incident. Le rédacteur en garde la copie locale, retient deux brins et consigne dans un fil la condition d’application de la solution. Codex reçoit un folio détaillé pour préparer le brouillon. La base documentaire de l’équipe reçoit après relecture une procédure courte. Un agent de test peut recevoir les cas limites. Chaque destinataire reçoit la sélection utile à son travail. Lors d’une deuxième publication, le connecteur envisagé retrouverait la page cible et les changements à relire. [Préparation et publication d’une page](preparation-documentaire.md)

**Principe de généralisation.** Une nouvelle entrée doit pouvoir fournir des passages traçables ; une nouvelle sortie doit pouvoir présenter ou publier une sélection dans le format de son destinataire. Ce découplage permet par exemple de réutiliser la sortie Markdown d’abord avec des conversations, puis avec des entretiens pour une synthèse utilisateur ou des annotations de lecture pour un cours. Le critère de réussite est de changer de source ou de destinataire en conservant les citations et les arbitrages déjà faits.

## Ce que Readwise peut nous apprendre

| Pratique documentée chez Readwise | Piste pour Brinfolio |
|---|---|
| Reader permet de surligner et d’annoter au moment de lire des articles, newsletters, EPUB, PDF ou vidéos. [Présentation de Reader](https://docs.readwise.io/reader) | Garder le geste « Retenir » quelle que soit la source. Une sélection suffit pour créer un brin ; la personne peut y ajouter son interprétation plus tard. |
| Les revues quotidiennes et thématiques font resurgir des extraits ; Readwise propose aussi des regroupements thématiques automatiques. [Revues des annotations](https://docs.readwise.io/highlights/docs/faqs/reviewing-highlights) | Proposer une **revue de projet** au moment d’une tâche réelle. Lorsqu’une procédure doit être republiée, montrer les nouveaux passages qui concernent ses règles et les points qui méritent un arbitrage. |
| Reader permet d’exporter les passages annotés en Markdown et de les synchroniser vers des outils tels que Notion ou Obsidian. [Exports de Reader](https://docs.readwise.io/reader/docs/faqs/exporting) | Envisager l’import d’un export Readwise pour les personnes qui ont déjà une collection. Préserver la citation, le titre, la note et les références disponibles, pour pouvoir ensuite rattacher plusieurs brins à un fil. |

## Exemple de revue de projet

Une ancienne procédure décrit une manipulation standard. Un ticket rapporte un échec sur les installations antérieures à la version 4. Une conversation IA suggère une explication. La personne retient trois **brins** : une instruction, une observation et une hypothèse. Pour retrouver les originaux, un brin multisource aurait besoin d’un ancrage adapté au support : message archivé, fichier et section Markdown, page d’un PDF ou commentaire de ticket.

Le **fil** exprime la conclusion que la personne peut défendre : « Sur les installations antérieures à la version 4, vérifier ce prérequis. » Elle indique la portée de l’observation et garde l’explication de l’IA à vérifier. Les mêmes passages alimentent deux **folios**, une procédure courte pour le support et un dossier d’investigation pour le développement. Le folio gardé actuel assemble déjà des références à des brins et du texte libre ; le contexte du dossier permet aussi de transmettre les fils selon leur statut. [Fonctions actuelles](preparation-documentaire.md)

Une nouvelle version du logiciel pourrait lever l’exception. La revue proposée présenterait le nouveau passage, le fil concerné, les anciens éléments de preuve et les livrables susceptibles de demander une révision. La personne tranche puis choisit lesquels mettre à jour. C’est à cette deuxième utilisation qu’on peut mesurer la valeur d’un arbitrage conservé.

## Domaines à explorer

| Public | Sources envisagées | Travail rendu possible |
|---|---|---|
| Documentation technique et support | Conversations, procédures Markdown et, ensuite, tickets résolus | Publier une procédure applicable et conserver les exceptions nécessaires. Cible du premier essai, issue du besoin vécu dans l’entreprise. |
| Recherche utilisateur et conseil | Entretiens, comptes rendus, retours clients | Étayer une recommandation avec des verbatims, distinguer un cas isolé d’un constat répété et retrouver un contre-exemple. |
| Apprentissage et veille | Livres, articles, PDF, annotations de lecture | Confronter deux auteurs, formuler sa propre compréhension et reprendre les passages dans un cours ou un article. Un import Readwise serait pertinent pour ce public. |

## Première expérience

Ajouter **un dossier Markdown** aux archives de conversations et proposer une seule action : **« Préparer la mise à jour de cette page »**. Sur une page déjà maintenue par l’équipe, retrouver les passages pertinents du dossier et des conversations, afficher leur provenance, faire confirmer les conclusions, puis préparer le folio pour Codex. L’auteur garde la relecture du document final.

Comparer ce parcours à l’export brut sur deux mises à jour successives. Relever le temps de préparation, une contrainte oubliée retrouvée, une information périmée écartée, et les arbitrages réellement repris à la deuxième mise à jour. Choisir la prochaine source selon ce qui manque : un ticket pour vérifier la livraison d’une correction, un PDF pour consulter un résultat publié, un export Readwise pour reprendre des annotations existantes. Ces imports et la revue multisource restent des propositions. [Protocole documentaire](preparation-documentaire.md) · [Essai d’annotation locale](annotation-locale.md)
