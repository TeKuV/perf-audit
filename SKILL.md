---
name: perf-audit
description: Audit et optimisation des performances d'une application web, fondés sur des mesures, avec un verdict prouvé pour chaque point (cache, CDN, load balancer, index, N+1, pooling, pagination, images, lazy loading, squelettes, debounce, code splitting, minification, compression, Lighthouse, dépendances inutilisées), plus la vérification et, si besoin, l'installation de Google Analytics. À utiliser dès que l'utilisateur demande d'optimiser, d'accélérer ou d'auditer un site ou une application, donne une liste d'optimisations à appliquer, parle de Lighthouse, Core Web Vitals, LCP, TBT, temps de chargement, poids des pages, requêtes lentes ou montée en charge, ou veut savoir si une optimisation a vraiment servi ou si une régression, un test rouge ou une CI en échec vient bien de son changement. Use for any request to optimize, speed up or audit web performance, even if the user only pastes a checklist.
---

# Audit de performance

Une liste d'optimisations décrit des remèdes, pas les problèmes du projet. La plupart des points sont souvent déjà en place ou inutiles à cette échelle. Ce skill sert à trouver ce qui a un effet réel, à le prouver, et à dire franchement le reste, y compris quand le score ne bouge pas.

## Choisir le mode

- **Optimisation** (par défaut) : les étapes 1 à 6.
- **Audit sans modification** (« audite », « je ne veux rien modifier ») : étapes 1, 2, 3 et 6, sans toucher au code du projet.
- **Sans exécution possible** (ni build, ni serveur, ni base) : suis le plan statique de [references/grille.md](references/grille.md), et n'utilise que le verdict « Non mesuré » pour ce que le code seul ne peut pas prouver.

## Déroulé

### 1. Identifier la cible
- Si le dossier contient plusieurs projets, choisis celui que désignent la demande, la configuration de lancement et le travail récent, et annonce ton choix. Signale les autres projets où certains points auraient plus de sens.
- Lis la stack, le déploiement (Docker, proxy, nombre d'instances) et l'état de git. Si le dossier n'est pas un dépôt, dis-le et continue. Pour modifier, si la PR de la branche est fusionnée, repars de la base à jour sur une nouvelle branche.
- En audit seul, ne touche pas à la copie de travail : si elle est en retard, extrais la base dans un dossier temporaire (`git archive origin/main | tar -x -C <dossier>`).

### 2. Mesurer avant de modifier
Sans point de départ, on ne peut rien affirmer ensuite. Mesure sur un **build de production** : le mode dev fausse tout. Fournis-lui les vraies variables d'URL (site, i18n), sinon des erreurs console factices apparaissent dans Best Practices.

- `node <skill>/scripts/probe.mjs <origine> <chemins...>` : temps, poids, en-têtes de cache, 304, CSP à nonce, scripts bloquants.
- `node <skill>/scripts/lighthouse-ab.mjs --a <origine> --paths /,/contact --runs 1` : premier repérage. Lis ensuite dans les rapports JSON `network-requests` (doublons, ordre de chargement), `image-delivery-insight`, `unused-javascript`, `errors-in-console` et `long-tasks`.
- `npx --yes autocannon -c 20 -d 8 <origine>/` : capacité réelle d'une instance, à relier au trafic attendu.
- Base de données : nombre réel de lignes (`count(*)`, car `n_live_tup` peut valoir 0 à tort), `EXPLAIN ANALYZE` des requêtes suspectes, index existants, connexions ouvertes.

Si un service manque, dis ce qui n'a pas pu être mesuré au lieu d'en déduire un résultat.

### 3. Rendre un verdict sur chaque point
Passe en revue chaque point demandé, ou tous ceux de la grille si la demande est générale. Lis [references/grille.md](references/grille.md) : pour chaque point, elle donne comment vérifier et quand c'est utile, ainsi que les pièges connus. Selon la stack, lis aussi [references/laravel.md](references/laravel.md) ou [references/nuxt.md](references/nuxt.md).

Chaque point reçoit un verdict et une preuve (mesure ou `fichier:ligne`) :
- **À faire** : effet mesurable attendu.
- **Déjà en place** : vérifié par l'observation (un 304 obtenu plutôt qu'une ligne de configuration lue). Si tu n'as que lu le code, ajoute « (lecture du code) ».
- **Inutile ici** : avec le chiffre qui le montre et le seuil à partir duquel ça changerait.
- **Non mesuré** : le code ne permet pas de conclure ; indique la commande ou la requête qui trancherait.
- **Non fait, décision requise** : infrastructure, coût, compte externe ou changement de DNS.

