# Vision et modèle de connaissance

Une IA propose trois solutions. La personne en retient une et note avec ses mots « Pour le pilote, je privilégie l’option que l’équipe sait déjà maintenir. Je réexaminerai ce choix si le volume double. » Six semaines plus tard, elle peut expliquer sa décision, vérifier si la condition tient toujours et adapter son raisonnement à un autre projet.

Le classement automatique peut repérer le tableau et en conserver la source. L’appropriation intervient quand la personne donne un sens à ce passage dans son propre travail. Elle peut le reformuler, le rapprocher d’une expérience ou consigner un désaccord, au moment de la lecture ou plus tard, quand elle s’en sert. Sa formulation reste attachée au passage original et peut évoluer avec ce qu’elle apprend.

## Du passage au document

| Élément proposé | Ce que l’utilisateur contrôle |
|---|---|
| Conversation source | Conserver le fil et le contexte autour d’un passage. Retrouver la plateforme, le message et sa version archivée. |
| Fragment | Sélectionner trois lignes, une liste, un tableau, du code ou une image. Garder une copie exacte, sa structure et sa provenance. Un tableau conserve ses cellules, une image sa référence au fichier. |
| Interprétation | Ajouter séparément une note, une justification ou un statut tel que « hypothèse », « décision », « piste écartée » ou « question ouverte ». L’auteur peut revenir à la citation pour vérifier son interprétation. |
| Assemblage | Réunir des fragments de plusieurs fils, les ordonner sous des sections et ajouter du texte libre. Chaque document peut citer le même fragment avec son propre commentaire. |

**Exemple.** Trois contraintes définies dans Claude, un tableau comparatif issu de ChatGPT et une capture annotée dans Gemini alimentent une proposition client. Les mêmes contraintes figurent dans le cahier des charges technique. L’utilisateur garde un seul endroit où vérifier le passage cité et deux documents conçus pour des lecteurs différents.

## Alimenter la base pendant la conversation

Deux modes complémentaires sont au cœur de la direction produit. Ils alimentent les mêmes fragments, utilisables dans les mêmes tableaux, documents et exports.

**Classement automatique.** Dans un projet où ce mode est activé, l’extension analyse les nouveaux échanges une fois la réponse terminée. Elle extrait les passages utiles, en tire une formulation courte, leur attribue un type et les range dans le projet avec leurs sources. « Le fichier doit pouvoir se lire hors ligne » peut ainsi devenir une exigence exploitable dans un tableau. Une option avancée par le modèle reste une proposition. Une décision attribuée à l’utilisateur renvoie au message où il a exprimé son choix. Les éléments classés automatiquement sont utilisables immédiatement et leur origine reste visible. Le choix du moteur d’analyse reste ouvert, dans le respect de la maîtrise des données décrite plus bas.

**Classement manuel dans le fil.** Sur ChatGPT, Claude ou Gemini, sélectionner du texte ou utiliser l’action associée à un tableau, une image ou un bloc de code. Un menu court permet par exemple de consigner une décision, garder une exigence ou ajouter la sélection à une fiche de reprise. L’action enregistre immédiatement le fragment et sa source dans le projet courant. Une confirmation discrète indique la destination et permet d’annuler ou de la changer. La personne poursuit sa conversation sans formulaire ni seconde séance de tri.

**Quand les deux se croisent.** Si le passage a déjà été extrait, le geste manuel précise le fragment existant. Une correction de type, de formulation ou de destination est conservée lors des analyses suivantes. Une nouvelle analyse respecte également les éléments écartés par l’utilisateur.

### La surcouche comme point d’entrée quotidien

Le point d’entrée principal proposé est la conversation en cours. C’est en lisant une réponse que la personne sait pourquoi un passage compte. Les commandes accessibles sur sélection ou au clavier lui permettent de le retenir pour le projet. Un clic sur le repère d’un classement automatique ouvre le passage source et permet de corriger sa catégorie directement dans le fil.

Près de la zone de saisie, la commande **Insérer depuis le projet** permettrait de retrouver une décision, un extrait ou un tableau issu d’une autre conversation. La personne prévisualise le contenu exact, sa justification éventuelle et sa source, puis l’insère à l’endroit voulu dans son brouillon. Elle peut encore le modifier et choisit elle-même quand l’envoyer.

La bibliothèque sert aux tâches qui demandent du recul : comparer plusieurs sources, organiser les connaissances et assembler un document. Si une mise à jour de ChatGPT, Claude ou Gemini rend la surcouche temporairement indisponible, la bibliothèque doit toujours donner accès aux notes et aux passages archivés.

