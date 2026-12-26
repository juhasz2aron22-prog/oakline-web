// OAKLINE – egyedi darabok feltöltése egy lépésben:
// ellenőrzés → fotók átméretezése → az oldal újraépítése → közzététel a próbacímen.
// Indítás: dupla kattintás a feltoltes.cmd fájlra, vagy parancssorból: npm run feltolt
// Kapcsolók:  --helyben  csak ellenőriz és helyben épít, nem tesz közzé
//             --igen     kérdés nélkül közzétesz
// Próbához a darabok mappája felülírható (OAKLINE_DARABOK=<mappa>): ilyenkor a program soha nem tesz közzé,
// és biztonsági mentést sem készít.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync, cpSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { readPieces, readyPhotos, readyFiles, sourcePhotos, OUT_DIR, WIDTHS, outName } from './tools/darabok.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const args = new Set(process.argv.slice(2));
const trial = Boolean(process.env.OAKLINE_DARABOK);
const localOnly = args.has('--helyben') || trial;

const say = (s = '') => console.log(s);
const stop = (lines) => { console.error(`\nNem sikerült:\n- ${[].concat(lines).join('\n- ')}\n`); process.exit(1); };
// egy program (git, ffmpeg) vagy hiba üzenetéből egyetlen sor, röviden: a gitnél az utolsó, az ffmpegnél az első a beszédes
const lines = (s) => String(s || '').trim().split(/\r?\n/).filter(Boolean);
const short = (s, max = 160) => (s.length > max ? `${s.slice(0, max)}…` : s);
const lastLine = (s) => short(lines(s).pop() || '');
// váratlan hiba esetén is rövid, érthető üzenet jelenjen meg, ne programozói hibalista
for (const event of ['uncaughtException', 'unhandledRejection']) {
  process.on(event, (e) => stop(`váratlan hiba történt (${lastLine(e?.message || e) || 'ismeretlen'}). Indítsd újra; ha megint ez jön, szólj annak, aki az oldalt karbantartja.`));
}
const run = (cmd, a, opts = {}) => spawnSync(cmd, a, { cwd: root, encoding: 'utf8', ...opts });
const git = (a, cwd = root) => run('git', a, { cwd });
const lower = (s) => s.toLowerCase();

const site = JSON.parse(readFileSync(join(root, 'data/site.json'), 'utf8'));
const previewUrl = (site.publish?.previewUrl || '').replace(/\/$/, '');
const branch = site.publish?.branch || 'gh-pages';

// Ha a bejelentkezős kezelő be van kapcsolva (a site.json "pieces" része ki van töltve), az egyedi darabokat az tárolja:
// a darabok mappa ilyenkor nem kerül az oldalra, ezért a fotóihoz és a korábban elkészült képeihez sem nyúlunk.
const liveMode = Boolean((process.env.OAKLINE_PIECES_URL || site.pieces?.supabaseUrl) && (process.env.OAKLINE_PIECES_KEY || site.pieces?.supabaseKey));

// ---- 1. adatlapok ----
if (trial) say(`Próba: a darabokat innen olvasom: ${process.env.OAKLINE_DARABOK} – közzététel és biztonsági mentés most nincs.`);
const read = readPieces(root);
const res = liveMode ? { ...read, items: [], hidden: [], errors: [], warnings: [] } : read;
res.warnings.forEach((w) => say(`Figyelem – ${w}`));
// a hiányzó fotót is itt jelezzük, hogy minden javítanivaló egyszerre látsszon
for (const p of res.items) if (!p.photos.length && !readyPhotos(root, p.id).length) res.errors.push(`${p.id}: nincs fotó a mappában (jpg vagy png) – legalább egy kell.`);
if (res.errors.length) stop(res.errors);

