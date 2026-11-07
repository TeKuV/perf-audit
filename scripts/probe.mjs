#!/usr/bin/env node
// Relevé HTTP d'une ou plusieurs adresses : statut, temps de réponse, poids brut et compressé, en-têtes de cache, CSP à nonce, 304.
//
//   node probe.mjs http://127.0.0.1:3000 / /contact /api/content/site
//
// Chaque adresse est lue deux fois : la seconde mesure après remplissage des caches.
import { gzipSync } from 'node:zlib';

const [base, ...paths] = process.argv.slice(2);
if (!base) {
  console.error('Usage : node probe.mjs <origine> [chemin...]');
  process.exit(2);
}

async function timed(url, headers) {
  const start = performance.now();
  const res = await fetch(url, { redirect: 'manual', headers: { 'accept-encoding': 'identity', ...headers } });
  const body = Buffer.from(await res.arrayBuffer());
  return { res, body, ms: Math.round(performance.now() - start) };
}

let failed = false;
for (const raw of paths.length ? paths : ['/']) {
  // Git Bash réécrit « / » en « C:/Program Files/Git/ » avant de lancer le script.
  const path = raw.replace(/^[A-Za-z]:[\\/].*?[\\/]Git[\\/]/, '/');
  const url = new URL(path, base).href;
  try {
    const cold = await timed(url);
    const warm = await timed(url);
    const { res, body } = warm;
    const etag = res.headers.get('etag');
    const lastMod = res.headers.get('last-modified');
    const conditional = etag ? { 'if-none-match': etag } : lastMod ? { 'if-modified-since': lastMod } : null;
    const revalidated = conditional ? (await timed(url, conditional)).res.status : '-';
    const html = (res.headers.get('content-type') ?? '').includes('html') ? body.toString('utf8') : '';
    const compressed = await timed(url, { 'accept-encoding': 'br, gzip' });
    console.log(`${path} -> ${res.status}
  temps : ${cold.ms} ms puis ${warm.ms} ms | poids : ${body.length} o, gzip estimé ${gzipSync(body).length} o, servi avec br/gzip : ${compressed.res.headers.get('content-encoding') ?? 'non compressé'}
  cache-control : ${res.headers.get('cache-control') ?? '-'} | etag : ${etag ? 'oui' : 'non'} | revalidation : ${revalidated} | set-cookie : ${res.headers.get('set-cookie') ? 'OUI' : 'non'}
  CSP à nonce : ${/nonce-/.test(res.headers.get('content-security-policy') ?? '') ? 'OUI (ne pas mettre ce HTML en cache partagé sans vérifier)' : 'non'}${html ? `
  HTML : ${(html.match(/<script\b/g) ?? []).length} scripts, ${(html.match(/<script\b[^>]*\bsrc=(?![^>]*\b(?:defer|async|type="module"))/g) ?? []).length} bloquants, ${(html.match(/<img\b/g) ?? []).length} images dont ${(html.match(/<img\b[^>]*\bloading="lazy"/g) ?? []).length} différées, ${(html.match(/<link\b[^>]*rel="stylesheet"/g) ?? []).length} feuilles de style externes` : ''}`);
  } catch (e) {
    failed = true;
    console.log(`${path} -> ERREUR ${e.cause?.code ?? e.message}`);
  }
}
process.exit(failed ? 1 : 0);
