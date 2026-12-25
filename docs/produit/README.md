# Brinfolio · Documentation produit

**Ambition.** Faire de Brinfolio un pipeline de connaissance personnel ou d’équipe. Les conversations IA en sont la première entrée. La personne choisit les passages utiles, formule ce qu’elle en retient et décide ce qui sort vers un agent, un assistant ou sa base documentaire. Elle garde les sources et peut réutiliser le même travail pour plusieurs destinataires.

| Question | Où lire |
|---|---|
| Que doit-on pouvoir extraire et emporter ? | [Vision et modèle de connaissance](connaissance.md) |
| Comment une source alimente-t-elle plusieurs outils ? | [Entrées, transformation et sorties](connaissance-multisource.md#entrées-transformation-et-sorties) |
| Comment appliquer les brins, fils et folios à d’autres sources et domaines ? | [Enseignements de Readwise et revue de projet multisource](connaissance-multisource.md) |
| Que veulent dire brin, folio, Retenir ? Comment passe-t-on de l’information à la connaissance ? | [Vocabulaire et couches](connaissance.md#vocabulaire) |
| Comment les brins sont-ils construits dans le code ? | [Plan de mise en œuvre](../brins.md) |
| Que permettent déjà les brins, fils et folios pour préparer une documentation avec Codex ? | [Parcours actuel, sélection des sources et essai multisource](preparation-documentaire.md) |
| Comment alimenter la base pendant une conversation ? | [Classement automatique et gestes dans la conversation](connaissance.md#alimenter-la-base-pendant-la-conversation) |
| Comment reprendre un brin dans une autre IA ? | [La surcouche comme point d’entrée quotidien](connaissance.md#la-surcouche-comme-point-dentrée-quotidien) |
| Comment poser une question à plusieurs modèles, puis approfondir une seule réponse ? | [Consultations](consultations.md) · [Maquette dans le lecteur](consultation-lecteur.html) · [Vue par question](consultation.html) |
| Comment critiquer ou distiller une conversation sans encombrer le lecteur ? | [Analyste proposé d’emblée et désactivable, consultations, vérification et distillation](analyste.md) |
| Comment composer mon document avec ou sans l’Analyste ? | [Composition manuelle, conseil et présélection de brins](composition-et-evaluation.md) |
| Comment discuter d’un passage et retrouver mes décisions ? | [Dialogue et mémoire de l’Analyste](composition-et-evaluation.md#dialoguer-avec-lanalyste) · [Maquette interactive](consultation-lecteur.html) |
| Comment les concurrents comparent-ils les réponses et que reprendre ? | [Comparatif des consultations multi-IA](composition-et-evaluation.md#pratiques-à-reprendre) |
| Quel problème résoudre en premier ? Comment vérifier que cela aide ? | [Usages et feuille de route proposée](usages.md) |
| Comment confier une mission à un agent avec le contexte du projet ? | [Distribution du contexte aux agents](connaissance.md#distribuer-le-contexte-du-projet-à-des-agents) |
| Quelles fonctions lancer d’abord et quand étendre la couverture ? | [Priorités produit, Perplexity et mobile](priorites.md) |
| Pourquoi choisir cet outil ? Qui pourrait payer et pour quoi ? | [Positionnement, concurrence et monétisation](positionnement.md) |
| Sortir de l’extension, web, mobile, Cloud géré vs self-hosted et modèles économiques ? | [Plateformes, déploiement et modèle économique](plateformes-et-modele.md) |
| Quelle stratégie face à Msty Studio, Guru et Obsidian, et quels fondements scientifiques pour Brin–Fil–Folio ? | [Stratégie produit, fondements du modèle et veille concurrentielle](synthese-strategique.md) |
| Comment réutiliser la R&D mémoire pour la capitalisation semi-automatique (Brins, Fils, Folios) ? | [Capitalisation assistée](../capitalisation-assistee.md) |
| Comment faire évoluer l’architecture vers des plugins et isoler le relais web en plugin privé ? | [Plugins et évolution d’architecture](../plugins-et-architecture.md) |
| D’où vient le nom ? Que reste-t-il à faire sur le logo ? | [Identité : nom et logo](identite.md) |

## Point de départ

Le [pilote d’annotation locale](annotation-locale.md) détaille les modèles candidats, le mode de recherche sans IA et les critères de performance pour préparer un folio sur différents appareils.

Le produit actuel archive des conversations ChatGPT, Claude et Gemini. La recherche ouvre le message correspondant. Les dossiers, les tags et la mise à jour des conversations permettent de suivre un projet dans le temps. Une réponse modifiée peut conserver son ancien texte. Le ZIP réimportable rassemble la conversation, ses ressources disponibles et le rapport d’extraction. Le « Format IA » prépare une conversation pour un autre modèle. Le lecteur permet aussi de poursuivre une conversation ou d’en ouvrir une nouvelle. [Fonctionnement actuel](../../README.md)

Le lecteur permet de retenir des brins et la bibliothèque d’en composer des folios. La copie de travail comprend aussi les fils et le contexte du dossier. La prochaine hypothèse à tester concerne la préparation des sources pour une page de documentation, y compris dans une équipe utilisant un seul assistant. L’ordre de développement et le tarif restent ouverts. [Brins et folios](../brins.md) · [Fils](../fils.md) · [Schéma actuel](../schema.md) · [Architecture](../architecture.md)
