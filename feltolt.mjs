// OAKLINE – egyedi darabok feltöltése egy lépésben:
// ellenőrzés → fotók átméretezése → az oldal újraépítése → közzététel a próbacímen.
// Indítás: dupla kattintás a feltoltes.cmd fájlra, vagy parancssorból: npm run feltolt
// Kapcsolók:  --helyben  csak ellenőriz és helyben épít, nem tesz közzé
//             --igen     kérdés nélkül közzétesz
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync, cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { readPieces, readyPhotos, readyFiles, OUT_DIR, WIDTHS, outName } from './tools/darabok.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const args = new Set(process.argv.slice(2));
const localOnly = args.has('--helyben');
const site = JSON.parse(readFileSync(join(root, 'data/site.json'), 'utf8'));
const previewUrl = (site.publish?.previewUrl || '').replace(/\/$/, '');
const branch = site.publish?.branch || 'gh-pages';

const say = (s = '') => console.log(s);
const stop = (lines) => { console.error(`\nNem sikerült:\n- ${[].concat(lines).join('\n- ')}\n`); process.exit(1); };
const run = (cmd, a, opts = {}) => spawnSync(cmd, a, { cwd: root, encoding: 'utf8', ...opts });
const git = (a, cwd = root) => run('git', a, { cwd });

// ---- 1. adatlapok ----
const res = readPieces(root);
res.warnings.forEach((w) => say(`Figyelem – ${w}`));
// a hiányzó fotót is itt jelezzük, hogy minden javítanivaló egyszerre látsszon
for (const p of res.items) if (!p.photos.length && !readyPhotos(root, p.id).length) res.errors.push(`${p.id}: nincs fotó a mappában (jpg vagy png) – legalább egy kell.`);
if (res.errors.length) stop(res.errors);

// ---- 2. fotók ----
// Az eredeti (telefonos) kép nagy, és benne lehet a készítés helye is: az oldalra kisebb,
// adatoktól megtisztított változat kerül. Csak az új vagy megváltozott fotókat alakítjuk át.
const outDir = join(root, OUT_DIR);
const stateFile = join(res.dir, '.allapot.json');
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};
const fingerprint = (p) => JSON.stringify(p.photos.map((f) => { const s = statSync(join(p.source, f)); return [f, s.size, Math.round(s.mtimeMs)]; }));
const removeReady = (id) => { for (const f of readyFiles(root)[id] || []) rmSync(join(outDir, f), { force: true }); };

function convert(src, id, n) {
  const a = ['-hide_banner', '-loglevel', 'error', '-y', '-i', src];
  for (const w of WIDTHS) a.push('-vf', `scale='min(${w},iw)':-1:flags=lanczos`, '-frames:v', '1', '-map_metadata', '-1', '-c:v', 'libwebp', '-quality', '78', join(outDir, outName(id, n, w)));
  const r = run('ffmpeg', a);
  const done = r.status === 0 && WIDTHS.every((w) => existsSync(join(outDir, outName(id, n, w))));
  return done ? '' : (r.error?.message || r.stderr || 'ismeretlen hiba').trim().split(/\r?\n/).pop();
}

const photoErrors = [];
let converted = 0;
let ffmpegChecked = false;
for (const p of res.items) {
  const ready = readyPhotos(root, p.id);
  if (!p.photos.length) continue; // nincs eredeti a mappában: a korábban felkerült képek maradnak
  const print = fingerprint(p);
  if (state[p.id] === print && ready.length === p.photos.length) continue;

  if (!ffmpegChecked) {
    if (run('ffmpeg', ['-version']).status !== 0) stop('a képek átméretezéséhez az ffmpeg program kell, de ezen a gépen nem találom. Telepítsd (winget install Gyan.FFmpeg), majd indítsd újra.');
    mkdirSync(outDir, { recursive: true });
    ffmpegChecked = true;
  }
  say(`${p.id}: ${p.photos.length} fotó átméretezése…`);
  removeReady(p.id);
  let failed = false;
  p.photos.forEach((f, k) => {
    const problem = failed ? '' : convert(join(p.source, f), p.id, k + 1);
    if (problem) { failed = true; photoErrors.push(`${p.id}: a(z) „${f}” képet nem tudtam átalakítani (${problem}). Mentsd el JPG-ként, és próbáld újra.`); }
  });
  if (failed) { removeReady(p.id); delete state[p.id]; } else { state[p.id] = print; converted += p.photos.length; }
}
// ami már nincs a darabok között (törölt vagy rejtett), annak a képei sem maradnak fent
const visible = new Set(res.items.map((p) => p.id));
let removed = 0;
for (const id of Object.keys(readyFiles(root))) if (!visible.has(id)) { removeReady(id); delete state[id]; removed += 1; }
for (const id of Object.keys(state)) if (!visible.has(id)) delete state[id];
if (existsSync(res.dir)) writeFileSync(stateFile, `${JSON.stringify(state, null, 1)}\n`, 'utf8');
if (photoErrors.length) stop(photoErrors);

