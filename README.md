# perf-audit

Skill [Claude Code](https://claude.com/claude-code) pour auditer et optimiser les performances d'une application web à partir de mesures, avec un verdict prouvé pour chaque point.

Une liste d'optimisations décrit des remèdes, pas les problèmes de votre projet. Ce skill cherche ce qui a un effet réel, le prouve, et dit franchement le reste, y compris quand le score ne bouge pas.

*A Claude Code skill to audit and optimize web performance from measurements, with a proven verdict for each item. The skill itself is written in French.*

## Installation

```bash
git clone https://github.com/TeKuV/perf-audit ~/.claude/skills/perf-audit
```

Utilisez ensuite `/perf-audit`, ou parlez simplement d'optimisation, de Lighthouse ou de requêtes lentes : Claude le charge de lui-même.

## Ce qu'il fait

Trois modes : optimiser, auditer sans modifier, ou auditer sans rien exécuter.

1. **Identifier la cible** : stack, déploiement, état de git.
2. **Mesurer avant de modifier**, sur un build de production.
3. **Rendre un verdict** sur chaque point : à faire, déjà en place, inutile ici, non mesuré, ou décision requise.
4. **Implémenter le plus rentable**, avec le plus petit changement possible.
5. **Prouver le résultat** : versions comparées en alternance, sur plusieurs passes, et toute dégradation rejouée sur la base avant d'être mise sur le dos du changement.
6. **Rendre compte**, avec les limites de la méthode et ce qui n'a pas été vérifié.

La grille couvre cache, CDN, load balancer, index, N+1, pool de connexions, pagination, images, lazy loading, squelettes, debounce, découpage du code, minification, compression, Lighthouse et dépendances inutilisées. Des fiches détaillent les pièges de Laravel et de Nuxt.

## Scripts

Ils demandent Node.js 18 ou plus récent. `lighthouse-ab.mjs` lance Lighthouse par `npx`.

**`scripts/probe.mjs`** relève temps de réponse, poids, en-têtes de cache, réponse 304, CSP à nonce et scripts bloquants :

```bash
node scripts/probe.mjs http://127.0.0.1:3000 / /contact
```

**`scripts/lighthouse-ab.mjs`** compare deux versions en alternance, avec médiane, dispersion et doublons d'URL :

```bash
node scripts/lighthouse-ab.mjs --a http://127.0.0.1:4331 --b http://127.0.0.1:4332 --paths /,/contact --runs 5
```

Une seule passe Lighthouse ne prouve rien : le temps de blocage d'une page inchangée peut varier d'un facteur 10 selon la charge de la machine. Gardez une page dont le code n'a pas changé comme témoin du bruit.