Ajoute toujours le point **Google Analytics**, même s'il n'est pas demandé : vérifie si le site y est connecté (section « Google Analytics » de la grille). S'il ne l'est pas, installe-le à l'étape 4 (hors audit sans modification), derrière un bandeau de consentement ; sans identifiant de mesure connu, demande-le plutôt que d'en inventer un.

Quand une liste demande un point inutile, explique-le et propose de le faire quand même : la décision revient à l'utilisateur. Une demande explicite maintenue après explication se réalise.

### 4. Implémenter le plus rentable
Commence par ce que les mesures désignent, et fais le plus petit changement qui règle le problème. Réutilise ce que le framework fournit avant d'ajouter une dépendance ou du code. Vérifie les effets de bord : invalidation de cache, rendu serveur, pages 404, multilangue.

### 5. Prouver le résultat
**Une seule passe Lighthouse ne prouve rien.** Le TBT d'une page inchangée peut varier d'un facteur 10 selon la charge. Si un résultat surprend, y compris s'il semble mauvais, ne conclus pas avant d'avoir comparé proprement :

1. Construis les deux versions dans deux dossiers (build du code d'origine et build du code modifié), puis lance-les sur deux ports.
2. Lance `lighthouse-ab.mjs --a <avant> --b <après> --paths ... --runs 5`, en y incluant une page dont le code n'a pas changé : c'est le témoin du bruit.
3. Compare d'abord les grandeurs stables (poids, requêtes, doublons), puis les médianes. Un écart de score à l'intérieur de la dispersion n'est pas un gain ni une régression.

Compte environ 1 minute par audit (pages x versions x passes) : lance le script en arrière-plan. Ferme les onglets et tâches lourdes pendant la mesure.

**Une dégradation n'est pas forcément la tienne.** Avant d'attribuer à ton changement une mesure qui empire, un test qui casse ou une CI rouge, rejoue-les sur la base :

1. Commite ton travail, puis `git checkout --detach origin/<base>` dans la même copie : les dépendances déjà installées restent utilisables, rien à réinstaller.
2. Relance exactement la même commande, sur un échantillon suffisant pour conclure.
3. Reviens sur ta branche, et vérifie que l'arbre est propre et le HEAD intact.

Si la base échoue pareil, le problème préexiste : dis-le, nomme les fichiers concernés, et ne le corrige pas dans cette branche sans que l'utilisateur le demande. S'il n'apparaît que sur ta branche, il est à toi. Tant que tu n'as pas fait cette comparaison, tu n'as pas de verdict, seulement une présomption : « aucun échec n'est dans les fichiers que j'ai touchés » n'en est pas une preuve.

Avant même d'en arriver là, sépare « la commande a échoué » de « elle n'a pas tourné » :
- Un job de CI terminé en quelques secondes sans aucune étape exécutée est un échec d'infrastructure (facturation, quota, runner indisponible), pas un échec de code : lis son annotation avant de toucher une ligne, et ne pousse pas de commit pour « réparer » ça.
- Le code de sortie doit être celui de l'outil, pas celui du dernier `echo` ni de l'enveloppe qui l'a lancé en arrière-plan. Fie-toi à sa ligne de bilan (« X failed, Y passed ») et compte les échecs toi-même.

Teste ensuite dans un navigateur ce que `curl` ne voit pas (voir « Vérifications navigateur » dans la grille).

### 6. Rendre compte
Dans cet ordre :
1. Le résultat en une phrase, y compris « le score ne bouge pas » si c'est le cas.
2. Un tableau avant/après des mesures, en précisant la méthode et ses limites (sans compression du proxy, machine chargée, etc.). En audit seul, donne les mesures relevées, et d'abord les problèmes classés par rentabilité (impact, `fichier:ligne`, correctif, certitude).
3. Un tableau de tous les points demandés : optimisation, verdict, preuve courte.
4. Les décisions à prendre, ce qui n'a pas été vérifié, et les contreparties introduites.

N'annonce jamais de gain que tu n'as pas mesuré. Ne commite et ne pousse que si l'utilisateur le demande.