// ---- 3. összefoglaló ----
const speciesHu = { oak: 'tölgy', walnut: 'dió', acacia: 'akác', other: 'egyéb' };
const kindHu = { slab: 'rönkszelet', plank: 'széles palló', pair: 'pallópár' };
const statusHu = { available: 'elérhető', reserved: 'foglalt', sold: 'elkelt' };
say();
if (res.items.length) {
  say(`${res.items.length} darab kerül az oldalra:`);
  for (const p of res.items) say(`  ${p.id.padEnd(8)} ${`${speciesHu[p.species]}, ${kindHu[p.kind]}`.padEnd(22)} ${p.size.padEnd(22)} ${statusHu[p.status].padEnd(9)} ${readyPhotos(root, p.id).length} fotó${p.featured ? ' · kiemelt' : ''}`);
} else if (res.hidden.length) {
  say('Minden darab rejtett: az oldalon most nem látszik egyedi darab.');
} else {
  say('A darabok mappában még nincs kitöltött darab: az oldalon a mintadarabok maradnak.');
}
if (res.hidden.length) say(`Rejtve marad: ${res.hidden.join(', ')}`);
if (converted || removed) say(`Fotók: ${converted} új vagy cserélt${removed ? `, ${removed} levett darab képei törölve` : ''}.`);

// ---- 4. építés ----
say('\nAz oldal újraépítése…');
const env = { ...process.env };
if (previewUrl && !env.PREVIEW_URL) env.PREVIEW_URL = previewUrl;
if (run(process.execPath, ['build.mjs'], { stdio: 'inherit', env }).status !== 0) stop('az oldal építése hibával állt meg (a részletek fent).');

if (localOnly) { say('\nKész – csak helyben épült meg (dist mappa), közzététel nem történt.'); process.exit(0); }

// ---- 5. közzététel ----
if (!previewUrl) stop('a data/site.json "publish" részében nincs megadva a próbacím (previewUrl).');
if (!args.has('--igen')) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // ha nincs kitől kérdezni (bezárt bemenet), az nemet jelent
  const closed = new Promise((resolve) => rl.once('close', () => resolve('')));
  const answer = (await Promise.race([rl.question(`\nFeltöltsem ide: ${previewUrl} ? (i = igen, n = nem) `), closed])).trim().toLowerCase();
  rl.close();
  if (!['i', 'igen', 'y'].includes(answer)) { say('\nRendben, nem töltöttem fel. A kész oldal a dist mappában van.'); process.exit(0); }
}

const pages = join(root, '.pages');
const must = (r, what) => { if (r.status !== 0) stop(`${what}: ${(r.stderr || r.error?.message || '').trim().split(/\r?\n/).pop()}`); return r; };
must(git(['fetch', '--quiet', 'origin', branch]), 'nem értem el a tárhelyet (van internet?)');
if (!existsSync(join(pages, '.git'))) {
  if (existsSync(pages) && readdirSync(pages).length) stop('a .pages mappa létezik, de nem a feltöltő munkamappája. Nevezd át vagy töröld, és indítsd újra.');
  git(['worktree', 'prune']); // ha a mappát korábban kézzel törölték, a nyilvántartásból is kikerül
  must(git(['worktree', 'add', '--quiet', '-B', branch, pages, `origin/${branch}`]), 'nem tudtam előkészíteni a feltöltő mappát (.pages)');
}
must(git(['reset', '--quiet', '--hard', `origin/${branch}`], pages), 'nem tudtam frissíteni a feltöltő mappát');
for (const e of readdirSync(pages)) if (e !== '.git') rmSync(join(pages, e), { recursive: true, force: true });
cpSync(join(root, 'dist'), pages, { recursive: true });
must(git(['add', '-A'], pages), 'nem tudtam összekészíteni a feltöltést');
if (!git(['status', '--porcelain'], pages).stdout.trim()) {
  say('\nAz oldalon nincs változás – a próbacímen már ez a változat van kint.');
} else {
  must(git(['commit', '--quiet', '-m', `Egyedi darabok frissítése (${res.items.length} darab)`], pages), 'nem tudtam elmenteni a feltöltést');
  must(git(['push', '--quiet', 'origin', `HEAD:${branch}`], pages), 'a feltöltés nem ment át');
  say('\nFeltöltve. Egy-két perc, mire megjelenik:');
}
say(`${previewUrl}/${site.slugs?.hu?.products || ''}/?v=${Date.now().toString(36)}#egyedi`);

// ---- 6. biztonsági mentés: az adatlapok és az átméretezett képek a forrás mellé kerülnek ----
if (!process.env.OAKLINE_DARABOK) {
  // a levett darabok képeinek törlése is a mentés része, ezért a már nem létező mappát is megnevezhetjük (-A)
  const paths = ['darabok', OUT_DIR].filter((p) => existsSync(join(root, p)) || git(['ls-files', '--', p]).stdout.trim());
  for (const p of paths) git(['add', '-A', '--', p]);
  if (paths.length && git(['diff', '--cached', '--quiet', '--', ...paths]).status === 1) {
    const saved = git(['commit', '--quiet', '-m', `Egyedi darabok frissítése (${res.items.length} darab)`, '--', ...paths]).status === 0
      && git(['push', '--quiet', 'origin', 'HEAD']).status === 0;
    say(saved ? 'Az adatlapok biztonsági mentése is megvan.' : 'Figyelem – az adatlapok biztonsági mentése most nem sikerült; a következő feltöltéskor újra megpróbálom.');
  }
}
