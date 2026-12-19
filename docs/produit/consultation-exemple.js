// Données fictives partagées entre les deux maquettes locales.
const models = ["ChatGPT · A", "Claude · B", "Gemini · C", "ChatGPT · D", "Gemini · E"];
// Variante longue du premier tour pour essayer la grille avec des réponses de tailles différentes.
const longExamples = {
  0: [
    "Pour commencer, prenez les tickets résolus au cours des deux dernières semaines. Rassemblez ceux qui concernent la même manipulation, même si les utilisateurs emploient des termes différents. Un problème décrit comme « facture introuvable » peut correspondre à la même étape qu’une demande d’export PDF.",
    "Relevez ensuite la version du produit, le rôle de la personne et la dernière étape réussie. Ces trois repères vous aideront à distinguer un changement d’écran d’un problème de droits. Il serait dommage de modifier une procédure correcte pour tous les utilisateurs à cause d’un cas particulier.",
    "Le premier rédacteur reprend alors la procédure sans avoir accès à la résolution du ticket. Il suit les étapes, note les termes ambigus et indique le moment précis où il hésite. Son collègue compare ensuite ses observations aux manipulations du support.",
    "Quand une différence est confirmée, modifiez uniquement le passage concerné. Conservez un exemple pour la version précédente si elle est encore utilisée. Pensez à mettre à jour les renvois dans les autres pages qui décrivent la même manipulation.",
    "La semaine suivante, lisez les nouveaux tickets concernant cette procédure. Si les utilisateurs bloquent toujours au même endroit, vérifiez que le moteur de recherche interne leur propose bien la page corrigée.",
    "À la fin du mois, faites un bilan avec le support. Combien de pages ont été corrigées ? Combien de clients ont reçu la nouvelle procédure ? Quel passage continue de provoquer une demande d’aide ? Utilisez ces réponses pour préparer le prochain cycle."
  ],
  2: [
    "Préparez un scénario court en partant du résultat que le client veut obtenir. Pour tester une procédure d’export, donnez au lecteur un compte de démonstration et demandez-lui de récupérer les factures du trimestre en PDF.",
    "Pendant l’essai, évitez de guider le collègue. Notez le premier mot qu’il cherche, la rubrique qu’il choisit et les éventuels retours en arrière. Ces indices montrent souvent qu’une page est difficile à trouver alors que ses instructions sont exactes.",
    "À la fin de la séance, demandez-lui de montrer la phrase qui l’a le plus aidé et celle qui aurait mérité un exemple. Gardez les formulations qu’il emploie, elles peuvent enrichir les titres et les mots-clés.",
    "Refaites le test avec une deuxième personne après correction. Si elle atteint le résultat attendu sans question complémentaire, consignez la date et la version de la procédure dans le dossier du projet."
  ],
  4: [
    "Le formulaire peut rester très court. Préremplissez la page concernée et le numéro de l’étape, puis laissez le lecteur décrire ce qu’il observait. Il doit pouvoir envoyer son retour sans interrompre sa lecture.",
    "Distinguez les signalements liés à une étape ambiguë, à une option absente et à une erreur du logiciel. Un rédacteur peut traiter directement la première catégorie et demander une reproduction au support pour les deux autres.",
    "Chaque vendredi, examinez les signalements regroupés et ouvrez un ticket pour chaque correction à publier. Associez la page à ce ticket pour que les deux rédacteurs voient les travaux déjà engagés.",
    "Une fois la correction publiée, demandez à un membre du support de vérifier que la page révisée résout la difficulté initiale. Gardez une trace de son retour avec la date de publication."
  ]
};
const turns = [
  {
    title: "Comment garder notre documentation à jour ?",
    info: "Départ commun · Même extrait du folio envoyé aux cinq modèles",
    answers: [
      "Reliez les procédures aux tickets qui les concernent. À chaque résolution, demandez si une instruction a manqué ou induit le client en erreur.|Le vendredi, triez les signalements par fréquence et confiez les deux premiers à un rédacteur.",
      "Faites relire les procédures au moment où le produit change. Chaque demande de modification peut mentionner les pages à vérifier.|Pour les versions déjà livrées, conservez la date de la dernière vérification et le nom de la personne qui a testé les étapes.",
      "Commencez par les dix pages les plus utilisées. Observez un collègue qui tente de résoudre un vrai ticket avec la procédure seule.|Notez le premier endroit où il hésite, corrigez cette étape et refaites le test.",
      "Intégrez une revue courte à la permanence du support. Chaque semaine, un rédacteur examine trois tickets rouverts.|Pour chaque ticket, indiquez si le problème vient du produit, du diagnostic ou de la procédure.",
      "Ajoutez un bouton « Cette étape ne fonctionne plus » sous chaque procédure. Joignez le numéro de version au signalement.|Regroupez les retours sur une même étape pour éviter de traiter plusieurs fois la même correction."
    ]
  },
  {
    title: "Comment repérer une procédure obsolète ?",
    info: "Aparté · Seul Claude a reçu cette relance",
    answers: {1: "Cherchez les étapes que le support contourne en pratique. Comparez les instructions publiées au dernier ticket résolu sur la même version.|Une page ancienne peut rester exacte. Marquez uniquement les différences reproduites par un rédacteur."}
  },
  {
    title: "Quel essai peut-on mener en une semaine ?",
    info: "Historiques différents · Claude a reçu une relance supplémentaire au tour 2",
    answers: [
      "Étiquetez les tickets pendant cinq jours. Vendredi, vérifiez si les deux erreurs les plus signalées ont une cause commune.|Mesurez le temps de tri et le nombre de corrections publiables.",
      "Reprenez les contournements du support évoqués plus haut. Lundi, choisissez trois procédures et retrouvez un ticket récent par version.|Faites reproduire chaque écart par le second rédacteur. Vendredi, publiez les corrections confirmées.",
      "Choisissez une procédure très consultée. Faites-la essayer lundi par deux collègues puis corrigez les passages ambigus.|Jeudi, faites-la essayer par deux autres personnes et comparez les hésitations.",
      "Réservez vingt minutes par jour à la lecture des tickets rouverts. Classez les causes avec un membre du support.|À la fin de la semaine, calculez le nombre de cas qu’une meilleure procédure aurait pu prévenir.",
      "Testez le bouton de signalement sur cinq pages. Pendant une semaine, demandez à l’équipe de noter les étapes bloquantes.|Vérifiez si les retours permettent de reproduire le problème sans entretien complémentaire."
    ]
  }
];
