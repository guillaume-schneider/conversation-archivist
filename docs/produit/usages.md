# Usages et feuille de route proposée

## Besoins observés

| Situation | Résultat recherché | Signal disponible |
|---|---|---|
| Un projet déborde sur plusieurs conversations ou plusieurs IA. | Reprendre avec les choix faits, les contraintes, les essais infructueux et questions ouvertes. | Des utilisateurs décrivent la rédaction manuelle de fiches de reprise et les détails perdus au changement de conversation. [Reprendre un projet long](https://www.reddit.com/r/Anthropic/comments/1xa082s/whats_the_best_way_to_move_to_a_new_claude/) · [Limites d’une transmission par résumé](https://www.reddit.com/r/ClaudeAI/comments/1ufxh84/claude_chat_history_too_long_and_handover_not/) |
| Une recherche retrouve plusieurs propositions contradictoires. | Identifier celle qui a été retenue, par qui et pourquoi. | Des utilisateurs disent perdre le fil des décisions au cours d’une longue session. [Témoignage sur le suivi des décisions](https://www.reddit.com/r/ClaudeAI/comments/1uxzhj6/how_do_you_actually_manage_really_long_claude/) |
| Une conversation contient les matériaux de plusieurs livrables. | Réutiliser une même exigence, image ou comparaison dans des documents différents. | Besoin exprimé pour ce projet. La fréquence du besoin et l’effort de structuration acceptable restent à mesurer. |
| Un ZIP existe, mais des pièces jointes peuvent manquer. | Savoir ce qui s’ouvre hors ligne et réparer une référence une seule fois. | Cas rencontré sur une conversation Gemini de 306 messages. Une citation contenait un nom de fichier alors que des pièces jointes portaient un libellé générique. |

## Parcours à essayer

**Préparer les sources pour une documentation.** Partir d’une page de la base de l’entreprise et d’une mission pour Codex. Comparer le temps passé à sélectionner les passages et à résoudre les contradictions avec le travail sur export brut. [Parcours et statut des fonctionnalités](preparation-documentaire.md)

**De Claude au brouillon Gemini.** Dans un tableau proposé par Claude, sélectionner une ligne, choisir « Retenir » et ajouter la note « Pour le pilote uniquement ». Le lendemain, commencer une question dans Gemini et utiliser « Insérer depuis le projet ». Vérifier dans l’aperçu que la copie exacte, la note et la source sont présentes, puis insérer le brin dans le brouillon déjà commencé. Lors de l’essai, observer si la personne retrouve ce brin sans rouvrir Claude, garde la main sur l’envoi et réutilise spontanément ce parcours sur un autre projet.

**Observer les deux modes sur le même projet.** Dans Claude, une contrainte formulée pendant l’échange est proposée comme brin étiqueté `exigence`. Dans Gemini, sélectionner une option et choisir « Retenir » au moment où on la choisit, avec l’étiquette `décision`. Continuer à écrire dans la conversation. Depuis le dossier, retrouver les deux brins et ouvrir leurs passages sources.

**Reprendre le projet.** Réunir des brins de plusieurs conversations dans un folio gardé, avec du texte libre pour les objectifs et la prochaine étape. Le copier, l’exporter en Markdown lisible ou balisé pour une IA, ou le reprendre dans le brouillon d’une nouvelle conversation.

**Premier traitement à ajouter.** Produire un tableau intitulé « Exigences du projet » à partir des brins étiquetés `exigence` dans plusieurs conversations. Le résultat doit permettre de filtrer par priorité, de retrouver la citation justificative et de réutiliser les lignes dans un autre outil.

## Qualité du socle de lecture et de capture

- **Capture.** Reconnaître l’onglet actif lorsqu’on change de conversation. Offrir une capture rapide des messages chargés et un parcours complet de l’historique. Afficher la progression, le premier et le dernier message, ainsi que toute incertitude sur le début de la conversation.
- **Lecture.** Utiliser l’espace disponible sur grand écran, proposer les largeurs dans les paramètres, permettre de replier le sommaire et garder la lecture fluide au redimensionnement. Les entrées du sommaire doivent reprendre la question utile, sans préfixe répétitif « Vous avez dit ».
- **Images.** Relier automatiquement les citations aux fichiers lorsque la correspondance est univoque. En cas d’ambiguïté, présenter les candidats à l’utilisateur. L’écran de vérification proposé regrouperait les images ouvrables et les manques, permettrait de réessayer le téléchargement ou d’associer un fichier local, puis de conserver la réparation dans l’archive.
- **Performance.** Sur une conversation longue et illustrée, relever la durée de capture, le nombre de messages recueillis et les ressources récupérées. Vérifier aussi la fluidité du lecteur et l’ouverture des fichiers hors connexion. Ces observations donnent un sens au gain de vitesse.

## Validation proposée

Essayer la surcouche dans chacun des trois sites. Retenir deux passages du même message, continuer la conversation, puis rouvrir la conversation et retrouver chaque brin depuis le repère en marge. Vérifier aussi la lecture au clavier, la sélection et la copie du texte d’origine, le masquage des repères et le cas d’une réponse régénérée. [Repères et notes](connaissance.md#repères-et-notes-dans-la-conversation)

Pour le classement automatique, examiner un échange réel avec son auteur et relever les éléments utiles oubliés, les classements corrigés et les propositions de l’IA présentées à tort comme des choix de la personne. Pour le geste manuel, vérifier que l’utilisateur classe un passage depuis le site, reprend immédiatement la conversation et retrouve le résultat au bon endroit. Rejouer ensuite l’analyse et vérifier que son choix est préservé sans doublon.

Inviter cinq personnes ayant un projet réparti entre au moins deux conversations. Leur faire composer un folio de reprise, puis reprendre le projet une semaine après. Comparer avec leur pratique habituelle le temps jusqu’au premier message utile, le nombre de contraintes à réexpliquer et la capacité à retrouver la source d’une décision. Observer si elles composent spontanément un deuxième folio ou réutilisent un brin dans un autre document. Ces mesures doivent guider l’ordre des développements suivants.
