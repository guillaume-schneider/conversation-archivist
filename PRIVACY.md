# Règles de confidentialité — Brinfolio

Dernière mise à jour le 20 décembre 2026

Brinfolio est une extension de navigateur qui archive les conversations que vous avez avec ChatGPT, Claude, Gemini, DeepSeek, Perplexity et Mistral. Cette page explique quelles données elle traite, où elle les garde et ce qu’elle n’en fait pas.

## En bref

Avec « Nouvelle consultation », chaque site sélectionné reçoit la question que vous saisissez dans sa propre conversation. Brinfolio conserve une copie locale distincte des questions, réponses et décisions de la consultation. Supprimer une archive laisse cette copie en place. Pour l’effacer, ouvrez la consultation et choisissez « Dissocier ». Les conversations sources restent sur les sites et dans les archives. La comparaison et le brouillon de composition sont inclus dans le ZIP de consultation et dans les sauvegardes et synchronisations configurées. Les décisions et les échanges avec l’Analyste ne vont dans le ZIP que si vous cochez « avec l’Analyste ». Ils vont dans les sauvegardes et synchronisations tant que « Inclure l’Analyste dans les sauvegardes et synchronisations » reste cochée. Dissocier propage la suppression lors de la synchronisation suivante. Les ZIP déjà exportés restent en votre possession.

- L’extension n’a pas de serveur. Son auteur ne reçoit aucune de vos données.
- Vos archives restent dans votre navigateur, et dans les copies que vous choisissez vous-même : un dossier de votre ordinateur, ou votre propre Google Drive.
- Aucune statistique d’usage, aucune publicité, aucune revente.

L’option « Analyste », affichée par défaut et désactivable dans les paramètres, prépare localement un brouillon qui peut contenir des réponses de plusieurs sites. Vous pouvez modifier ce texte et choisir le destinataire. Lorsque vous cliquez sur « Envoyer », le site choisi reçoit le contenu du brouillon dans une conversation séparée. Cette conversation, les brins et les folios suivent les réglages de sauvegarde et de synchronisation habituels. Supprimer la consultation ne les efface pas. Masquer l’Analyste conserve ses échanges. Un contenu déjà envoyé reste soumis aux règles du site qui l’a reçu.

Le **bilan de fin de tour** est la seule chose que Brinfolio envoie sans clic de votre part : à la fin de chaque tour d’une consultation, la question et les réponses du tour partent au moteur du bilan, qui propose des passages à retenir. Ce moteur est annoncé sous le titre de la consultation. Par défaut, ce n’est qu’un modèle installé sur votre ordinateur, et sans lui aucun bilan n’est fait ; jamais un site. Une API ne peut le faire que si vous l’autorisez dans « Paramètres → Analyste ». Si le moteur choisi n’est plus disponible, le bilan s’arrête et le dit, sans en prendre un autre. Il se coupe pour une consultation, sous son titre, ou pour toutes, dans les paramètres ; masquer l’Analyste le coupe aussi. Le bilan est gardé avec la consultation et suit le réglage « Inclure l’Analyste dans les sauvegardes et synchronisations ».

Dans le lecteur d’une conversation, « ✧ Analyste » fonctionne de même : le brouillon ne contient que ce que vous y mettez (un passage, une partie ou la totalité de la conversation, vos brins ou vos décisions), et le site choisi ne le reçoit qu’au clic sur « Envoyer », dans une conversation séparée. Ce dialogue est gardé dans votre navigateur à côté de la conversation, dans `analyses.json` pour les sauvegardes et synchronisations, selon le réglage « Inclure l’Analyste dans les sauvegardes et synchronisations ». Les exports d’une conversation restent bruts, sauf si vous cochez « avec l’Analyste » (Markdown, Format IA et ZIP).

## Données traitées

