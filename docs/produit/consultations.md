# Une question, plusieurs modèles

**Proposition à tester.** Depuis « Nouvelle conversation » ou un folio, choisir **Comparer**, préparer une seule question et sélectionner les modèles à consulter. Brinfolio regroupe les échanges dans une **consultation**. L’utilisateur peut approfondir une réponse avec un seul modèle, puis revenir au groupe.

Deux maquettes présentent les trois premiers tours du même exemple à cinq modèles. Ouvrir les fichiers HTML dans un navigateur depuis le dépôt local. Les réponses sont fictives. Les sélections disparaissent au rechargement et aucun message ne part chez un fournisseur.

- **[Lecture continue dans les archives](consultation-lecteur.html)**. Chaque question garde sa bulle « Vous ». Deux réponses apparaissent ensemble sous la question, côte à côte sur ordinateur et l’une sous l’autre sur téléphone. Le premier modèle sert de référence. Le sélecteur au-dessus de la seconde réponse permet de la remplacer en gardant la première à sa place. Un aparté conserve le format d’une conversation ordinaire.
- **[Vue par question](consultation.html)**. Le sommaire ouvre un seul tour. L’aperçu permet de parcourir les cinq réponses puis d’en comparer deux ou trois.

Pour tester la lecture continue, choisir Gemini à droite de ChatGPT. Cliquer sur « Voir les 5 réponses » pour lire toutes les propositions dans une grille de deux ou trois colonnes. « Épingler » sur Claude revient à deux réponses avec Claude comme référence. Une troisième colonne est également disponible à partir de 1 200 px utiles. Sur téléphone, les réponses se suivent verticalement. Le choix reste propre à chaque question.

