# L’Analyste dans le lecteur de conversations

**Décision produit — l’Analyste est proposé d’emblée et se désactive en un geste.** Dès la première ouverture d’une conversation ou d’une consultation, la personne découvre l’Analyste, ce qu’il fait, ce qu’il transmet et comment le désactiver. Désactivé, il disparaît entièrement : la personne lit, recherche, répond, retient des brins et compose un folio sans voir aucune commande d’analyse.

**État actuel.** Les [consultations](../consultations.md) disposent d’un dialogue séparé par tour, de décisions et d’un réglage de visibilité dans Paramètres → Analyste, activé par défaut et commun avec le lecteur des conversations, qui a son propre dialogue. La [maquette](consultation-lecteur.html) montre l’expérience avec l’Analyste actif. Le présent document décrit la cible commune, y compris pour les conversations individuelles. Leur intégration suit un [plan de mise en œuvre](../analyste-conversations.md). L’Analyste rattaché à la consultation, le bilan de fin de tour, le contexte commun épinglé, la distillation et la vérification sourcée restent à développer.

## Choisir quand le voir

| État | Ce que la personne voit | Ce que fait Brinfolio |
|---|---|---|
| Activé, par défaut | Une commande « Analyste » dans le menu des actions du lecteur. Dans une consultation, une ligne de bilan à la fin de chaque tour. Le panneau reste fermé et toute la largeur reste disponible. | Conversation : attend une action explicite, sans aucune requête. Consultation : prépare le [bilan de fin de tour](#le-bilan-de-fin-de-tour) avec le destinataire annoncé. |
| Ouvert | Le dialogue, sa source, sa portée et son destinataire. Les actions d’analyse et le bilan sont disponibles dans le panneau. | Prépare un brouillon local que la personne peut modifier avant envoi. |
| Désactivé | Le lecteur habituel. Aucun bouton ✧, panneau, emplacement réservé, badge, suggestion ou entrée supplémentaire à la sélection. | Aucune analyse, préparation de contexte ou requête liée à l’Analyste. Le réglage reste accessible dans les paramètres. |

**Faire savoir qu’on peut le désactiver.** À la première ouverture du panneau, une présentation courte indique ce que fait l’Analyste, ce qu’il transmet et à qui. Elle propose « Désactiver l’Analyste » et, dans une consultation, « Ne plus préparer de bilan ». Ces deux liens restent ensuite au pied du panneau. Les réglages correspondants se trouvent dans « Paramètres → Analyste ». Désactiver ne demande pas de passer par les paramètres.

**Parcours proposé.** Choisir « Ouvrir l’Analyste » dans le lecteur concerné. Sur un passage déjà sélectionné, proposer « Demander à l’Analyste » dans le menu secondaire tant que l’Analyste est actif. Un double-clic conserve son comportement habituel de sélection. La touche R reste dédiée aux brins.

Le panneau de droite partage son emplacement avec la composition. Sur petit écran, il peut occuper tout l’écran. Fermer le panneau rend immédiatement l’espace à la conversation, retrouve le passage lu et restitue le focus. Changer d’archive ou relancer Brinfolio n’ouvre jamais le panneau automatiquement. La ligne de bilan s’ajoute après le dernier tour et ne déplace pas le texte en cours de lecture. Le dialogue enregistré reste disponible à la prochaine ouverture.

Désactiver l’Analyste masque aussi les accès à un bilan antérieur et annule les tâches en attente. L’historique, les décisions confirmées, le contexte commun, les brins et les folios restent conservés. Leur suppression relève d’une action distincte. Un contenu déjà transmis à un fournisseur reste soumis aux règles de ce fournisseur.

## Discuter d’une conversation individuelle

Une personne a travaillé pendant 300 messages avec Gemini. Elle sélectionne une proposition, ouvre l’Analyste et demande à Claude « Quelle hypothèse de cette solution n’avons-nous jamais vérifiée ? ». Elle peut aussi choisir Gemini dans une conversation séparée. Ce parcours doit rester utile avec un seul fournisseur.

1. **Définir la portée.** Partir de la sélection ou du message ciblé. Sans sélection, inviter à choisir les derniers échanges, une plage de messages, des brins, une distillation antérieure ou toute la conversation. Le défilement ne modifie pas la portée.
2. **Choisir le destinataire.** Afficher le fournisseur, le modèle si disponible et le volume estimé. Montrer les passages, les omissions et le texte effectivement préparé. Exclure par défaut les autres archives, les pièces jointes, les notes privées et les décisions étrangères au périmètre.
3. **Relire et envoyer.** Une action rapide remplit le brouillon. Seule la validation de l’envoi autorise le transfert. Pour une analyse en plusieurs étapes, présenter aussi les lots et les appels prévus. Un changement de fournisseur exige de revoir le contexte transmis.
4. **Approfondir.** Demander une objection, retrouver une décision ou ouvrir un extrait cité. La conversation source reste intacte. La discussion avec l’Analyste possède son propre historique et ne rejoint jamais automatiquement les prochains messages adressés au fournisseur initial.
5. **Décider de la suite.** Retenir une citation, conserver séparément une observation attribuée à l’Analyste, corriger une proposition, l’écarter ou préparer un folio pour un autre agent.

## Dans une consultation

L’Analyste est rattaché à la consultation, pas à un tour. Entre deux tours, la personne peut lui demander une présélection, l’interroger sur une réponse, sur plusieurs tours ou sur toute la consultation, et confirmer des décisions. Son travail sert à composer un contexte commun, transmis ensuite à tous les modèles consultés. Le dialogue garde un seul historique pour la consultation. Chaque échange indique les tours sur lesquels il porte.

### Le bilan de fin de tour

Par défaut, à la fin de chaque tour, l’Analyste prépare un bilan. La première version contient une présélection de brins, déposée dans « À examiner ». D’autres rubriques sont envisagées après essai, comme les points d’accord et de désaccord ou une relance suggérée. Une ligne après le tour résume le bilan et ouvre le panneau. Les propositions restent séparées des brins retenus tant que la personne ne les accepte pas.

Le bilan transmet les réponses du tour à un modèle sans clic de la personne. Son destinataire est donc annoncé à la création de la consultation, avec le lien pour le changer ou couper le bilan. Un [moteur local](annotation-locale.md) évite ce transfert. Le bilan se coupe pour une consultation ou pour toutes. Couper le bilan annule les traitements en attente et laisse les brins retenus intacts.

### Un contexte commun épinglé

Le contexte commun réunit ce que la personne a choisi de transmettre aux modèles : décisions confirmées, brins, synthèse de l’Analyste ou texte libre. Une fois composé, il accompagne chaque nouvel envoi jusqu’à ce qu’elle le retire.

1. **Visible.** Un bandeau au-dessus de la saisie résume le contexte, par exemple « Contexte commun : 3 décisions, 5 brins, ≈ 1 200 mots », avec Voir, Modifier et « Retirer pour cet envoi ».
2. **Aucun ajout silencieux.** Une décision confirmée ou un brin accepté devient une proposition « Ajouter au contexte ». Le contexte ne change que par une action de la personne.
3. **Aperçu ciblé.** L’aperçu complet s’impose quand le contexte a changé depuis le dernier envoi, ou quand un destinataire ne l’a jamais reçu : site ajouté ou autre modèle choisi. Sinon, une ligne « Contexte joint, inchangé » suffit.
4. **Le même pour tous.** Par défaut, tous les destinataires reçoivent le même contexte, condition d’une comparaison équitable. On peut exclure un destinataire au cas par cas.
5. **Historisé.** Chaque tour garde la version du contexte envoyée, pour savoir ce que chaque modèle a reçu.

Le dialogue avec l’Analyste et les apartés ne rejoignent jamais les envois. Seul le contexte commun, composé et relu par la personne, les accompagne.

## Les questions que l’Analyste doit aider à résoudre

| Intention | Exemple | Résultat attendu |
|---|---|---|
| Retrouver | « Pourquoi avons-nous abandonné la synchronisation obligatoire ? » | Réponse courte et liens vers les échanges déterminants. |
| Critiquer | « Quelles hypothèses fragilisent ce plan ? » | Objections argumentées, contre-exemples et informations manquantes. |
| Vérifier | « Cette affirmation est-elle toujours exacte ? » | Affirmations vérifiables, sources consultées, dates et limites. |
| Distiller | « Que dois-je garder pour reprendre ce projet demain ? » | Synthèse structurée, décisions, réserves et questions ouvertes. |
| Extraire | « Propose les passages utiles à notre documentation. » | Brins à examiner avec extrait, source, justification et étiquette suggérée. |
| Préparer une reprise | « Donne à Codex le contexte nécessaire pour rédiger cette page. » | Brouillon de mission, contraintes, références et inconnues à relire avant transmission. |

### Distinguer critique et vérification

Un second modèle peut signaler une incohérence ou contester une idée. L’accord de plusieurs modèles ne prouve rien à lui seul. Pour annoncer une vérification externe, fournir pour chaque affirmation la référence consultée, le passage pertinent et sa date. Distinguer les conclusions **étayée**, **contredite**, **incertaine** et **non vérifiée**. Sans accès aux sources, indiquer cette limite et proposer les vérifications à faire. Toute recherche externe qui transmettrait des éléments du projet doit être annoncée avant son lancement.

## Distiller une conversation longue

Conserver l’original et produire une vue dérivée, datée et révisable. Chaque conclusion renvoie au passage qui la justifie. Une proposition du modèle reste une proposition tant que la personne ne l’a pas confirmée. Un message récent ne suffit pas à invalider une décision antérieure.

**Exemple de restitution pour Brinfolio**

| Rubrique | Contenu possible | Preuve à ouvrir |
|---|---|---|
| Objectif | Transformer les échanges en connaissances réutilisables. | Message où le besoin est formulé. |
| Décision confirmée | L’Analyste est proposé d’emblée et se désactive en un geste. | Demande explicite de la personne. |
| Proposition remplacée | Garder l’Analyste invisible tant qu’on ne l’a pas activé. | Proposition initiale et décision ultérieure qui la remplace. |
| Question ouverte | Quel modèle local convient aux machines modestes ? | Échanges sur les performances et les essais à mener. |

Pour dépasser la fenêtre de contexte d’un modèle, découper les échanges par thème en conservant les liens vers les messages. Résumer chaque partie puis rapprocher décisions, corrections et contradictions entre les parties. Pour une question ciblée, rechercher d’abord les passages pertinents et revenir aux originaux avant de citer. Afficher la couverture réelle, notamment les messages absents, ignorés ou impossibles à traiter.

À la mise à jour de l’archive, conserver la version précédente. Lors de la prochaine demande, retraiter les parties nouvelles ou modifiées, réexaminer les conclusions touchées et présenter les changements à valider. Une distillation incomplète doit rester identifiable, y compris après interruption.

## Un composant partagé et une mémoire maîtrisée

Réutiliser le [dialogue existant](../../src/views/library/consultation-analyst.ts), le lecteur, la sélection des brins et le rendu des réponses. Le contexte varie selon la source. Une conversation fournit des messages, une consultation fournit des réponses parallèles et les apartés explicitement inclus. Conserver les fonctions de comparaison des forces et faiblesses, de conseil préalable et de présélection définies dans [Composition et évaluation](composition-et-evaluation.md).

Séparer l’historique de travail, les décisions confirmées et les connaissances publiées. Pour chaque analyse, garder la référence à la source, sa version, le périmètre retenu, le fournisseur et le modèle connu. Une suggestion reste dans « À examiner » jusqu’à validation. Seule une action de la personne crée un brin, enrichit un fil, compose un folio ou transmet le résultat à un agent.

À terme, le même composant pourrait enrichir un brin, examiner l’évolution d’un fil, réorganiser un folio ou consolider plusieurs archives d’un projet. Le bilan de fin de tour des consultations est le seul déclenchement automatique actif par défaut. L’[annotation locale](annotation-locale.md) et les autres déclenchements automatiques restent des options indépendantes.

## Ordre proposé et critères de validation

1. **P0 — Analyste proposé d’emblée.** Activer l’Analyste par défaut avec sa présentation et ses liens de désactivation. Partager le panneau entre les deux lecteurs, isoler les historiques, choisir le contexte et le destinataire, restaurer la lecture à la fermeture. Dans les consultations, rattacher l’Analyste à la consultation, ajouter le bilan de fin de tour et le contexte commun épinglé.
2. **P1 — Distillation et critique.** Commencer par une conversation longue connue de la personne. Vérifier les décisions, retrouver leurs sources et mesurer le temps nécessaire pour produire un folio utilisable.
3. **P2 — Vérification et mises à jour.** Ajouter les références externes, la couverture et la révision des synthèses après modification d’un message.
4. **P3 — Plusieurs archives.** Étendre la portée au projet avec sélection explicite des sources et contrôle des accès.

Le premier essai doit vérifier qu’une personne découvre l’Analyste, comprend ce qu’il transmet et trouve seule comment le désactiver. Une fois l’Analyste désactivé, vérifier l’absence de place réservée, de déplacement du texte et de requête automatique. Dans une consultation, vérifier que le contexte commun parvient identique à chaque destinataire et que l’aperçu réapparaît après une modification. Tester ensuite la reprise du dialogue avec un seul fournisseur puis avec un autre, le retour à une citation, une décision remplacée et une affirmation sans source. Relever les erreurs d’attribution et les corrections manuelles avant de proposer davantage d’automatisation.