- **Les conversations que vous archivez** : leur texte, leurs images et pièces jointes, leurs sources et leur titre. L’extension les lit sur la page de ChatGPT, Claude, Gemini, DeepSeek, Perplexity ou Mistral quand vous cliquez « Enregistrer dans les archives », ou quand vous mettez à jour une archive.
- **Vos réglages** : dossiers et tags de vos archives, choix de la base, préférences de synchronisation.
- **Les sessions de Claude Code que vous importez** : les fichiers que vous choisissez, lus dans le navigateur, ou, si vous activez « Archiver mes sessions Claude Code », celles des projets cochés, que le programme de la base centrale lit dans `~/.claude/projects` (et nulle part ailleurs) à chaque synchronisation. Ce qu’ils contiennent (vos demandes, les réponses de l’agent, les commandes lancées et ce qu’elles ont rendu, raccourci) est gardé comme une archive, avec le nom du dossier de travail et sa branche git.
- **Les messages que vous envoyez depuis l’extension** (« Répondre », « Nouvelle conversation ») : ils sont transmis au site que vous avez choisi (ChatGPT, Claude, Gemini, DeepSeek, Perplexity ou Mistral), dans une fenêtre de ce site, exactement comme si vous les tapiez sur sa page. « Tirer les fils » envoie de même, au site choisi, une conversation archivée et les fils validés ou à vérifier de son dossier : le texte entier est montré, et modifiable, avant de partir.
- **Les moteurs que vous déclarez** (« Paramètres → Moteurs ») : leur nom, leur genre, leur site ou leur adresse, leur modèle, gardés et copiés dans `moteurs.json` avec vos sauvegardes. Un moteur « modèle local » (Ollama, LM Studio…) reçoit ce que vous lui envoyez, à l’adresse que vous avez indiquée, par exemple `http://localhost:11434/v1` : sur cette adresse, rien ne quitte votre ordinateur. Ses réponses sont gardées dans votre navigateur avec la consultation ou le dialogue de l’Analyste. Si la base centrale est installée, c’est elle qui transmet la demande à cette adresse, et à aucune autre. Dans une conversation gardée dans Brinfolio, si vous choisissez ensuite un site (Claude, ChatGPT, Gemini, DeepSeek, Perplexity, Mistral) pour répondre, ce site reçoit, avec votre question, les messages de la conversation qu’il n’a pas encore vus, réponses des autres moteurs comprises : c’est vous qui le choisissez, à chaque message.
- **Les moteurs à clé d’API** (Anthropic, OpenAI, Mistral, OpenRouter…) : ce que vous leur envoyez (la question et la conversation qui la précède) part chez ce service, à l’adresse indiquée, avec votre clé, et il vous le facture selon ses conditions. La clé est gardée dans le navigateur où vous l’avez saisie (`chrome.storage.local`), et nulle part ailleurs : ni dans `moteurs.json`, ni dans les sauvegardes, ni sur Drive, ni dans la base centrale, ni dans les exports. Un moteur arrivé d’un autre navigateur s’affiche « clé à saisir sur cet appareil ». La page des archives ne peut joindre que les services nommés dans sa règle de sécurité : Anthropic, OpenAI, Mistral, OpenRouter, Groq, DeepSeek, xAI et l’API Gemini de Google ; le navigateur vous demande l’accès à chacun quand vous enregistrez un tel moteur. Un autre service n’est joint que par la base centrale : elle reçoit alors la clé avec chaque demande, l’ajoute à la demande, et ne la garde pas. « Oublier la clé de cet appareil » l’efface. Les tokens que chaque réponse a coûtés, tels que le service les compte, sont notés avec la réponse et dans un compte mensuel par moteur, gardé dans ce navigateur seulement.

## Où sont gardées les données

- **Dans votre navigateur**, dans le stockage de l’extension (IndexedDB), sur votre ordinateur.
- **Selon votre choix**, une copie va aussi :
  - dans un dossier de votre ordinateur que vous avez choisi, ou dans `Téléchargements/Conversation Archivist` ;
  - dans la base centrale, un programme installé sur votre ordinateur qui n’écrit que dans son dossier et ne communique avec aucun serveur, sauf, à votre demande, avec l’adresse d’un moteur que vous avez déclaré (avec sa clé d’API, si c’est un service que la page ne peut pas joindre elle-même) ;
  - dans votre Google Drive, si vous vous y connectez (voir ci-dessous).

Supprimer l’extension efface les archives gardées dans le navigateur ; les copies que vous avez choisies restent là où elles sont.

## Google Drive

Si vous choisissez Google Drive comme base, l’extension vous demande, par la fenêtre de connexion de Google, l’accès `drive.file`. Avec cet accès, elle ne voit et ne modifie **que les fichiers qu’elle a créés elle-même**, dans le dossier « Conversation Archivist » de votre Drive. Elle n’a accès à aucun autre fichier de votre Drive.

- Les archives sont envoyées directement de votre navigateur à votre Drive, par l’API de Google. Elles ne passent par aucun autre serveur.
- Le jeton d’accès que Google remet à l’extension est gardé dans le stockage de l’extension, sur votre ordinateur, et n’est transmis qu’à Google.
- L’utilisation et le transfert à toute autre application des informations reçues des API Google respectent les [règles relatives aux données utilisateur des services d’API Google](https://developers.google.com/terms/api-services-user-data-policy), y compris les exigences d’utilisation limitée (« Limited Use »). Ces informations ne servent qu’à copier et synchroniser vos archives dans votre Drive.

Pour arrêter : choisissez une autre base dans « Paramètres › Changer de base ». Pour retirer l’accès donné à l’extension : https://myaccount.google.com/permissions. Les fichiers déjà écrits restent dans votre Drive, où vous pouvez les supprimer.

## Permissions du navigateur

- Accès à chatgpt.com, claude.ai, gemini.google.com, chat.deepseek.com, www.perplexity.ai et chat.mistral.ai : lire les conversations à archiver, et y envoyer les messages que vous écrivez depuis l’extension.
- Accès aux hébergeurs d’images de Google (lh3.googleusercontent.com, lh3.google.com) : copier les images des conversations Gemini.
- Téléchargements : écrire la copie dans `Téléchargements/Conversation Archivist`, si vous la choisissez.
- Messagerie native : parler à la base centrale installée sur votre ordinateur, si vous l’installez.

La base centrale installe aussi un serveur MCP, que vous pouvez brancher à Claude Code ou à un autre agent. Il lit, sur votre disque, les fils de la base et les passages qui les appuient, sans rien écrire. Ce que l’agent en lit peut alors partir chez le service qui fait tourner son modèle, selon les règles de ce service. Rien ne passe par l’extension ni par son auteur.
- Identité et www.googleapis.com : se connecter à Google Drive et y écrire, si vous le choisissez.
- Alarmes et document hors écran : synchroniser en arrière-plan.

## Contact

Pour toute question sur ces règles : CONTACT_A_RENSEIGNER