// ---- 2. fotók ----
// Az eredeti (telefonos) kép nagy, és benne lehet a készítés helye is: az oldalra kisebb,
// adatoktól megtisztított változat kerül. Csak az új vagy megváltozott fotókat alakítjuk át.
const outDir = join(root, OUT_DIR);
const stateFile = join(res.dir, '.allapot.json');
// Az állapotfájl azt jegyzi, melyik darabnak készített képet ez a program, és milyen fotókból (név, méret, dátum).
// Törölni csak az itt szereplő darabok képeit töröljük: ami kézzel került a képek mappájába, ahhoz nem nyúlunk.
function loadState() {
  try {
    const saved = JSON.parse(readFileSync(stateFile, 'utf8'));
    const known = saved.darabok && typeof saved.darabok === 'object' ? saved.darabok : saved; // a régi alak: { azonosító: ujjlenyomat }
    return Object.fromEntries(Object.entries(known).filter(([, v]) => typeof v === 'string').map(([k, v]) => [lower(k), v]));
  } catch {
    return {}; // nincs még, vagy csonka, sérült: üresnek vesszük, a képek újra elkészülnek
  }
}
const state = loadState();
const fingerprint = (p) => JSON.stringify(p.photos.map((f) => { const s = statSync(join(p.source, f)); return [f, s.size, Math.round(s.mtimeMs)]; }));
// egy darab minden elkészült képe (a kis-nagybetű nem számít: a d-03 és a D-03 ugyanaz a darab)
const readyOf = (id) => readyFiles(root)[lower(id)] || [];
const removeReady = (id) => { for (const f of readyOf(id)) rmSync(join(outDir, f), { force: true }); };

function convert(src, id, n) {
  const a = ['-hide_banner', '-loglevel', 'error', '-y', '-i', src];
  for (const w of WIDTHS) a.push('-vf', `scale='min(${w},iw)':-1:flags=lanczos`, '-frames:v', '1', '-map_metadata', '-1', '-c:v', 'libwebp', '-quality', '78', join(outDir, outName(id, n, w)));
  const r = run('ffmpeg', a);
  const done = r.status === 0 && WIDTHS.every((w) => existsSync(join(outDir, outName(id, n, w))));
  // a képátalakító saját üzenetéből egy rövid sor elég, a hosszú elérési út és a belső jelölések nélkül
  return done ? '' : short((lines(r.error?.message || r.stderr)[0] || 'ismeretlen hiba').replaceAll(src, 'a kép').replace(/^(\[[^\]]*\]\s*)+/, ''), 100);
}

const photoErrors = [];
const notes = []; // amit a feltöltés előtt még látni kell – az összefoglaló végére kerül
let converted = 0;
let ffmpegChecked = false;
for (const p of res.items) {
  if (!p.photos.length) continue; // nincs eredeti a mappában: a korábban felkerült képek maradnak
  const key = lower(p.id);
  const before = readyPhotos(root, p.id).length;
  const print = fingerprint(p);
  // ha a mappát csak kis-nagybetűben nevezték át (d-03 → D-03), a képek az új néven készülnek el újra
  const sameName = readyOf(p.id).every((f) => f.startsWith(`${p.id}-`));
  if (state[key] === print && before === p.photos.length && sameName) continue;

  if (!ffmpegChecked) {
    if (run('ffmpeg', ['-version']).status !== 0) stop('a képek átméretezéséhez az ffmpeg program kell, de ezen a gépen nem találom. Telepítsd (winget install Gyan.FFmpeg), majd indítsd újra.');
    mkdirSync(outDir, { recursive: true });
    ffmpegChecked = true;
  }
  if (before > p.photos.length) notes.push(`${p.id}: eddig ${before} fotója volt az oldalon, a mappájában most csak ${p.photos.length} van – ami hiányzik, az lekerül az oldalról.`);
  say(`${p.id}: ${p.photos.length} fotó átméretezése…`);
  removeReady(p.id);
  let failed = false;
  p.photos.forEach((f, k) => {
    const problem = failed ? '' : convert(join(p.source, f), p.id, k + 1);
    if (problem) { failed = true; photoErrors.push(`${p.id}: a(z) „${f}” fotót nem tudtam átalakítani – lehet, hogy sérült, vagy nem is kép. Nyisd meg, mentsd el újra JPG-ként, és indítsd újra a feltöltést. (A képátalakító üzenete: ${problem})`); }
  });
  if (failed) { removeReady(p.id); delete state[key]; } else { state[key] = print; converted += p.photos.length; }
}

