# Vision et modèle de connaissance

Une IA propose trois solutions. La personne en retient une et note avec ses mots « Pour le pilote, je privilégie l’option que l’équipe sait déjà maintenir. Je réexaminerai ce choix si le volume double. » Six semaines plus tard, elle peut expliquer son choix, vérifier si la condition tient toujours et adapter son raisonnement à un autre projet.

Le même geste sert hors d’un projet. Une personne qui apprend une langue retient une explication de grammaire et note l’exemple qui l’a éclairée. Une autre garde une formule, un extrait de code ou une citation pour un article. Rien de tout cela n’est une décision. Le produit ne présume donc pas de la nature de ce qu’on retient.

Le classement automatique peut repérer un passage et en conserver la source. L’appropriation intervient quand la personne donne un sens à ce passage dans son propre travail. Elle peut le reformuler, le rapprocher d’une expérience ou consigner un désaccord, au moment de la lecture ou plus tard, quand elle s’en sert. Sa formulation reste attachée au passage original et peut évoluer avec ce qu’elle apprend.

## Vocabulaire

| Français | Anglais | Sens |
|---|---|---|
| brin | strand | Un passage retenu d’une conversation, avec sa source. L’unité de base. |
| fil | (à choisir) | Ce que la personne tient pour établi, dans ses mots, avec un statut et les brins qui l’appuient. L’unité de connaissance. |
| folio | folio | Une composition destinée à un lecteur ou à un agent. Le folio gardé réunit actuellement des références à des brins et du texte libre. Les fils du projet se transmettent aussi via « Contexte du dossier ». |
| Retenir | Keep | Le geste qui crée un brin. |
| étiquette | label | Un mot libre posé sur un brin, comme « contrainte » ou « à revoir ». |

Une conversation s’appelle toujours « conversation », jamais « fil » : ce mot est réservé à la connaissance consolidée à partir de plusieurs brins, comme un fil est fait de brins tordus ensemble.

Une [consultation](consultations.md) regrouperait plusieurs conversations autour d’une même question. Chaque envoi à un ou plusieurs modèles constituerait un **tour**. La personne pourrait confronter les réponses puis étayer un seul fil avec des brins provenant de plusieurs modèles.

Le nom du produit se lit ainsi : on retient des brins, Brinfolio les rassemble en folios. En anglais, « brin » ne se traduit pas dans l’interface ; son origine se raconte une fois : *brin is French for strand*. [Identité](identite.md)

## De l’information à la connaissance

La conversation archivée est de l’information : linéaire, chronologique, écrite surtout par l’IA. La connaissance se construit par couches. Chaque couche est facultative et s’ajoute quand elle sert. Un brin seul est déjà utile.

**La preuve et la connaissance sont deux choses.** Un brin dit « voilà ce qui a été dit, et où ». Un fil dit « voilà ce que je tiens pour établi ». La même idée retenue dans cinq conversations donne cinq brins, mais un seul fil, appuyé par les cinq. Un fil peut changer de statut, en remplacer un autre ; ses brins, eux, restent ce qui a été dit.

| Couche | Geste | Exemple | Ce qu’on gagne |
|---|---|---|---|
| 1. Brin | Sélectionner, « Retenir » | « L’offre gratuite de l’hébergeur A limite à 100 Go par mois » | Ce qui compte est séparé du reste, avec une copie exacte et sa source. Un tableau garde ses cellules, une image sa référence au fichier. |
| 2. Note | Écrire avec ses mots | « Largement assez : on est à 5 Go » | L’appropriation : le passage est relié à sa propre situation. |
| 3. Étiquette | En poser une, libre | `contrainte` | Un classement qui naît de l’usage, pas d’une liste imposée. |
| 4. Fil | « En faire un fil », ou rattacher le brin à un fil | « On héberge sur l’offre gratuite de A : 100 Go suffisent » · validé · 2 brins | La connaissance a son propre objet : un énoncé, un statut, ses preuves, d’une ou plusieurs conversations. |
| 5. Relation | Relier deux fils | Un mois plus tard : « La limite de A est passée à 30 Go, on passe à l’offre Pro ». Ce fil **remplace** le premier. | La connaissance devient un réseau : un fil en précise, en contredit ou en remplace un autre, ou répond à une question. |
| 6. Champs | Donner des champs à une étiquette | `contrainte` reçoit « valeur » et « vérifiée le » | L’étiquette devient un type, avec un tableau filtrable. |
| 7. Folio | Réunir des fils et des brins pour un lecteur | Contexte du projet pour une IA, fiche de reprise, tableau des contraintes | Une connaissance réutilisée dans un livrable : la preuve que c’en était une. |

