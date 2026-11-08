# Grille de vérification

Pour chaque point : comment vérifier, quand c'est utile, et les pièges. Les seuils sont des ordres de grandeur, pas des règles.

## Plan statique (sans exécution)

Dans cet ordre, en t'arrêtant dès qu'un point est tranché :
1. **Déploiement :** moteur, nombre d'instances, proxy, `max_connections` et mémoire dans `docker-compose*.yml` (sans réglage, retiens la valeur par défaut du moteur et signale-le).
2. **Chaque requête :** démarrage de l'application, middlewares, gabarits communs.
3. **Base :** clients et taille du pool, schéma et index dans les migrations, requêtes des écrans fréquents.
4. **Listes :** lectures sans limite sur des tables qui grossissent, purge des tables à durée de vie courte.
5. **Cache :** routes, durée, purge, où il vit (mémoire du processus, Redis, base).
6. **Front :** imports statiques de l'entrée, scripts et feuilles bloquants des gabarits, dépendances.

Le code indique où chercher, pas combien ça coûte : classe l'impact selon les lignes probables et la fréquence de l'écran, et marque la certitude.

## Réseau et cache

**Cache des réponses API**
- Vérifier : `probe.mjs` sur la route : temps à froid puis à chaud, `cache-control`, 304 sur revalidation.
- Piège : tout nouveau cache doit être couvert par la purge existante. Teste-la : sans secret (401), avec secret, puis vérifie le nombre de clés vidées et une nouvelle lecture. Empiler deux caches additionne leurs durées si la purge échoue.

**Cache des requêtes coûteuses**
- Vérifier : la même lecture est-elle refaite par plusieurs routes ? Une route charge-t-elle toute une table pour en extraire un élément ?
- Utile si : requête lente mesurée, ou lecture partagée qu'un seul cache peut mutualiser.

**Cache côté serveur (pages HTML)**
- Vérifier : temps de réponse à chaud et capacité (autocannon).
- Pièges : une CSP à nonce est propre à chaque requête, donc un HTML mis en cache la rend fausse. Une clé qui inclut la requête (`?x=1`) fait grossir sans limite un cache en mémoire. Les pages pré-remplies par paramètre ou personnalisées par cookie ne se mettent pas en cache telles quelles.

**CDN**
- Vérifier : en-têtes `immutable` sur les fichiers hachés, durée sur les images, cookies sur le HTML.
- Décision requise : compte et DNS appartiennent à l'utilisateur. Annonce l'effet sur la limite de débit par IP, qui verra l'adresse du CDN si elle ne lit pas la vraie adresse du visiteur.

**Load balancer**
- Vérifier : capacité d'une instance face au trafic réel, et tout état gardé en mémoire (cache, limite de débit, sessions, fichiers locaux), `container_name` fixe, port publié.
- Utile si : capacité mesurée proche du trafic, ou besoin de haute disponibilité. Sinon, explique le coût : l'état partagé (Redis, stockage objet) arrive avec.

**Compression des réponses**
- Vérifier : `content-encoding` servi derrière le vrai proxy. Un serveur Node seul ne compresse pas le HTML : Lighthouse en local le signale à tort si le proxy le fait en production. Indique-le dans les limites de mesure.

## Base de données

Lis d'abord les chiffres. Sur quelques dizaines de lignes, PostgreSQL préfère un parcours complet : un index y serait inutile.

**Index**
- Vérifier : `EXPLAIN ANALYZE` sur les requêtes réelles, avec le moteur de production. Comparer `where`/`orderBy` fréquents aux migrations.
- Piège : MySQL crée un index sur une clé étrangère, PostgreSQL non.
- Utile si : table de plusieurs milliers de lignes qui grossit, parcours visible dans le plan. Teste l'effet sur un jeu de données réaliste.

**N+1**
- Vérifier : suivre le chemin complet du contrôleur à la vue, ou activer le journal des requêtes sur une page réelle. Un grep seul donne de faux positifs : des relations déjà chargées plus haut, ou une boucle bornée à 3 éléments.
- Sans objet si : l'application passe par une API qui résout les relations ; dis-le.

**Pagination**
- Vérifier : `count(*)` et la vitesse de croissance, en plus du code. 6 articles n'ont pas besoin de pagination ; un `::all()` sur des factures, si.

**Pool de connexions**
- Vérifier : qui se connecte réellement à la base ? Comparer le total des workers à `max_connections`.
- Sans objet si : l'application ne touche pas la base en direct.

**Tables à durée de vie courte** (sessions, jetons, journaux)
- Vérifier : une tâche purge-t-elle les lignes expirées ? Sinon, ces tables finissent par dominer la base : compare `count(*)` total et expiré.

## Front

**Images**
- Vérifier : `image-delivery-insight` et `network-requests`. Repérer taille servie contre taille affichée, et **la même URL téléchargée deux fois**.
- Piège connu : une image à la fois en `<img>` et en `mask`/`mask-image` CSS part deux fois, car le masque la charge en CORS et le `<img>` non. `crossorigin="anonymous"` sur l'`<img>` aligne les deux modes.
- Une seule URL ne peut pas s'adapter par `srcset` dans un masque : calcule une taille utile à partir de la taille d'affichage maximale, doublée pour les écrans denses.

**Lazy loading**
- Vérifier : les requêtes avant tout défilement.
- Piège connu : `loading="lazy"` ne s'applique ni à `background-image` ni à `mask`. `content-visibility: auto` avec un `contain-intrinsic-size` proche de la hauteur réelle les retarde. Une estimation fausse décale le défilement : vérifie la hauteur réelle, et évite ce réglage sur les sections visées par des ancres.
- Ne jamais différer l'image du LCP.