// Ami már nincs a látható darabok között (törölt vagy rejtett), annak a képei sem maradnak fent –
// de csak azé a darabé, amelynek a képeit ez a program készítette (szerepel az állapotfájlban).
const visible = new Set(res.items.map((p) => lower(p.id)));
const hidden = new Map(res.hidden.map((id) => [lower(id), id]));
let removed = 0;
for (const key of liveMode ? [] : Object.keys(state)) {
  if (visible.has(key)) continue;
  const id = hidden.get(key);
  const has = readyOf(key).length > 0;
  if (id && has && !sourcePhotos(join(res.dir, id)).length) {
    // rejtett, de az eredeti fotói már nincsenek a mappájában: ha törölnénk a képeit, nem lehetne őket újra elkészíteni
    notes.push(`${id}: rejtett, ezért az oldalról lekerül – a képfájljai viszont megmaradnak, és aki a pontos címüket ismeri, továbbra is meg tudja nyitni őket (az eredeti fotók már nincsenek a mappájában, ezért nem töröltem). Ha ezt nem szeretnéd: tedd vissza az eredeti fotókat, vagy töröld a darab mappáját, és indítsd újra a feltöltést.`);
    continue;
  }
  if (has) { removeReady(key); removed += 1; }
  delete state[key];
}
if (!liveMode && existsSync(res.dir)) writeFileSync(stateFile, `${JSON.stringify({ darabok: state }, null, 1)}\n`, 'utf8');
if (photoErrors.length) stop(photoErrors);

// ---- 3. összefoglaló ----
const speciesHu = { oak: 'tölgy', walnut: 'dió', acacia: 'akác', other: 'egyéb' };
const kindHu = { slab: 'rönkszelet', plank: 'széles palló', pair: 'pallópár' };
const statusHu = { available: 'elérhető', reserved: 'foglalt', sold: 'elkelt' };
say();
if (liveMode) {
  say('Az egyedi darabokat most a bejelentkezős kezelő tárolja (az oldalon: /kezelo/): ott mentés után azonnal megjelennek.');
  if (read.items.length || read.hidden.length) say('A darabok mappában lévő darabok ilyenkor nem kerülnek az oldalra; a mappához és a képeihez nem nyúltam.');
} else if (res.items.length) {
  say(`${res.items.length} darab kerül az oldalra:`);
  for (const p of res.items) say(`  ${p.id.padEnd(8)} ${`${speciesHu[p.species]}, ${kindHu[p.kind]}`.padEnd(22)} ${p.size.padEnd(22)} ${statusHu[p.status].padEnd(9)} ${readyPhotos(root, p.id).length} fotó${p.featured ? ' · kiemelt' : ''}`);
} else if (res.hidden.length) {
  say('Minden darab rejtett: az oldalon most nem látszik egyedi darab.');
} else {
  say('A darabok mappában még nincs kitöltött darab: az oldalon a mintadarabok maradnak.');
}
if (res.hidden.length) say(`Rejtve marad: ${res.hidden.join(', ')}`);
if (converted || removed) say(`Fotók: ${converted} új vagy cserélt${removed ? `, ${removed} levett vagy rejtett darab képei törölve` : ''}.`);
notes.forEach((n) => say(`Figyelem – ${n}`));

// ---- 4. építés ----
say('\nAz oldal újraépítése…');
// a figyelmeztetéseket fent már kiírtuk: az építés ne ismételje meg őket
const env = { ...process.env, OAKLINE_FIGYELEM_KIIRVA: '1' };
if (previewUrl && !env.PREVIEW_URL) env.PREVIEW_URL = previewUrl;
// közzétenni mindig a dist mappából fogunk: ilyenkor az építés se kerüljön máshová (Windowson a változó neve bármilyen betűzéssel jöhet)
if (!localOnly) for (const k of Object.keys(env)) if (k.toUpperCase() === 'OAKLINE_DIST') delete env[k];
const dist = join(root, env.OAKLINE_DIST || 'dist');
if (run(process.execPath, ['build.mjs'], { stdio: 'inherit', env }).status !== 0) stop('az oldal építése hibával állt meg (a részletek fent).');

