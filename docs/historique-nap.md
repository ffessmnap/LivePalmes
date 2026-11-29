# Historique de la nage avec palmes

<!-- description: Source des palmarès historiques, rapprochements de nageurs et aperçu Hosting réservé à TEST. -->

La fiche nageur affiche les Records et MPF issus de son lecteur habituel. Le bilan Équipes de France indique aussi le nombre de sélections pour les nageurs sélectionnés sans médaille. Sur TEST, le paramètre `palmares=demo` montre l’emplacement des deux bilans et ouvre un exemple fictif. L’aperçu local utilise les résultats réels et ouvre directement l’historique d’un nageur rapproché.

## Mise à jour de l’aperçu

Le fichier `historique.json` est une version des données issues du dépouillement local. Le registre des rapprochements reste dans le dossier de travail privé. Chaque entrée contient l’identifiant public NAP, les noms vérifiés, le sexe et l’année de naissance. Un rapprochement ambigu doit être résolu avant réexport. Une identité historique conserve sa fiche même quand aucun identifiant NAP n’est connu.

Pour actualiser le lot, produire l’aperçu Web depuis le projet de dépouillement, puis exécuter depuis la racine de LivePalmes.

```text
python tools/preparer-historique-nap.py chemin/vers/apercu-web.html chemin/prive/vers/rapprochements.json --output dossier-local/historique-nap-test
```

Contrôler la liste des rapprochements, les compteurs par nageur et les liens vers les pièces. Le fichier public porte uniquement l’année de naissance. Les bilans générés contiennent les compteurs et la destination du lien. Le générateur utilise Node.js et le navigateur de vérification pour reprendre les sélections de l’historique, avec une seule entrée par édition même si plusieurs preuves ou alias la mentionnent. Les justificatifs d’identification restent dans le registre de travail. Une fusion d’alias doit préciser l’identité historique conservée et les identités rapprochées.

## Lectures et publication

Dans l’aperçu local, la fiche sélectionnée effectue au plus une lecture statique du bilan par identifiant, y compris si les Records et MPF terminent leur chargement après la fiche. La démonstration sur TEST ne demande aucune lecture de palmarès. Le détail de l’historique se charge à l’ouverture de sa page. Les lectures NAP et Firestore suivent le parcours habituel.

Le dépôt étant public, le lot de résultats réels se prépare hors du dépôt. Pour le publier sur TEST, il faut valider un canal de remise privé puis vérifier le lot sur le site TEST. La mise en ligne publique exige la validation de l’aperçu, des rapprochements et des liens de protocoles.