Retenir un passage avec le marque-page, puis cliquer sur « Répondre à Claude » et « Insérer un brin ». Le brouillon montre ses destinataires avant toute transmission. « ＋ Folio » ajoute directement la sélection à la composition. [Essayer le conseil, la présélection et l’export Markdown](composition-et-evaluation.md#essayer-la-maquette)

## Comparer par question

La consultation conserve une chronologie des questions. Chaque envoi crée un **tour** qui associe la question, le contexte joint et les réponses des seuls destinataires choisis. Chaque modèle poursuit sa propre conversation. On peut ainsi relire le premier tour côte à côte après dix relances individuelles.

| Tour | Question | Destinataires | Ce que chacun a reçu avant ce tour |
|---|---|---|---|
| 1 · Départ commun | Comment garder notre documentation à jour ? | Les cinq modèles | Nouvelles conversations, même extrait du folio « Documentation support ». |
| 2 · Aparté | Comment repérer une procédure obsolète ? | Claude seul | Sa conversation du tour 1. Les quatre autres ne reçoivent rien. |
| 3 · Retour au groupe | Quel essai peut-on mener en une semaine ? | Les cinq modèles | Claude a aussi vu le tour 2. Chacun a sa propre réponse au tour 1. |
| 4 · Nouveau départ possible | Quel essai privilégier avec deux rédacteurs ? | Trois modèles choisis | Trois nouvelles conversations, même question et même sélection de passages confirmée par l’auteur. |

**Même question ne garantit pas le même historique.** Dès la deuxième question commune, les réponses précédentes peuvent influencer chaque modèle différemment. Au tour 3, afficher « Historiques différents · Claude a reçu une relance supplémentaire ». La mention « Départ commun » décrit uniquement ce que Brinfolio a transmis dans des conversations neuves. Les réglages, outils, instructions et mémoires côté fournisseur peuvent différer.

Trois gestes couvrent les besoins sans imposer de choisir un mode au départ.

- **Relancer le groupe** poursuit les conversations existantes avec les modèles cochés. Chacun garde son historique. Un modèle ajouté en cours de route démarre sans les anciens messages. Proposer de lui joindre le contexte initial avec aperçu.
- **Approfondir avec Claude** prépare un message pour cette seule conversation. Le nom reste visible jusque sur le bouton d’envoi. Revenir au groupe exige une action explicite. Pour partager une idée issue de cet aparté, retenir un brin, puis l’insérer dans une nouvelle question commune.
- **Repartir du même contexte** ouvre des conversations neuves dans la consultation. Prévisualiser le texte exact commun, y compris les extraits choisis. Les échanges précédents restent consultables. Cette option sert aussi à tester une formulation sans exposer les réponses des autres modèles.

## Organiser la lecture

La question sélectionnée apparaît une fois au-dessus des réponses. Le sommaire rétractable énumère les tours avec le nombre de destinataires ou le nom du destinataire unique. L’ordre reste stable, quelle que soit la vitesse des réponses. « Voir la conversation » rejoint l’archive source et un retour rétablit le tour et la position de lecture.

| Vue | Usage | Comportement proposé |
|---|---|---|
| **Aperçu** | Parcourir quatre réponses ou plus | Une ligne par modèle avec son fournisseur, son état et le début du texte original. Accès direct à la lecture ou à la comparaison avec la référence. |
| **Comparer** | Examiner deux réponses en détail | La réponse de gauche reste en place. À droite, changer de modèle sans perdre sa position à gauche. Une troisième colonne est facultative si la largeur utile le permet. |
| **Lire** | Approfondir une réponse ou lire sur téléphone | Une réponse en pleine largeur avec un sélecteur de modèle. Revenir au comparatif conserve les choix précédents. |

**Seuils à tester dans la vue par question.** Réserver environ 400 px par réponse, après déduction des marges, des espaces entre colonnes et du sommaire. Pour deux ou trois participants, ouvrir la comparaison à deux. À partir de quatre, ouvrir l’aperçu. Sous 820 px utiles, basculer le comparatif en lecture simple. À partir de 1 240 px utiles, proposer une troisième colonne sur demande. Replier le sommaire en sélecteur sur petit écran. Éviter le défilement horizontal de la page, y compris avec du code ou des tableaux.

Le défilement de chaque réponse longue est indépendant. Synchroniser les tours suffit, car deux paragraphes à mi-hauteur traitent rarement du même point. Préserver la position par tour et par modèle. Une nouvelle réponse ne déplace ni le texte en cours de lecture ni la sélection.

**Essayer les réponses longues.** Dans le [lecteur](consultation-lecteur.html), cliquer sur « Essayer les réponses longues » dans l’en-tête. Le premier tour affiche cinq réponses de tailles différentes. Le réglage « Hauteur » s’applique à la question affichée. En mode Auto, viser 30 % de la hauteur de l’écran pour le texte dans la grille, 52 % pour deux ou trois colonnes et 35 % sur téléphone, avec des bornes pour les petits et grands écrans. « Compacte » privilégie le survol, « Grande » la comparaison détaillée et « Intégrale » laisse le texte déterminer la hauteur de la rangée.

Quand un texte dépasse la hauteur disponible, une jauge indique la position dans la réponse. « Lire en grand » ouvre la réponse au premier bloc visible. On peut en extraire un brin ou revenir à la grille avec Échap. Les autres réponses restent à leur place. Les réglages de cette maquette sont temporaires. Changer d’exemple recharge la page.

**Les colonnes visibles et les destinataires sont deux choix distincts.** Lire deux réponses sur cinq ne change jamais le groupe d’envoi. Le brouillon affiche les destinataires et l’action « Envoyer aux 5 modèles ». Sur un ancien tour, distinguer « Continuer les conversations actuelles » de « Repartir du même contexte ». Revoir une ancienne question ne rembobine pas le site du fournisseur.

## Conserver la provenance

| Objet | Information à conserver |
|---|---|
| Consultation | Titre, dossier éventuel, conversations rattachées, ordre des tours. Supprimer le regroupement laisse les archives et leurs brins intacts. |
| Participant | Fournisseur, modèle demandé, réglage choisi. Deux modèles du même fournisseur peuvent participer dans deux conversations distinctes. |
| Tour | Identifiant stable, date, question, copie du contexte effectivement joint, destinataires et type de départ. Conserver cette copie même si le folio évolue. |
| Envoi par participant | Référence à la conversation et aux messages de question et de réponse, modèle affiché par le site si vérifiable, état et éventuelles tentatives. Une réponse modifiée ou indisponible est signalée. |

Rattacher ultérieurement des archives existantes permettrait de les lire ensemble. Sans trace d’un envoi commun, les présenter comme des échanges indépendants. Aligner les messages par leur numéro produirait de fausses correspondances après un aparté.

**Retenir** conserve un brin ancré dans la réponse source. Le rédacteur peut rapprocher une proposition et une objection dans un [fil](../fils.md), indiquer ce qui reste à vérifier et préparer un [folio](../brins.md) pour Codex ou l’équipe. Plusieurs réponses concordantes peuvent répéter la même erreur. La validation relève de l’auteur.

La personne peut [composer son propre folio pendant la lecture](composition-et-evaluation.md). Dans la cible produit, l’[Analyste est proposé d’emblée](analyste.md#choisir-quand-le-voir) et se désactive en un geste. Il prépare un [bilan à chaque fin de tour](analyste.md#le-bilan-de-fin-de-tour) et aide à composer un [contexte commun](analyste.md#un-contexte-commun-épinglé) transmis à tous les modèles. La personne peut aussi lui demander de la conseiller avant de choisir ou de présélectionner des brins pour son objectif. Chaque observation renvoie aux passages concernés. La comparaison et la composition manuelles restent accessibles quand l’Analyste est désactivé.

Depuis le bilan, « Discuter du bilan » ouvre un [dialogue séparé](composition-et-evaluation.md#dialoguer-avec-lanalyste). L’Analyste tient compte des décisions confirmées. Elles ne rejoignent les envois aux fournisseurs que par le contexte commun. La discussion n’ajoute aucun tour aux échanges avec les fournisseurs. « Préparer le brouillon » permet de relire la question et de vérifier les destinataires.

## Premier essai et limites

Le [lecteur intégré](../consultations.md) utilise le [relais actuel](../../src/views/library/relay.ts) avec une session par site. Depuis les archives, « Nouvelle consultation » permet de lancer deux ou trois fils, de suivre les réponses et de relancer les destinataires choisis. La bibliothèque les présente dans une seule entrée dépliable, avec le dialogue de l’Analyste. Le choix de plusieurs modèles sur un même site reste à valider.

1. Prévisualiser le texte et les destinataires avant d’envoyer. Si le contexte dépasse la capacité d’une cible, demander de le réduire ou de retirer cette cible. Éviter toute coupure silencieuse.
2. Afficher l’état de chaque envoi indépendamment. Si une connexion manque, garder les autres réponses lisibles. Réessayer uniquement la cible concernée. Si l’envoi a peut-être abouti, vérifier la conversation avant de renvoyer.
3. Tester avec une personne qui compare déjà des IA. Lui demander de comparer cinq réponses, d’en approfondir une seule, de revenir au groupe puis de conserver deux passages pour un document. Vérifier qu’elle sait prédire qui recevra son texte et retrouver la question d’origine.
4. Comparer ce parcours à ses onglets habituels. Mesurer le temps jusqu’au choix, les erreurs de destinataire et la réutilisation des brins quelques jours plus tard. L’hypothèse commerciale est que la comparaison fait découvrir Brinfolio et que la réutilisation donne envie d’y revenir.

Si ce parcours est utile, tester ensuite la lecture à l’aveugle, l’attribution de rôles, la critique d’une réponse par un autre modèle, le repérage des désaccords et la synthèse avec renvois aux passages. Chaque transfert à un autre fournisseur reste visible et volontaire.
