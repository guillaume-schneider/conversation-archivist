# Capturer des fixtures anonymisees

Dans DevTools Console, sur une conversation de test sans donnees personnelles:

```js
copy(document.querySelector("main")?.outerHTML ?? document.body.outerHTML)
```

Coller ensuite le resultat dans un fichier sous `tests/fixtures/`.

Avant de committer une fixture:

- remplacer les noms propres;
- supprimer les tokens, emails, liens prives et identifiants;
- garder les attributs structurels utiles;
- conserver quelques exemples de code, tableau, source et fichier.