if (localOnly) { say(`\nKész – csak helyben épült meg (${env.OAKLINE_DIST ? dist : 'dist mappa'}), közzététel nem történt.`); process.exit(0); }

// ---- 5. közzététel ----
if (!previewUrl) stop('a data/site.json "publish" részében nincs megadva a próbacím (previewUrl).');
if (!args.has('--igen')) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // ha nincs kitől kérdezni (bezárt bemenet), az nemet jelent
  const closed = new Promise((resolveClosed) => rl.once('close', () => resolveClosed('')));
  const answer = (await Promise.race([rl.question(`\nFeltöltsem ide: ${previewUrl} ? (i = igen, n = nem) `), closed])).trim().toLowerCase();
  rl.close();
  if (!['i', 'igen', 'y', 'yes'].includes(answer)) { say('\nRendben, nem töltöttem fel. A kész oldal a dist mappában van.'); process.exit(0); }
}

const pages = join(root, '.pages');
const SAVED = 'Egyedi darabok frissítése'; // a feltöltés és a biztonsági mentés bejegyzéseinek neve – erről ismerjük fel a sajátjainkat
const must = (r, what) => { if (r.status !== 0) stop(`${what}: ${lastLine(r.stderr || r.error?.message)}`); return r; };
must(git(['fetch', '--quiet', 'origin', branch]), 'nem értem el a tárhelyet (van internet?)');

// A .pages a tárhely közzétett ágának munkamappája: egy .git nevű fájl köti ehhez a projekthez.
// Ha a projekt mappáját átnevezték, áthelyezték vagy lemásolták, ez a kötés a régi helyre mutat –
// ilyenkor a .pages mappát eldobjuk, és újra létrehozzuk (csak az oldal kész változata van benne).
const real = (p) => { try { return lower(realpathSync.native(p)); } catch { return ''; } };
const gitPath = (dir, what) => { const r = git(['rev-parse', what], dir); return r.status === 0 ? real(resolve(dir, r.stdout.trim())) : ''; };
const link = join(pages, '.git');
const isLink = () => existsSync(link) && statSync(link).isFile();
const mine = gitPath(root, '--git-common-dir');
const pagesReady = () => Boolean(mine) && isLink() && gitPath(pages, '--git-common-dir') === mine && gitPath(pages, '--show-toplevel') === real(pages);
if (!pagesReady()) {
  if (isLink()) rmSync(pages, { recursive: true, force: true });
  if (existsSync(pages) && readdirSync(pages).length) stop('a .pages mappa létezik, de nem a feltöltő munkamappája. Nevezd át vagy töröld, és indítsd újra.');
  git(['worktree', 'prune']); // ami a nyilvántartásban már nem létező mappára mutat, az kikerül belőle
  must(git(['worktree', 'add', '--quiet', '--force', '--detach', pages, `origin/${branch}`]), 'nem tudtam előkészíteni a feltöltő mappát (.pages)');
  if (!pagesReady()) stop('nem tudtam előkészíteni a feltöltő mappát (.pages). Töröld a .pages mappát, és indítsd újra.');
}
must(git(['reset', '--quiet', '--hard', `origin/${branch}`], pages), 'nem tudtam frissíteni a feltöltő mappát');
// csak akkor ürítjük ki a feltöltő mappát, ha a kész oldal tényleg megvan
if (!existsSync(join(root, 'dist', 'index.html'))) stop('a kész oldal nincs meg a dist mappában, ezért semmit nem töltöttem fel – a próbacímen a korábbi változat maradt. Indítsd újra a feltöltést.');
for (const e of readdirSync(pages)) if (e !== '.git') rmSync(join(pages, e), { recursive: true, force: true });
cpSync(join(root, 'dist'), pages, { recursive: true });
// a fájlok jegyzékét üresről töltjük újra: így a csak kis-nagybetűben átnevezett kép (d-03 → D-03) is az új nevén megy fel
must(git(['read-tree', '--empty'], pages), 'nem tudtam összekészíteni a feltöltést');
must(git(['add', '-A'], pages), 'nem tudtam összekészíteni a feltöltést');
if (!git(['status', '--porcelain'], pages).stdout.trim()) {
  say('\nAz oldalon nincs változás – a próbacímen már ez a változat van kint.');
} else {
  must(git(['commit', '--quiet', '-m', liveMode ? `${SAVED} (az oldal újraépítve)` : `${SAVED} (${res.items.length} darab)`], pages), 'nem tudtam elmenteni a feltöltést');
  must(git(['push', '--quiet', 'origin', `HEAD:${branch}`], pages), 'a feltöltés nem ment át');
  say('\nFeltöltve. Egy-két perc, mire megjelenik:');
}
say(`${previewUrl}/${site.slugs?.hu?.products || ''}/?v=${Date.now().toString(36)}#egyedi`);