### Marqueurs et annotations dans le fil

La surcouche proposée s’affiche directement dans ChatGPT, Claude et Gemini. Un marqueur indique **où** une connaissance a été retenue. L’annotation explique **pourquoi** ce passage compte. Par exemple, à côté d’un tableau comparatif dans Gemini, une personne peut noter « Retenir la deuxième option pour le pilote » et retrouver cette décision dans sa fiche projet.

| Moment | Interaction proposée |
|---|---|
| Je lis une réponse | Sélectionner une phrase fait apparaître une petite commande « Annoter ». Pour une image, un tableau ou du code, la même action est accessible au bord du bloc. |
| J’ajoute une note | Écrire dans une fenêtre ancrée à la sélection, puis enregistrer. Le projet courant et le passage source sont déjà renseignés. Le focus revient dans le fil. |
| Je reviens sur le fil | Un repère en marge signale le message annoté. L’activer révèle le passage concerné et permet de relire, modifier ou supprimer la note. Plusieurs annotations du même message partagent un repère avec un compteur. |
| L’extension a classé des passages | Un libellé distingue un classement automatique d’une annotation personnelle. La personne peut masquer les repères automatiques, ou toute la surcouche, tout en conservant ses notes. |

Le repère doit rester utilisable au clavier, porter un nom accessible et être reconnaissable en thème clair ou sombre sans dépendre de sa couleur. La surcouche laisse accessibles les commandes du site pour copier une réponse, sélectionner son texte et écrire le message suivant. Les notes sont conservées par l’extension et restent disponibles dans l’archive avec leur extrait source.

À la réouverture, le repère retrouve le passage, même si le site a recréé les éléments de la page. Si une réponse modifiée rend l’emplacement ambigu, la note reste consultable sur sa copie archivée et la personne peut choisir un nouveau passage.

## Extraire, structurer, traiter, réassembler

1. **Extraire.** Le classement automatique repère les passages utiles. Une personne peut aussi sélectionner un passage dans une conversation en cours ou dans le lecteur d’archives.
2. **Structurer progressivement.** Une exigence peut recevoir une priorité et un critère de validation. Une décision peut préciser sa justification et la décision qu’elle remplace. Les champs deviennent utiles au moment de s’en servir.
3. **Traiter plusieurs fragments.** Réunir les exigences d’un dossier, filtrer les priorités hautes et exporter les résultats en CSV ou JSON. Chaque ligne permet de remonter à sa source.
4. **Réassembler selon le destinataire.** Préparer une note client, une fiche de reprise pour une autre IA ou un document technique. Montrer les extraits inclus et permettre leur modification avant partage.

## Distribuer le contexte du projet à des agents

Quand une personne délègue une tâche, elle peut déjà avoir formulé les contraintes dans Gemini, retenu une décision dans Claude et validé un exemple dans ChatGPT. La fonction proposée « Préparer un contexte pour un agent » réunirait ces éléments depuis le projet. La personne indique la mission et choisit les décisions applicables, leurs justifications, les sources utiles et les questions encore ouvertes. Elle peut conserver cette sélection pour les prochaines missions du même type.

Un même projet peut ainsi alimenter plusieurs agents. Pour la lecture hors ligne, l’agent de développement reçoit la décision d’embarquer les images et la limite de taille retenue. L’agent de test reçoit le même critère de lecture hors ligne, un exemple d’image manquante et le résultat attendu. Si la limite de taille est encore discutée, elle apparaît parmi les questions ouvertes.

Pour un premier essai, prolonger le « Format IA » existant par un export Markdown à l’échelle du projet. Avant de le copier ou de l’enregistrer, afficher le texte exact, sa taille estimée, les éléments inclus et la disponibilité des pièces jointes. Dater chaque export et conserver les références aux versions sources. Si une décision évolue, la personne peut préparer une nouvelle version et voir quels contextes précédents citaient cette décision.

## Modifications et indépendance

L’archive peut évoluer après l’extraction. La règle proposée est de conserver la copie citée et un identifiant stable. Si le texte source change, signaler la nouvelle version, présenter les différences et laisser la personne choisir la version utilisée. Une décision remplacée garde sa justification et son historique. Une source devenue inaccessible reste identifiable dans l’archive.

Le test de portabilité se déroule hors de l’extension. Après export, une personne doit pouvoir lire ses notes en Markdown, ouvrir ses images, traiter ses tableaux et suivre les relations entre documents, fragments et messages grâce aux identifiants exportés en JSON. Une autre IA peut recevoir les seuls passages choisis. La personne garde la main sur ce qu’elle transmet.