Quatre principes en découlent :

- **On ne structure jamais avant d’enregistrer.** Retenir ne demande aucun choix. Note, étiquettes, fils, relations et champs viennent quand ils servent.
- **Les types ne sont pas fixés à l’avance.** « Décision », « exigence », « hypothèse », « piste écartée » ou « question ouverte » sont des étiquettes parmi d’autres. Une étiquette devient un type quand la personne lui donne des champs.
- **Ce sur quoi le logiciel agit est fixé.** Les statuts d’un fil (proposé, validé, à vérifier, remplacé, abandonné) et les sortes de relations le sont : c’est d’eux que dépend ce qui entre dans le contexte d’un projet.
- **Les relations portent l’évolution.** « Remplace », « contredit », « précise » et « répond à » suffisent pour savoir quelle option a été retenue, quand et pourquoi.

## Contrôler la connaissance

1. **La personne décide de ce qui est établi.** Rien n’est validé sans elle, même proposé par une IA.
2. **Elle voit d’où ça vient.** Un fil montre ses brins, un brin montre les fils qu’il appuie, un clic mène au passage.
3. **Elle voit ce qui a vieilli.** Un fil dont un brin a changé, un fil contredit ou sans source passent dans une file « À revoir ».
4. **Les données sont à elle.** Les fils se lisent ailleurs : un export en fichiers Markdown, un par fil, avec des liens entre eux.

**La connaissance revient dans les conversations.** Le contexte d’un dossier est un folio toujours à jour : ses fils validés et à vérifier, sans ceux qui sont remplacés ou abandonnés. Un clic le donne à une nouvelle conversation. La boucle se ferme : converser, retenir, consolider, réinjecter. [Plan des fils](../fils.md)

**Exemple.** Trois contraintes retenues dans Claude, un tableau comparatif issu de ChatGPT et une capture annotée dans Gemini alimentent un folio « proposition client ». Les mêmes brins figurent dans le folio « cahier des charges technique ». La personne garde un seul endroit où vérifier le passage cité et deux documents conçus pour des lecteurs différents. Chaque folio peut citer le même brin avec son propre commentaire.

