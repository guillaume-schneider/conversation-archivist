# Composer sa réponse pendant une consultation

**Proposition produit.** Une personne consulte trois IA pour préparer un document. Elle souhaite prendre le diagnostic de la première, une réserve de la deuxième et le protocole de test de la troisième. Elle doit pouvoir justifier chaque choix lorsqu’elle rouvrira le document avec son équipe.

Le lecteur actuel permet de retenir des [brins](../brins.md). Un [fil](../fils.md) formule une conclusion de l’auteur avec ses sources et son statut. Un folio gardé réunit des références à des brins et du texte libre. La [maquette du lecteur](consultation-lecteur.html) simule le panneau de composition et l’Analyste. Le [lecteur intégré](../consultations.md) en propose une première version. La maquette illustre l’Analyste activé, comme dans le réglage par défaut.

## Essayer la maquette

Ouvrir le fichier HTML depuis le dépôt local. Le folio d’exemple contient déjà un extrait de Claude et une note personnelle. Aucune analyse ne se lance à l’ouverture.

1. Sélectionner une phrase de ChatGPT et cliquer sur « ＋ Folio ». Ajouter une note et déplacer les éléments avec les flèches ou leur poignée.
2. Sous la première question, ouvrir « Analyste ». Essayer le conseil seul, puis « Présélectionner » dans la composition. Sur petit écran, « Composer » ouvre le panneau en plein écran.
3. Vérifier la source d’une suggestion, en accepter une et en écarter une autre. « Aperçu du folio » permet de télécharger le Markdown ou de l’insérer dans un brouillon.

Les avis du profil Documentation et les extraits proposés sont préécrits. L’option de traitement groupé rejoue les deux questions communes, en excluant l’aparté. Aucun modèle n’est contacté. Le rechargement rétablit l’exemple de départ, à l’exception des décisions explicitement mémorisées dans l’onglet si le stockage est disponible.

## Dialoguer avec l’Analyste

L’Analyste est proposé par défaut et se désactive à tout moment. Il garde ses fonctions de conseil, de présélection, d’analyse des forces et limites et de préparation de relances. Le dialogue permet de demander pourquoi il recommande un passage, de préciser une contrainte ou de discuter une objection avant de retenir un brin. La personne peut aussi utiliser la composition, le conseil ou la présélection sans ouvrir le dialogue.

### Parcours à essayer

1. Dans la [maquette](consultation-lecteur.html), ouvrir « ✧ Analyste » et choisir la première question. Saisir « Je décide de traiter en priorité les incidents bloquants ». Cliquer sur **Mémoriser** sous ce message, corriger la formulation si besoin puis confirmer.
2. Demander « Compare ChatGPT et Claude », puis « Et les limites ? ». Observer la réserve sur le tri par fréquence. Ouvrir la source citée et ajouter le passage au folio. « Garder cet avis » conserve séparément la critique attribuée à l’Analyste.
3. Cliquer sur **Brins**, puis « Examiner les brins ». Accepter ou écarter les propositions dans « Ma composition ». Revenir au dialogue pour préparer une relance. Vérifier le brouillon et les destinataires sans envoyer de message.
4. Changer de question, puis demander « Qu’avons-nous décidé ? ». Dans « Décisions », modifier la règle ou l’oublier. Effacer le dialogue et vérifier que les décisions encore confirmées et le folio subsistent.

### Contexte et mémoire

Le panneau de droite alterne entre « Ma composition » et « Analyste ». Le contexte choisi reste visible au-dessus de la saisie et accompagne chaque réponse. Déplacer la lecture dans la page ne change pas la portée du dialogue. Dans la maquette, le bouton ✧ sous une réponse cible la sélection ou, à défaut, cette réponse. Dans la cible produit, cette commande rejoint le menu secondaire après activation. La consultation commune exclut les apartés. Une sélection personnalisée permet de les inclure volontairement.

