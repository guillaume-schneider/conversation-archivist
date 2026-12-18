# Activer Google Drive — préparation côté auteur

Cette préparation se fait **une seule fois, par l’auteur de l’extension**. Les utilisateurs, eux, n’ont qu’à cliquer « Google Drive » dans « Paramètres › Changer de base » et à accepter dans la fenêtre de Google.

Google n’autorise aucune application à utiliser l’API Drive sans être déclarée chez lui : c’est cette déclaration qui produit l’**ID client** livré avec l’extension. La console Google Cloud renomme parfois ses menus ; prenez le libellé le plus proche.

## 1. Créer le projet

1. Ouvrir https://console.cloud.google.com/projectcreate.
2. Nom : `Conversation Archivist`, puis **Créer**.
3. Vérifier en haut de la page que ce projet est sélectionné.

## 2. Activer l’API Google Drive

Ouvrir https://console.cloud.google.com/apis/library/drive.googleapis.com, puis **Activer**.

## 3. Configurer l’écran de connexion (Google Auth Platform)

1. Ouvrir https://console.cloud.google.com/auth/overview, puis **Commencer**.
2. Informations sur l’application : nom `Conversation Archivist`, e-mail d’assistance.
3. Cible : **Externe**.
4. Coordonnées : votre adresse.
5. Accepter les conditions, puis **Créer**.

## 4. Déclarer l’accès à Drive

1. Menu **Accès aux données**, puis **Ajouter ou supprimer des niveaux d’accès**.
2. Filtrer sur `drive.file`, cocher `.../auth/drive.file`, puis **Mettre à jour** et **Enregistrer**.

`drive.file` ne donne accès qu’aux fichiers créés par l’extension. C’est un accès non sensible : Google ne demande pas de vérification de l’application pour lui.

## 5. Branding : obligatoire avant la mise en production

Sans ces informations, « Publier l’application » refuse avec ce message : « Pour passer l’application en mode de production externe, il est nécessaire de fournir un nom d’application valide, une adresse e-mail d’assistance, l’URL de la page d’accueil et l’URL de la page présentant les règles de confidentialité ».

Menu **Branding** (ou « Personnalisation de la marque ») :

| Champ | Valeur |
|---|---|
| Nom de l’application | `Conversation Archivist` |
| E-mail d’assistance utilisateur | votre adresse |
| Logo | facultatif ; le laisser vide évite une vérification de la marque |
| Page d’accueil de l’application | l’adresse de la page publique, ci-dessous |
| Règles de confidentialité | l’adresse de la page des règles, ci-dessous |
| Conditions d’utilisation | facultatif |
| Domaines autorisés | le domaine de ces pages, par exemple `<compte>.github.io` |
| Coordonnées du développeur | votre adresse |

Puis **Enregistrer**.

**Des pages publiques sans publier le projet.** Google doit pouvoir ouvrir ces deux adresses, mais elles n’ont pas besoin du code. Créer un petit dépôt public à part, par exemple `conversation-archivist-site`, avec seulement une page d’accueil et les règles de confidentialité (le contenu de `PRIVACY.md`, son contact renseigné), et y activer GitHub Pages (Settings › Pages › branche `main`). Les adresses deviennent `https://<compte>.github.io/conversation-archivist-site/` et `…/privacy.html`. Le dépôt du projet reste privé. Une page Google Sites ou Notion publique convient aussi.

**Pas encore de pages ?** Rester en mode test (étape 6, variante) : il ne demande ni page d’accueil ni règles de confidentialité.

## 6. Publier

Menu **Audience**, puis **Publier l’application**, et confirmer « En production ». N’importe quel compte Google peut alors se connecter.

**Variante, rester en test.** Ajouter les adresses autorisées dans « Utilisateurs test » : seules elles peuvent se connecter, et l’autorisation expire au bout de 7 jours. L’extension affiche alors « Google Drive : connexion à refaire », et un clic rouvre la fenêtre de Google.

## 7. Créer l’ID client

1. Menu **Clients**, puis **Créer un client**.
2. Type : **Application Web**. Nom : `Conversation Archivist`.
3. **URI de redirection autorisés** : un par identifiant d’extension, de la forme

   ```
   https://<identifiant de l’extension>.chromiumapp.org/
   ```

   L’identifiant s’affiche dans `brave://extensions`, `chrome://extensions` ou `edge://extensions`, en mode développeur. Une extension chargée « non empaquetée » a un identifiant par navigateur : ajouter chacun. Publiée sur le Chrome Web Store, elle a le même partout, et un seul URI suffit.
4. Laisser « Origines JavaScript autorisées » vide, puis **Créer**.
5. Copier l’**ID client**, qui se termine par `.apps.googleusercontent.com`. Le code secret du client ne sert pas et doit rester privé.

## 8. Livrer l’ID avec l’extension

- Soit l’inscrire dans `BUILT_IN_CLIENT_ID`, dans `src/library/gdrive.ts`. L’ID client n’est pas un secret : il peut être commité.
- Soit le donner au build : `GOOGLE_CLIENT_ID=….apps.googleusercontent.com npm run build`.

Puis `npm run build`, et recharger l’extension. Sans ID, l’option Google Drive reste grisée.

## Dépannage

- **`redirect_uri_mismatch`** : l’URI de ce navigateur manque dans le client (étape 7), ou Google ne l’a pas encore pris en compte. Cela peut prendre quelques minutes.
- **`access_denied` ou « accès bloqué »** : l’application est en test et ce compte n’est pas dans « Utilisateurs test » (étape 6).
- **Un nouveau navigateur** : ajouter son URI au client existant (Clients, puis modifier le client) ; rien d’autre à refaire.
