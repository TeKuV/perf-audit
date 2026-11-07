# Points propres à Laravel

Issus d'audits réels. Ce sont des pistes à vérifier, pas des constats à recopier.

## Par où commencer
1. Ce qui s'exécute à **chaque requête** : `AppServiceProvider::boot`, middlewares, en-tête et barre latérale des layouts. Un petit coût y pèse plus qu'une grosse requête sur un écran rare.
   - Réglages lus clé par clé dans une boucle : une seule lecture `whereIn`, en cache, oubliée à l'écriture.
   - `Schema::hasTable` hors migrations : c'est une vraie requête.
   - Cloche ou badge qui charge toute une liste pour en afficher 5 : requête dédiée avec `limit`.
2. Le moteur de **production**, lu dans `docker-compose.prod.yml`, pas `.env.example`. Sur PostgreSQL, `foreignId()->constrained()` ne crée aucun index.
3. La capacité PHP : sans `pm.*` dans le dépôt, l'image Docker officielle garde `pm.max_children=5`. Vérifie avec `php-fpm -tt`.

## N+1
- `Model::preventLazyLoading(! app()->isProduction())` dans `AppServiceProvider::boot`, s'il manque : le moyen le moins coûteux de les trouver tous.
- Accesseurs à surveiller : `is_full`, `available_spots`, tout `$this->relation()->count()`. Ils relancent une requête même quand `withCount` a déjà fourni la valeur : `$this->relation_count ?? $this->relation()->count()`.
- `$model->relation()->count()` dans une vue : `withCount`.
- `can()` par utilisateur dans une boucle.

## Index
Liste les vrais manques sur la base de production au lieu de te fier à un balayage des migrations, qui donne beaucoup de faux positifs :

```sql
-- Clés étrangères sans index dont elles sont la première colonne
select c.conrelid::regclass as table_name, a.attname as column_name
from pg_constraint c
join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
where c.contype = 'f'
  and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
order by 1, 2;

-- Tables le plus souvent lues en entier
select relname, seq_scan, idx_scan, n_live_tup from pg_stat_user_tables order by seq_scan desc limit 20;
```

Priorise les tables qui grossissent vite (lignes de vente, lignes comptables, mouvements). `withSum`/`withCount` sont des sous-requêtes exécutées par ligne : leur clé étrangère doit être indexée.

Une recherche `unaccent(col) ilike` n'utilise aucun index ordinaire : il faut `pg_trgm` et un index d'expression, si la mesure le justifie. `whereDate('created_at')` contourne l'index : préfère un intervalle.

## Listes et vues
- `Blade::render` ou un composant par ligne de tableau coûte cher : rends une fois avec un marqueur, puis `str_replace` par ligne.
- Un `->get()` envoyé à une table JavaScript côté client envoie tout au navigateur. Avant de paginer, repère ce qui en dépend (exports, groupements, recherche côté client) et lis les décisions du projet (ADR, `CLAUDE.md`) : la pagination peut avoir été écartée volontairement.
- Export : `lazy()` ou `cursor()`, sinon `streamDownload` garde tout en mémoire.

## Cache et connexions
- Avant de mettre des modèles en cache, regarde `serializable_classes` dans `config/cache.php` : à `false`, ne cache que des tableaux. Mets toujours une durée si Redis porte aussi les sessions et les files, surtout en `noeviction`.
- Un ETag ne soulage que le réseau si la réponse est reconstruite avant le 304.
- **PDO persistant et pgbouncer :** à exclure sans audit si la base utilise une sécurité par ligne ou un état posé sur la connexion (`SET app.tenant_id`). Une connexion réutilisée pourrait exposer les données d'un autre client.
- Vérifie OPcache, `php artisan optimize` au démarrage, et les réglages mémoire de PostgreSQL.

## Serveur web
- Un `add_header` dans un bloc `location` nginx annule ceux du serveur : répète les en-têtes de sécurité.
- `/build/assets/` : `immutable` sur un an, avec `try_files $uri =404`, mais **sans `always`** sur ce `Cache-Control` : sinon une 404 reste en cache un an chez le visiteur. Teste un fichier existant et un fichier absent avec un vrai nginx. Vérifie `gzip_types` et `gzip_comp_level`, et contrôle le résultat avec `probe.mjs` derrière le vrai proxy, souvent absent du dépôt.

## Front
Regarde les `import` statiques de `resources/js/app.js` et quels layouts chargent ce bundle. Une vitrine ne doit pas payer l'éditeur, les graphiques ou les WebSockets du back-office : `import()` à la demande, ou entrée Vite séparée.