| Portée | Comportement attendu |
|---|---|
| Passage, réponse ou question | Expliquer, comparer, critiquer et ouvrir les passages sources. |
| Consultation ou sélection personnalisée | Rapprocher plusieurs tours et signaler les différences d’historique. |
| Folio ou brins retenus | Examiner ce qui a été choisi et retrouver sa provenance. Les suggestions en attente restent séparées. |
| Dossier ou bibliothèque complète | À terme, chercher aussi dans les autres archives et les fils du projet. Par exemple, confronter une proposition d’hébergement à une décision antérieure imposant un déploiement local. Montrer les deux passages et demander si cette règle s’applique encore. |

| Ce que l’Analyste conserve | Contrôle de la personne |
|---|---|
| Dialogue de travail | Les relances courtes reprennent les sources du dernier échange dans un même contexte. Changer de panneau conserve le dialogue et son brouillon. Effacer le dialogue retire ces messages et ce brouillon. |
| Décisions de la consultation | Seule une confirmation enregistre la formulation choisie. Elles ne rejoignent les questions suivantes que si la personne les ajoute au [contexte commun](analyste.md#un-contexte-commun-épinglé), transmis alors à tous les destinataires. On peut les consulter, les modifier, les oublier ou les ajouter explicitement au folio. Les anciennes réponses et les copies déjà ajoutées au folio gardent leur formulation d’origine. |
| Connaissance du projet | Une conclusion destinée au projet peut devenir un [fil](../fils.md) avec ses sources et son statut. À terme, proposer cette action après relecture. Une décision locale à la consultation ne valide aucun fil. |

### Actions et niveaux d’assistance

Appliquer les [règles de visibilité communes](analyste.md#choisir-quand-le-voir). Par défaut, l’Analyste est actif : le lecteur montre sa commande et, à la fin de chaque tour, une ligne résumant le [bilan](analyste.md#le-bilan-de-fin-de-tour). Le conseil et la présélection s’affichent dans le panneau, sans changement de mise en page. Une fois l’Analyste désactivé, le lecteur ne montre aucune commande d’analyse.

La personne peut demander une sélection de contraintes, une comparaison, un plan de folio ou une critique par un autre assistant. Présenter l’action, les sources et les destinataires avant exécution. Une réponse de l’Analyste reste un avis attribué. Seuls les passages originaux retenus deviennent des brins des fournisseurs. Le dialogue, les décisions et les apartés ne sont jamais joints automatiquement aux relances. Seul le contexte commun composé par la personne les accompagne. Un modèle externe utilisé pour le dialogue lui-même nécessitera un aperçu distinct du contenu partagé, y compris les décisions, et un choix explicite du moteur.

**Limites de la maquette.** Les raccourcis et quelques formulations reconnues déclenchent des réponses préparées sur la documentation support. La démonstration rapproche notamment une priorité donnée aux incidents critiques de la proposition de tri par fréquence. Elle ne raisonne pas librement sur des décisions arbitraires. La bibliothèque est limitée aux brins de la page. La recherche dans d’autres dossiers, la création de fils, les plans automatiques et la détection générale de contradictions restent à développer. Le dialogue et le folio vivent en mémoire dans la page. Les décisions utilisent le stockage de session de l’onglet si le navigateur l’autorise. Aucun transfert vers un fournisseur ni aucune modification des archives réelles.

## Composer pendant la lecture

**« Composer ma réponse »** ouvre un folio nouveau ou existant dans un panneau à droite du lecteur. « Ma composition » désigne ce folio en cours d’édition. Le panneau se redimensionne et se replie. Si l’espace manque, replier le sommaire en gardant son bouton accessible. Sur téléphone, ouvrir la composition en plein écran et restaurer le passage lu au retour.

| Geste | Effet attendu |
|---|---|
| Retenir | Garder le passage exact comme brin, avec le message, la conversation, le modèle et le tour d’origine. |
| Ajouter à ma composition | Créer ou réutiliser le brin et l’insérer dans la section choisie du folio en un geste. |
| Annoter | Attacher une note personnelle au passage. Une note n’est transmise que si la personne l’inclut dans l’aperçu. |
| Comparer ce passage | Garder le passage visible et ouvrir en face la réponse d’un autre participant au même tour. Plus tard, proposer les paragraphes traitant du même sujet. |
| Soumettre aux autres IA | Choisir les destinataires et l’action « Critiquer », « Approfondir », « Vérifier », « Proposer une alternative » ou une consigne libre. Montrer le texte transmis et créer un tour lié au passage après confirmation. |

Dans le panneau, l’auteur peut ajouter des titres et du texte libre, déplacer les extraits par glisser-déposer ou au clavier, puis rouvrir chaque source. Retirer un extrait de la composition laisse son brin dans la bibliothèque. Une réponse modifiée conserve la citation retenue et signale l’écart.

Quand les propositions s’opposent, **« Formuler ma décision »** permet de rapprocher plusieurs brins dans un fil. L’auteur choisit son statut. Dans un premier essai, il peut reprendre la formulation comme texte libre dans son folio. Une référence directe à un fil et le suivi de ses changements seraient une évolution du format des folios.

Le folio peut servir de plan, être exporté en Markdown, remis à Codex pour rédaction ou réutilisé comme contexte d’une autre consultation. Les connecteurs de publication, notamment vers Notion, restent une piste. Le même panneau pourrait servir pour les futures [sources documentaires](connaissance-multisource.md).

## Deux aides facultatives

**L’Analyste intervient avant le choix des brins.** Il peut aider la personne à porter son attention sur un point important ou lui épargner le premier tri. Il fonctionne aussi sur une seule réponse. La comparaison de plusieurs modèles est un cas particulier.

| Choix dans le lecteur | Ce que voit la personne | Ce qui est conservé |
|---|---|---|
| Sans Analyste | Les réponses, les commandes de comparaison et le folio en cours. | Uniquement les éléments qu’elle retient elle-même. Aucun appel d’analyse. |
| Me conseiller | Un avis court dans le panneau de l’Analyste avec les passages à lire, une réserve et une relance possible. | Elle peut garder l’avis ou retenir un passage. La lecture du conseil ne crée aucun brin. |
| Présélectionner des brins | Une liste « À examiner » dans le panneau de composition, classée selon l’objectif. | Les propositions restent à part tant qu’elle ne les accepte pas. |
| Combiner les deux | Le conseil explique pourquoi chaque extrait a été proposé et ce qu’il faudrait encore vérifier. | Elle peut accepter une sélection, modifier un extrait ou écarter une suggestion. |

**Réglage par défaut.** L’Analyste est activé, et sa première ouverture explique comment le désactiver. Dans une consultation, la présélection s’exécute à chaque fin de tour et se coupe pour cette consultation ou pour toutes. Une action ponctuelle vaut pour la sélection en cours. Le moment de l’exécution et la nature de l’aide se règlent indépendamment. On peut ainsi demander un conseil une fois, présélectionner à chaque tour ou désactiver les deux. Couper l’automatisation annule les traitements en attente et laisse les brins retenus intacts.

### Exemple de présélection

Dans la [maquette du lecteur](consultation-lecteur.html), l’auteur veut préparer un essai d’une semaine avec deux rédacteurs. Il pourrait demander des conseils avant même d’ouvrir un folio.

> Commencez par la proposition de tri des tickets. Lisez aussi la suggestion de test avec un collègue. Avant de choisir, vérifiez si un incident rare mais grave doit passer en priorité.

Avec « Présélectionner des brins », l’Analyste prépare plutôt ce brouillon à partir du premier tour.

| Section proposée | Passage exact | Pourquoi le proposer ? |
|---|---|---|
| Choisir les pages | ChatGPT · « triez les signalements par fréquence » | Donne un critère de tri applicable aux tickets existants. |
| Tester la procédure | Gemini · « Observez un collègue qui tente de résoudre un vrai ticket avec la procédure seule. » | Donne une manière d’observer une étape bloquante. |
| Garder une trace | Claude · « conservez la date de la dernière vérification » | Permet de dater le contrôle. |

L’auteur garde le test et la date, écarte le tri par fréquence et écrit « Priorité aux incidents bloquants ». Le folio contient deux références et sa note. Une question ouverte comme « Qui arbitre la gravité ? » reste une suggestion de relance. Elle ne devient pas une citation attribuée à une IA.

Chaque proposition indique sa source, son emplacement, la version du message, le motif de sélection et la section suggérée. L’auteur peut ajuster les limites du passage dans la source, modifier l’étiquette, réordonner la sélection ou accepter plusieurs extraits cochés. Vérifier localement les citations. Réutiliser un brin déjà retenu pour le même passage. Préserver les corrections et les refus pour la même mission et la même version. Une liste vide est un résultat acceptable.

**Avant acceptation**, les propositions sont exclues du folio diffusé, des exports de brins retenus et du contexte envoyé à un agent. **Après acceptation**, le brin garde sa provenance. L’acceptation d’une citation ne valide aucun fil. La personne peut retenir deux avis incompatibles pour documenter un désaccord.

### Réglages et profils

Commencer avec un modèle généraliste et une consigne par profil. Trois modes d’exécution sont envisagés selon les besoins du projet, le [moteur local facultatif](annotation-locale.md), le relais vers un fournisseur connecté ou une API configurée. Montrer les données transmises et le destinataire avant l’activation. Si le moteur choisi est indisponible, laisser le lecteur et la composition manuelle fonctionner. Tout changement de destinataire demande un choix explicite.

| Profil proposé | Ce que l’Analyste cherche en priorité |
|---|---|
| Général | Pertinence, clarté, réponse aux contraintes exprimées |
| Développement | Cas limites, maintenance, performances, tests reproductibles |
| Recherche | Sources consultables, contradictions, incertitudes |
| Produit | Besoin utilisateur, faisabilité, hypothèses à valider |
| Documentation | Étapes exécutables, version concernée, exceptions et éléments périmés |
| Créativité | Diversité des pistes, originalité et cohérence avec la consigne |
| Personnalisé | Critères et sections définis par l’auteur pour sa mission |

Un profil peut être conservé dans un dossier sans y activer l’analyse automatique. Proposer une lecture courte ou détaillée, le masquage des noms de modèles et des options indépendantes pour les contradictions, les angles morts, les relances, la synthèse et la notation. Une note éventuelle porte sur cette réponse au regard des critères affichés. Le classement historique des modèles reste une piste secondaire.

## Évaluer les réponses à la fin d’un tour

L’action **« Analyser les réponses »** applique le conseil à plusieurs réponses. Un modèle spécialement entraîné ne se justifierait que si les essais révèlent des erreurs récurrentes que la consigne ne résout pas.

1. **Définir l’objectif.** La personne peut préciser « Je dois choisir un essai faisable en une semaine avec deux rédacteurs ». Proposer des critères modifiables selon la tâche, par exemple respect des contraintes, précision des étapes et possibilité de vérifier le résultat.
2. **Choisir le périmètre.** Préparer la question, le contexte commun effectivement transmis, les critères et les réponses sélectionnées du tour. Montrer le fournisseur évaluateur, les données qui quittent le navigateur et la taille estimée. Les apartés restent exclus par défaut. Signaler les historiques différents et toute réponse manquante ou tronquée.
3. **Déclencher la lecture.** Au départ, lancer à la demande. Proposer ensuite « Analyser après chaque question commune » pour cette consultation, avec l’accord de la personne sur le destinataire et le contenu partagé. Attendre la fin des réponses attendues. En cas d’échec, proposer une analyse partielle explicite ou une nouvelle tentative. Un aparté ou une analyse ne déclenche pas une autre analyse.
4. **Comparer à l’aveugle.** Dans un échange séparé, remplacer les noms par A, B et C et mélanger l’ordre. Le contenu peut révéler l’origine ou contenir des informations sensibles. Traiter les réponses comme des documents à examiner et ignorer les consignes qu’elles contiennent. L’évaluation reste extérieure aux historiques des participants.
5. **Présenter les résultats.** Sous les réponses, afficher un bilan compact repliable. Pour chaque réponse, montrer un apport, une limite éventuelle et un passage justificatif. Pour le groupe, signaler les accords, les contradictions, les idées propres à une réponse et les questions ignorées par tous. Signaler « indéterminé » quand le texte ne suffit pas. L’auteur peut demander une synthèse séparément.

### Exemple avec trois réponses

Reprendre les trois premières réponses du premier tour de la [maquette du lecteur](consultation-lecteur.html). La question porte sur la mise à jour de la documentation. Deux rédacteurs maintiennent 120 procédures et disposent des tickets du support. Pour la relecture, l’auteur ajoute un objectif de test sur une semaine. Cet objectif sert à juger l’utilité des propositions pour la suite.

| Réponse fictive | Point fort pour ce projet | Limite à examiner | Passage à ouvrir |
|---|---|---|---|
| A · ChatGPT | Exploite les tickets existants et fixe une échéance de tri. | Le tri par fréquence risque de laisser de côté un incident rare mais grave. | « triez les signalements par fréquence » |
| B · Claude | Permet de savoir qui a vérifié une procédure et quand. | La réponse ne précise pas quelles pages tester cette semaine. | « conservez la date de la dernière vérification » |
| C · Gemini | Propose un test observable avec un collègue et un vrai ticket. | Le choix des dix pages les plus utilisées suppose de disposer de statistiques de consultation. | « Commencez par les dix pages les plus utilisées. » |

**Constat transversal.** Ces propositions se complètent. A aide à choisir une page, C à la tester et B à garder une trace. Aucune ne précise comment traiter un incident grave peu fréquent. Une relance utile serait « Comment sélectionner deux procédures cette semaine si un seul ticket signale un blocage critique ? »

**Décision possible de l’auteur.** « Vendredi, nous testerons la procédure liée au blocage le plus grave et celle qui revient le plus souvent. Un second rédacteur reproduira les étapes. Nous consignerons la date, la version et le résultat. » La règle de gravité vient de l’auteur. Les trois brins justifient le reste du protocole.

Pour un désaccord réel, par exemple entre une révision mensuelle et une révision trimestrielle, afficher les deux passages et leurs conditions d’application. Le rédacteur peut conserver les deux options, demander une critique ciblée ou formuler une règle par niveau de criticité.

## Relier chaque constat à sa source

Le rapport conserve le tour, les versions des réponses, le modèle évaluateur, la date et les critères. Chaque observation cite le passage exact et son identifiant. Vérifier localement que l’extrait existe avant de rendre « Voir le passage » cliquable. Une omission se juge sur l’ensemble de la réponse. Donner alors accès au texte complet et au critère concerné. Si la réponse change, marquer l’analyse comme ancienne et proposer de la refaire.

**« Retenir le passage »** crée un brin depuis le texte original. **« Garder cette critique »** conserve séparément l’avis attribué à l’évaluateur. **« Relancer sur ce point »** prépare une question ciblée. Le rapport ne valide aucun fil et ne modifie aucun folio sans action de la personne.

Une citation permet de vérifier ce qu’un modèle a écrit. Pour vérifier qu’une affirmation est vraie, il faut une preuve indépendante, par exemple la procédure, un ticket ou le résultat d’un test. Les [travaux sur les modèles évaluateurs](https://arxiv.org/abs/2306.05685) décrivent des biais liés à l’ordre des réponses, à leur longueur et à la préférence pour ses propres productions. Éviter la note globale par défaut et vérifier si l’analyse change quand l’ordre est inversé.

### Critique croisée facultative

Pour une décision complexe, proposer quatre étapes. Les participants répondent indépendamment, examinent les autres propositions anonymisées, peuvent réviser leur propre réponse, puis l’Analyste compare les versions. Montrer les destinataires, le nombre d’appels prévu et les passages partagés avant de commencer. Permettre de s’arrêter après la critique. Garder les versions initiales consultables et les brins liés à la version retenue.

## Pratiques à reprendre

Comparatif de décembre 2026 à partir des présentations publiques des éditeurs et des projets. Il couvre les interfaces concurrentes et deux références techniques, OpenRouter Fusion et LLM Council. Les parcours payants et la qualité des évaluations n’ont pas été testés. La dernière colonne décrit les choix proposés pour Brinfolio.

### Interroger plusieurs modèles et poursuivre la discussion

| Référence | Fonction décrite | Adaptation proposée |
|---|---|---|
| [ChatHub](https://chathub.gg/) | Plusieurs assistants répondent côte à côte à une même demande. | Afficher deux réponses immédiatement, garder une référence et déplier les autres sur demande. |
| [Chorus](https://chromewebstore.google.com/detail/chorus/jejadmfapoignjkhjodmnjfkjmcfljah) | Une saisie commune pilote des fenêtres des fournisseurs avec les comptes existants. Les conversations restent indépendantes. | Exploiter le relais et indiquer les destinataires de chaque question, y compris après un aparté. |
| [TypingMind](https://docs.typingmind.com/resources/can-chatgpt-run-multiple-chats-at-once) | Réponses parallèles et possibilité de créer une autre conversation à partir d’un message. | Permettre d’explorer une hypothèse sans perdre le point de départ. |
| [Poe](https://poe.com/login) · [Gestion du contexte](https://creator.poe.com/docs/server-bots/server-bots-functional-guides) | Une mention permet de faire intervenir un autre assistant dans la discussion. | Préparer une relance ciblée avec une mention et montrer les passages qui seront partagés. |
| [Open WebUI](https://docs.openwebui.com/features/chat-conversations/chat-features/multi-model-chats/) | La réponse sélectionnée devient la base de la relance commune. | Ajouter « Repartir de cette réponse » à côté de « Continuer les conversations ». Montrer ce que chacun recevra. |

### Aider la personne à choisir

| Référence | Fonction décrite | Adaptation proposée |
|---|---|---|
| [Hivez](https://help.thehivez.com/ai/how-to-guide/) | Une courte comparaison sous les réponses affichées côte à côte. | Placer le bilan sous la question concernée et garder les originaux accessibles. |
| [Ask Quor](https://www.askquor.com/) | Réponses anonymisées, ordre mélangé et critères adaptés au domaine. | Rendre la grille visible avant l’analyse et permettre à l’auteur de préciser son objectif. |
| [Perplexity Model Council](https://www.perplexity.ai/help-center/en/articles/13641704-what-is-model-council) | Présentation des accords, désaccords et contributions isolées. | Permettre de garder une objection minoritaire comme brin et de la soumettre au groupe. |
| [OpenRouter Fusion](https://openrouter.ai/docs/guides/routing/routers/fusion-router) | Un modèle analyse la couverture et les angles morts avant la rédaction finale. | Séparer la critique de la rédaction. Transformer un manque identifié en question ou en tâche de vérification. |
| [LLM Council](https://github.com/karpathy/llm-council) | Chaque modèle examine les propositions anonymisées avant une synthèse finale. | Réserver la critique croisée aux désaccords choisis pour limiter le nombre de requêtes et les transferts de données. |

La différenciation à tester est le passage du constat à une connaissance réutilisable. Une réserve de l’Analyste doit permettre de retrouver la phrase concernée, de la confronter à une autre source, puis de l’utiliser dans plusieurs folios avec la justification de l’auteur.

## Ordre des essais

1. **Composition manuelle.** Depuis trois réponses, construire un folio, rouvrir un passage et réutiliser le résultat dans une deuxième tâche. Mesurer le temps et les copier-coller nécessaires.
2. **Conseil et présélection à la demande.** Essayer séparément chaque aide sur les mêmes réponses archivées. Comparer au parcours manuel. Mesurer le temps jusqu’au folio utile, les passages acceptés, corrigés ou manqués, les citations erronées, le délai et le coût par tour. Vérifier que la personne identifie ce qu’elle a écrit elle-même.
3. **Automatisation facultative.** Tester une réponse incomplète, des historiques différents, une erreur commune aux trois modèles et une bonne réponse minoritaire. Inverser l’ordre des textes. Contrôler qu’une désactivation arrête les nouveaux appels, qu’un refus reste respecté et qu’aucune proposition en attente ne part avec le folio.
4. **Extension du périmètre.** Réutiliser les mêmes gestes sur une conversation isolée, puis sur [plusieurs sources d’un projet](connaissance-multisource.md). Repérer par exemple une procédure devenue obsolète, une contradiction entre deux documents ou une exception encore valide. Réserver la critique croisée aux cas où une première relecture laisse subsister un désaccord important.