// ---- 6. biztonsági mentés: az adatlapok és az átméretezett képek a forrás mellé kerülnek ----
// Csak ezt a két helyet mentjük (a levett darabok képeinek törlésével együtt); ami a projektben
// ezen kívül változott, ahhoz a mentés nem nyúl. Az oldal ekkor már fent van: a mentés hibája azt nem érinti.
function backup() {
  const paths = ['darabok', OUT_DIR];
  for (const p of paths) if (existsSync(join(root, p)) || git(['ls-files', '--', p]).stdout.trim()) git(['add', '-A', '--', p]);
  // csak azt a helyet nevezzük meg, ahol tényleg van mentenivaló (az üres képmappa nem az)
  const changed = paths.filter((p) => git(['diff', '--cached', '--quiet', '--', p]).status === 1);
  if (changed.length) {
    const c = git(['commit', '--quiet', '-m', `${SAVED} (${res.items.length} darab)`, '--', ...changed]);
    if (c.status !== 0) return say(`Figyelem – az adatlapok biztonsági mentése most nem sikerült (${lastLine(c.stderr || c.error?.message) || 'ismeretlen ok'}). Az oldal feltöltését ez nem érinti; a következő feltöltéskor újra megpróbálom.`);
  }
  // Felküldeni akkor kell, ha ezen a gépen van olyan mentés, ami a tárhelyen még nincs – akár most készült,
  // akár egy korábbi alkalommal maradt itt (pl. nem volt internet).
  const head = git(['symbolic-ref', '--quiet', '--short', 'HEAD']).stdout.trim();
  const remote = head && git(['config', '--get', `branch.${head}.remote`]).stdout.trim();
  const target = head && git(['config', '--get', `branch.${head}.merge`]).stdout.trim();
  if (!remote || !target) {
    if (changed.length) say('Figyelem – az adatlapok mentése ezen a gépen megvan, de a tárhelyre nem tudtam felküldeni, mert nincs beállítva, hová menjen. Szólj annak, aki az oldalt karbantartja.');
    return undefined;
  }
  const fetched = git(['fetch', '--quiet', remote, target]).status === 0;
  // csak akkor küldünk, ha felküldésre váró mentés van; ami más munkából maradt ezen a gépen, azt magában nem küldjük fel
  if (!git(['log', '--format=%s', '@{u}..HEAD']).stdout.split(/\r?\n/).some((s) => s.startsWith(SAVED))) return undefined;
  if (fetched && Number(git(['rev-list', '--count', 'HEAD..@{u}']).stdout.trim())) {
    return say('Figyelem – az adatlapok mentése ezen a gépen megvan, de a tárhelyre nem küldtem fel, mert ott időközben újabb változat lett, mint ami ezen a gépen van. Semmit nem írtam felül. Szólj annak, aki az oldalt karbantartja, hogy hangolja össze a kettőt.');
  }
  const pushed = fetched ? git(['push', '--quiet', remote, `HEAD:${target}`]) : null;
  if (pushed?.status === 0) return say(changed.length ? 'Az adatlapok biztonsági mentése is megvan.' : 'A gépen maradt korábbi biztonsági mentés most felment a tárhelyre.');
  return say(`Figyelem – az adatlapok mentése ezen a gépen megvan, de a tárhelyre most nem ment fel (${pushed ? lastLine(pushed.stderr || pushed.error?.message) || 'ismeretlen ok' : 'nem értem el a tárhelyet'}). A következő feltöltéskor újra megpróbálom.`);
}
backup();
