# Points propres à Nuxt et Nitro

Issus d'audits réels. Ce sont des pistes à vérifier, pas des constats à recopier.

- **Cache de données :** `defineCachedEventHandler` et `defineCachedFunction` envoient déjà ETag et 304. Une lecture partagée par plusieurs routes va dans un `defineCachedFunction`, en ajoutant sa clé à la purge (`nitro:functions:<name>`, en plus de `nitro:handlers:<name>`).
- **Mémoire du processus :** en production, le cache Nitro et une `Map` de module vivent dans le processus, comme le limiteur de débit de `nuxt-security`. Plusieurs instances ne partageraient ni le cache, ni la purge, ni les compteurs.
- **`routeRules` avec `swr`/`isr` sur des pages :** la clé inclut la requête (cache sans limite avec `?x=1`) et le nonce de `nuxt-security` se fige. À écarter tant que le temps de réponse et la capacité mesurés suffisent.
- **`useFetch` :** `await` bloque le changement de page. `lazy: true` ne l'évite que si toutes les lectures de la page et de ses composants enfants l'utilisent ; le rendu serveur attend toujours. Une erreur 404 lancée en `setup` doit alors aussi passer par un `watch(status, ...)` côté client.
- **Compression :** `nitro.compressPublicAssets` ne couvre que les fichiers statiques. Le HTML dépend du proxy.
- **Local :** sans `NUXT_SITE_URL` et `NUXT_PUBLIC_I18N_BASE_URL` alignés sur l'URL testée, `nuxt-site-config` écrit une erreur console qui baisse Best Practices.
- **i18n :** les traductions servies en texte brut par `/_i18n/` exigent le compilateur de messages : n'active pas `dropMessageCompiler` à l'aveugle.
- **Google Analytics :** identifiant dans `runtimeConfig.public` (variable `NUXT_PUBLIC_...`), bandeau de consentement monté dans le layout, CSP de `nuxt-security` étendue. Vérifie après acceptation que la balise injectée porte le nonce.
- **Dépendances :** `depcheck` signale à tort les modules listés dans `nuxt.config`.
