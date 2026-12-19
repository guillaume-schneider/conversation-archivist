# Annotation locale pour préparer un folio

**Proposition de pilote, décembre 2026.** La personne choisit une page à rédiger ou à réviser et indique son objectif. Brinfolio cherche dans les archives locales puis propose des passages à retenir comme brins. Sur une page traitant de synchronisation, une proposition peut relever le fonctionnement général, une autre une exception propre à Brave. La personne arbitre ce qui fait foi, rattache les preuves à un fil et choisit le folio transmis à Codex. [Parcours documentaire](preparation-documentaire.md)

## Parcours et portée du traitement

Ce pilote correspond à la [présélection facultative de l’Analyste](composition-et-evaluation.md#deux-aides-facultatives). On peut demander des extraits pour un folio sans lancer une comparaison des modèles. Les mêmes règles de citation, de correction et de refus s’appliquent à une archive individuelle et à une consultation.

1. Présélectionner localement les messages et brins candidats par recherche textuelle, par exemple avec un index BM25. Montrer les résultats immédiatement. Garder les intervenants, les identifiants de messages et le voisinage utile, notamment la question précédant une réponse. Une variante ou un synonyme oublié à cette étape limite aussi les résultats du modèle.
2. À la demande, soumettre au moteur installé sur la machine un petit lot de passages, la mission et les étiquettes utiles. Pour le pilote, commencer avec huit passages candidats et un budget total de contexte de 2 048 à 4 096 tokens par appel, sortie comprise. Découper les longs messages avec leurs repères et borner la réponse à quelques propositions. Les tailles de lot sont à mesurer.
3. Demander une sortie structurée comprenant le message, la citation exacte, une étiquette proposée et une courte justification. Autoriser une liste vide. Vérifier dans Brinfolio que chaque citation se retrouve dans le message et que l’ancrage est univoque avant de la montrer. Un schéma JSON règle la forme de la réponse ; la pertinence et la validité temporelle restent à évaluer. [Sorties structurées d’Ollama](https://docs.ollama.com/capabilities/structured-outputs)
4. Laisser retenir, corriger ou écarter chaque proposition. Préserver les annotations manuelles, les refus et les brins déjà retenus pour ce passage et cette mission. Deux extraits incompatibles peuvent être présentés ensemble pour arbitrage. Le statut « Validé » relève de la personne. Le plan des fils envisage aussi des propositions par le relais des fournisseurs ; l’essai local répond au besoin d’examiner les archives sur l’appareil. Un service arrêté ou une mémoire insuffisante ramène à la recherche locale, sans envoi implicite au relais. [Plan des fils](../fils.md)

## Matériel et modèles à comparer

Commencer sur ordinateur avec un moteur local facultatif installé séparément, par exemple Ollama. Utiliser un modèle déjà installé ou proposer son téléchargement explicite. Pour cet essai de sélection courte, désactiver le raisonnement long quand le modèle le permet. Conserver la capture et la constitution manuelle de folios sur les appareils dépourvus de moteur, notamment sur mobile. [Contrôle du mode de raisonnement](https://docs.ollama.com/capabilities/thinking)

| Profil d’essai, mémoire totale indicative | Candidat | Question à trancher |
|---|---|---|
| Mobile, mémoire disponible faible ou service absent | Recherche locale et sélection manuelle | La personne peut-elle finir le folio et éventuellement le reprendre sur son ordinateur ? |
| Portable avec 8 Go, CPU seul | Qwen3 1.7B, paquet de 1,4 Go | Le classement fait-il gagner du temps une fois les suggestions inutiles écartées ? [Modèle](https://ollama.com/library/qwen3:1.7b) |
| Portable avec 16 Go, CPU ou accélération disponible | **Qwen3 4B**, paquet de 2,5 Go | Premier candidat de référence pour relier un passage à un objectif en français et en anglais. [Modèle](https://ollama.com/library/qwen3:4b) |
| Poste avec davantage de mémoire disponible ou GPU adapté | Qwen3 8B, paquet de 5,2 Go | Mesurer si la meilleure distinction entre proposition, décision et exception justifie le coût supplémentaire. [Modèle](https://ollama.com/library/qwen3:8b) |

Les tailles publiées concernent les fichiers. La RAM et la mémoire GPU nécessaires varient avec le contexte, le moteur, le placement du modèle et la concurrence avec le navigateur. Les profils sont des hypothèses de test. Au premier usage, chronométrer une requête représentative et permettre de réduire le lot ou de choisir un modèle plus léger.

## Validation et budget de performance

Comparer la recherche seule et les trois modèles sur les mêmes pages déjà documentées, avec les mêmes passages candidats, en français et en anglais. Garder quelques pages hors réglage pour l’évaluation. Inclure une proposition abandonnée, une ancienne règle encore valide sous condition et un passage utile formulé avec un autre vocabulaire. Mesurer séparément le rappel de la recherche (preuve présente parmi les candidats) et celui de l’annotation (preuve proposée au rédacteur).

Sur Windows CPU seul, un Mac à mémoire unifiée et un poste GPU, relever modèle et quantification, contexte, mémoire libre, pic RAM/VRAM, durée à froid et à chaud, délai jusqu’à la première proposition et débit sur un dossier. Comme cible initiale, viser une première proposition en moins de 5 s à chaud et huit passages traités en moins de 30 s sur le poste de référence ; ce sont des objectifs à tester. Pour un portable lent, afficher la progression, rendre l’analyse annulable et laisser la recherche utilisable. Limiter à une analyse à la fois et réutiliser les résultats pour une même mission, version de passage, consigne et version de modèle.

Choisir le plus petit modèle qui réduit effectivement le **temps humain jusqu’au folio prêt pour Codex**. Comptabiliser aussi les passages indispensables oubliés, les suggestions corrigées, les citations impossibles à ancrer et les règles obsolètes présentées comme actuelles. Si le petit modèle coûte davantage en relecture que la recherche seule, garder le mode manuel sur ce profil. Aucun résultat de benchmark Brinfolio n’est encore établi dans ce document.
