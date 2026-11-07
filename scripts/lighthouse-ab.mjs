#!/usr/bin/env node
// Lighthouse répété sur une ou deux versions d'un site, en alternance, avec médiane et dispersion.
//
//   node lighthouse-ab.mjs --a http://127.0.0.1:4331 [--b http://127.0.0.1:4332] --paths /,/contact [--runs 5] [--out dossier] [--preset desktop]
//
// Avec --b : l'ordre A/B s'inverse à chaque passe, pour que la charge de la machine ne favorise aucune version.
// Le score d'une seule passe ne prouve rien : garder une page dont le code n'a pas changé comme témoin du bruit.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function args() {
  const out = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Argument invalide : ${argv[i]}`);
    out[argv[i].slice(2)] = argv[i + 1];
  }
  return out;
}

// Sous Windows, le Chrome installé échoue souvent (NO_FCP, NO_NAVSTART) : le Chromium sans interface de Playwright passe en premier.
function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const roots = [join(process.env.LOCALAPPDATA ?? '', 'ms-playwright'), join(process.env.HOME ?? '', '.cache/ms-playwright'), join(process.env.HOME ?? '', 'Library/Caches/ms-playwright')];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    const shells = readdirSync(root).filter((d) => d.startsWith('chromium_headless_shell-')).sort((x, y) => Number(y.split('-')[1]) - Number(x.split('-')[1]));
    for (const shell of shells) {
      for (const sub of readdirSync(join(root, shell))) {
        for (const exe of ['chrome-headless-shell.exe', 'chrome-headless-shell', 'headless_shell']) {
          const path = join(root, shell, sub, exe);
          if (existsSync(path)) return path;
        }
      }
    }
  }
  return undefined; // Lighthouse cherchera le Chrome installé.
}

const median = (list) => {
  const sorted = [...list].sort((x, y) => x - y);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const o = args();
if (!o.a || !o.paths) {
  console.error('Usage : --a <url> [--b <url>] --paths /,/contact [--runs 5] [--out dossier] [--preset desktop]');
  process.exit(2);
}
const versions = o.b ? { A: o.a, B: o.b } : { A: o.a };
// Git Bash réécrit « / » en « C:/Program Files/Git/ » avant de lancer le script, et change parfois les virgules en points-virgules.
const paths = o.paths.split(/[,;]/).map((p) => p.replace(/^[A-Za-z]:[\\/].*?[\\/]Git[\\/]/, '/'));
const runs = Number(o.runs ?? 5);
const dir = o.out ?? mkdtempSync(join(tmpdir(), 'lighthouse-ab-'));
mkdirSync(dir, { recursive: true });
const chrome = findChrome();
const env = chrome ? { ...process.env, CHROME_PATH: chrome } : process.env;
console.log(`Chrome : ${chrome ?? 'installé (détection Lighthouse)'}\nRapports : ${dir}`);

const results = {};
const slug = (path) => path.replace(/[^\w-]+/g, '_') || 'racine';
for (let i = 0; i < runs; i++) {
  const order = i % 2 ? Object.keys(versions).reverse() : Object.keys(versions);
  for (const path of paths) {
    for (const v of order) {
      const file = join(dir, `${v}-${slug(path)}-${i}.json`);
      const preset = o.preset ? ` --preset=${o.preset}` : '';
      spawnSync(`npx --yes lighthouse "${versions[v]}${path}" --quiet --output=json "--output-path=${file}"${preset} "--chrome-flags=--headless --no-sandbox --disable-gpu"`, { shell: true, stdio: 'ignore', env });
      // Sous Windows, Lighthouse sort souvent en erreur en supprimant son dossier temporaire : seul le rapport fait foi.
      if (!existsSync(file)) { console.log(`ÉCHEC ${v} ${path} passe ${i} : aucun rapport`); continue; }
      const r = JSON.parse(readFileSync(file, 'utf8'));
      if (r.runtimeError) { console.log(`ÉCHEC ${v} ${path} passe ${i} : ${r.runtimeError.code}`); continue; }
      const a = r.audits;
      const requests = a['network-requests'].details.items;
      (results[`${path} ${v}`] ??= []).push({
        perf: r.categories.performance.score * 100,
        a11y: r.categories.accessibility.score * 100,
        bp: r.categories['best-practices'].score * 100,
        seo: r.categories.seo.score * 100,
        fcp: a['first-contentful-paint'].numericValue,
        lcp: a['largest-contentful-paint'].numericValue,
        tbt: a['total-blocking-time'].numericValue,
        cls: a['cumulative-layout-shift'].numericValue,
        kb: a['total-byte-weight'].numericValue / 1024,
        req: requests.length,
        dup: requests.length - new Set(requests.map((q) => q.url)).size,
      });
    }
  }
}

if (!Object.keys(results).length) {
  console.error('Aucune passe réussie.');
  process.exit(1);
}
for (const [key, list] of Object.entries(results)) {
  const m = (f) => median(list.map((x) => x[f]));
  const spread = (f) => `${Math.round(Math.min(...list.map((x) => x[f])))}-${Math.round(Math.max(...list.map((x) => x[f])))}`;
  console.log(`${key} (${list.length} passes) | perf ${Math.round(m('perf'))} [${spread('perf')}] a11y ${Math.round(m('a11y'))} bp ${Math.round(m('bp'))} seo ${Math.round(m('seo'))} | FCP ${Math.round(m('fcp'))} ms, LCP ${Math.round(m('lcp'))} ms, TBT ${Math.round(m('tbt'))} ms [${spread('tbt')}], CLS ${m('cls').toFixed(3)} | ${Math.round(m('kb'))} Ko, ${m('req')} requêtes, ${m('dup')} doublons d'URL`);
}
console.log('Pour le détail (images, JS inutilisé, erreurs console) : lire les rapports JSON du dossier ci-dessus.');