**Squelettes de chargement**
- Vérifier : en rendu serveur avec un `await` bloquant, la navigation attend et aucun squelette ne pourrait s'afficher.
- Piège (Nuxt) : `lazy: true` doit concerner toutes les lectures de la page, composants enfants inclus, car un seul `await` bloquant suspend la page entière. La donnée peut alors être absente au premier rendu : déplace la gestion du 404 et ce qui lit la donnée, et vérifie que le rendu serveur reste complet.
- Accessibilité : `role="status"` avec un texte masqué, `aria-hidden` sur les blocs, animation seulement si le mouvement est autorisé.

**Debounce**
- Vérifier : qu'est-ce que le gestionnaire fait réellement ? Une affectation de booléen sur `scroll` ne coûte rien. Utile sur une recherche en direct qui appelle le serveur ou filtre beaucoup d'éléments.

**Re-rendus inutiles**
- Vérifier : profileur du framework sur une interaction réelle. Si tu n'as fait que lire le code, dis-le.

**Découpage du code**
- Vérifier : `unused-javascript` et les plus gros fichiers du build. Chercher ce qui est importé partout mais utilisé sur une page (éditeur, graphiques, PDF).
- Piège : avant de retirer un compilateur (i18n, templates), vérifie sous quelle forme arrivent les données. Des traductions servies en texte brut en ont encore besoin.

**Minification, scripts différés**
- Vérifier : contenu du build et du HTML avec `probe.mjs`. Les bundlers et `type="module"` le font déjà ; seuls les scripts tiers ou écrits à la main posent problème.

**Dépendances inutilisées**
- Vérifier : `npx --yes depcheck --json`, puis confirme chaque résultat à la main. Les modules déclarés dans la configuration (Nuxt, Vite, Laravel) sortent comme faux positifs. Côté PHP, cherche les usages dans `app`, `config`, `routes`, `resources`.

## Google Analytics

Point toujours vérifié, même s'il n'est pas dans la liste demandée.

**Vérifier**
- Code : `grep -rniE "gtag|googletagmanager|G-[A-Z0-9]{6,}|GTM-|nuxt-gtag|@next/third-parties|vue-gtag|ga4" --exclude-dir={node_modules,.nuxt,.output,dist,vendor}` et les variables d'environnement (`.env.example`, configuration du déploiement).
- Site déployé : `curl -s <origine>/ | grep -oE "G-[A-Z0-9]{6,}|GTM-[A-Z0-9]+"`. Si un bandeau de consentement bloque le chargement, l'absence dans le HTML ne prouve rien : accepte le bandeau dans un navigateur et regarde dans l'onglet réseau si `gtag/js` se charge et si des requêtes partent vers `google-analytics.com/g/collect` avec le bon identifiant.
- Verdicts : **Déjà en place** (identifiant observé dans une requête de collecte), **Présent mais inactif** (code sans identifiant de production, ou identifiant absent du déploiement), **Absent**.

**Si absent : l'installer** (sauf en audit sans modification, où le verdict suffit)
- Identifiant de mesure : cherche-le dans le projet, la configuration et le travail récent. Sinon, demande-le à l'utilisateur ; s'il n'existe pas, la création de la propriété GA4 et du flux web est une **décision requise** (compte externe). N'invente jamais d'identifiant et ne réutilise pas celui d'un autre site.
- Lis l'identifiant depuis une variable d'environnement publique, documentée dans `.env.example`. Sans valeur, rien ne se charge.
- Préfère le module du framework (`nuxt-gtag`, `@next/third-parties/google`) ou la balise `gtag.js` officielle à du code maison.
- Consentement : ne charge `gtag.js` qu'après acceptation dans un bandeau (RGPD), avec un lien qui le rouvre (pied de page). Au refus ou au retrait : `window['ga-disable-<ID>'] = true` avant de supprimer les cookies `_ga*`, sinon gtag les recrée.
- Performance : chargement `async` après consentement, jamais bloquant. Mesure avant/après comme le reste (étape 5) : GA ajoute environ 150 Ko de JS et peut monter le TBT.
- CSP : ajoute `https://www.googletagmanager.com` à `script-src`, `https://*.google-analytics.com https://*.googletagmanager.com` à `img-src` et `connect-src`. Avec une CSP à nonce, la balise injectée doit porter le nonce.
- Vérifier dans un navigateur, sur le build de production avec un identifiant de test : aucune requête Google avant consentement, `gtag/js` et `g/collect` après acceptation, cookies `_ga` supprimés et plus aucune collecte après refus.

## Lighthouse

- Sous Windows, le Chrome installé échoue souvent avec `NO_FCP` ou `NO_NAVSTART`. Le script utilise en priorité le Chromium sans interface de Playwright.
- Lighthouse sort parfois avec une erreur en supprimant son dossier temporaire sous Windows : c'est le rapport qui fait foi.
- `errors-in-console` peut venir d'une mauvaise configuration locale (URL du site). Corrige l'environnement de mesure avant d'accuser le code.
- Les audits `document-latency-insight` signalent l'absence de compression si aucun proxy n'est devant le serveur local.

## Vérifications navigateur

À faire après modification, sur le build de production, en navigation interne :

- Réseau lent simulé (retarder `fetch` sur les routes de données) : le squelette apparaît, puis disparaît.
- Page inexistante atteinte par navigation interne et par chargement direct : vraie page 404, et statut 404 côté serveur.
- Sélecteur de langue sur une page dynamique : le lien vise bien l'adresse traduite.
- Images différées : aucune requête avant le défilement, une seule par URL ensuite, rendu visuel correct (capture d'écran).
- Console sans erreur, en dehors des 404 provoqués volontairement.