**L’Analyste est proposé d’emblée et se désactive en un geste.** Les [règles de visibilité, de contexte et de distillation](analyste.md) s’appliquent aux conversations individuelles et aux consultations. La personne peut comparer les réponses, retenir ses brins et composer son folio entièrement à la main. Si elle souhaite être conseillée avant de choisir, l’Analyste lui indique un passage utile, une réserve ou une question à poser. Si elle préfère déléguer le premier tri, il prépare une sélection de brins pour son objectif. Ces deux aides fonctionnent séparément ou ensemble, y compris avec une seule conversation. La personne décide de ce qu’elle garde, de ce qu’elle tient pour établi et de ce qu’elle transmet. [Conseil et présélection](composition-et-evaluation.md#deux-aides-facultatives)

Le [dialogue avec l’Analyste](composition-et-evaluation.md#dialoguer-avec-lanalyste) permet de questionner une réponse, de retrouver une objection antérieure et de préparer une action. La mémoire distingue les échanges de travail, les décisions explicitement confirmées et les fils du projet. Une discussion avec l’Analyste peut rester privée à la consultation. Pour réutiliser une conclusion à l’échelle du projet, la personne choisit sa formulation, ses sources et son statut dans un fil.

## Alimenter la base pendant la conversation

Deux modes complémentaires sont au cœur de la direction produit. Ils produisent les mêmes brins, utilisables dans les mêmes folios et exports.

**Classement automatique proposé.** Quand la présélection après chaque réponse est active, l’Analyste dépose les extraits dans « À examiner » avec leur source, une justification et une étiquette suggérée. « Le fichier doit pouvoir se lire hors ligne » peut ainsi être proposé comme `exigence`. Un choix attribué à l’utilisateur renvoie au message où il l’a exprimé. La personne peut retenir le passage tel quel, corriger la sélection ou l’écarter. Les propositions restent séparées des brins retenus et du contexte transmis. [Essai d’annotation locale](annotation-locale.md)

**Retenir dans la conversation.** Sur ChatGPT, Claude ou Gemini, sélectionner du texte ou utiliser l’action associée à un tableau, une image ou un bloc de code, puis « Retenir ». Le brin et sa source sont enregistrés immédiatement dans le projet courant. Une confirmation discrète indique la destination, permet d’ajouter une note ou une étiquette, d’annuler ou de changer de projet. La personne poursuit sa conversation sans formulaire ni seconde séance de tri.

**Quand les deux se croisent.** Si le passage a déjà été proposé, le geste manuel précise le brin existant. Une correction d’étiquette, de formulation ou de destination est conservée lors des analyses suivantes. Une nouvelle analyse respecte également les brins écartés par l’utilisateur.

### Le lecteur d’abord, la surcouche ensuite

La première version se construit dans le lecteur des archives, qui est la page de l’extension : aucun sélecteur propre aux sites à maintenir. Le relais y a déjà sa zone de saisie (« Répondre », « Nouvelle conversation ») : retenir un brin dans une archive Claude et l’insérer dans une question à Gemini se fait sans nouvelle intégration. La surcouche dans les sites vient ensuite, avec le même modèle de brin. [Plan de mise en œuvre](../brins.md)

### La surcouche comme point d’entrée quotidien

À terme, le point d’entrée principal proposé est la conversation en cours. C’est en lisant une réponse que la personne sait pourquoi un passage compte. Les commandes accessibles sur sélection ou au clavier lui permettent de le retenir pour le projet. Un clic sur le repère d’un brin proposé automatiquement ouvre le passage source et permet de corriger son étiquette directement dans la conversation.

Près de la zone de saisie, la commande **Insérer depuis le projet** retrouve un brin issu d’une autre conversation. La personne prévisualise la copie exacte, sa note éventuelle et sa source, puis l’insère à l’endroit voulu dans son brouillon. Elle peut encore le modifier et choisit elle-même quand l’envoyer.

La bibliothèque sert aux tâches qui demandent du recul : comparer plusieurs sources, organiser les brins et composer un folio. Si une mise à jour de ChatGPT, Claude ou Gemini rend la surcouche temporairement indisponible, la bibliothèque doit toujours donner accès aux brins et aux passages archivés.

### Repères et notes dans la conversation

Un repère indique **où** un brin a été retenu. La note explique **pourquoi** ce passage compte. Par exemple, à côté d’un tableau comparatif dans Gemini, une personne peut noter « Retenir la deuxième option pour le pilote » et retrouver ce brin dans le dossier du projet.

| Moment | Interaction proposée |
|---|---|
| Je lis une réponse | Sélectionner une phrase fait apparaître une petite commande « Retenir ». Pour une image, un tableau ou du code, la même action est accessible au bord du bloc. |
| J’ajoute une note | Écrire dans une fenêtre ancrée à la sélection, avec des étiquettes si on le souhaite. Le projet courant et le passage source sont déjà renseignés. Le focus revient dans la conversation. |
| Je reviens sur la conversation | Un repère en marge signale le message qui porte des brins. L’activer révèle les passages concernés et permet de relire, modifier ou supprimer chaque brin. Plusieurs brins du même message partagent un repère avec un compteur. |
| L’extension a proposé des brins | Un libellé distingue un brin proposé automatiquement d’un brin retenu par la personne. Elle peut masquer les repères automatiques, ou toute la surcouche, tout en conservant ses brins. |

Le repère doit rester utilisable au clavier, porter un nom accessible et être reconnaissable en thème clair ou sombre sans dépendre de sa couleur. La surcouche laisse accessibles les commandes du site pour copier une réponse, sélectionner son texte et écrire le message suivant. Les brins sont conservés par l’extension et restent disponibles dans l’archive avec leur passage source.

À la réouverture, le repère retrouve le passage, même si le site a recréé les éléments de la page. Si une réponse modifiée rend l’emplacement ambigu, le brin reste consultable par sa copie et la personne peut choisir un nouveau passage.

## Retenir, structurer, traiter, réassembler

1. **Retenir.** Le classement automatique propose des passages. Une personne peut aussi sélectionner un passage dans une conversation en cours ou dans le lecteur d’archives.
2. **Structurer progressivement.** Une étiquette `exigence` peut recevoir une priorité et un critère de validation. Un brin peut en remplacer un autre et garder la justification de ce changement. Les champs deviennent utiles au moment de s’en servir.
3. **Traiter plusieurs brins.** Réunir les brins étiquetés `exigence` d’un dossier, filtrer les priorités hautes et exporter les résultats en CSV ou JSON. Chaque ligne permet de remonter à sa source.
4. **Composer un folio selon le destinataire.** Préparer une note client, une fiche de reprise pour une autre IA ou un document technique. Montrer les brins inclus et permettre leur modification avant partage.

## Distribuer le contexte du projet à des agents

Quand une personne délègue une tâche, elle peut déjà avoir formulé les contraintes dans Gemini, retenu un choix dans Claude et validé un exemple dans ChatGPT. Un folio « contexte pour un agent » réunirait ces brins depuis le projet. La personne indique la mission et choisit les brins applicables, leurs notes, les sources utiles et les questions encore ouvertes. Elle peut conserver ce folio pour les prochaines missions du même type.

Un même projet peut ainsi alimenter plusieurs agents. Pour la lecture hors ligne, l’agent de développement reçoit le choix d’embarquer les images et la limite de taille retenue. L’agent de test reçoit le même critère de lecture hors ligne, un exemple d’image manquante et le résultat attendu. Si la limite de taille est encore discutée, elle apparaît parmi les brins étiquetés `question ouverte`.

Le folio peut déjà être gardé, copié ou enregistré en Markdown avec sa consigne et ses brins. Le contexte du dossier permet aussi d’exporter les fils validés et ceux à vérifier. La piste suivante est de suivre la version transmise à chaque agent et de retrouver les envois concernés quand un arbitrage évolue. [Cas de préparation documentaire](preparation-documentaire.md)

## Modifications et indépendance

L’archive peut évoluer après qu’un brin a été retenu. La règle est de conserver la copie citée et un identifiant stable. Si le texte source change, signaler la nouvelle version, présenter les différences et laisser la personne choisir la version utilisée. Un brin remplacé garde sa note et son historique. Une source devenue inaccessible reste identifiable dans l’archive.

Le test de portabilité se déroule hors de l’extension. Après export, une personne doit pouvoir lire ses brins et ses notes en Markdown, ouvrir ses images, traiter ses tableaux et suivre les relations entre folios, brins et messages grâce aux identifiants exportés en JSON. Une autre IA peut recevoir les seuls brins choisis. La personne garde la main sur ce qu’elle transmet.
