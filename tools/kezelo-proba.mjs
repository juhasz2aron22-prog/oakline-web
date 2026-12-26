// OAKLINE – próba-kiszolgáló a bejelentkezős kezelőhöz.
// A háttérszolgáltatást (belépés, adattábla, képtároló) utánozza a saját gépen, hogy a kezelő fiók és internet nélkül
// kipróbálható legyen. Minden adat a memóriában él, és leállításkor elvész. Élesben NEM használható – a valódi
// jogosultságokat a supabase/egyedi-darabok.sql adja, ez csak ugyanazt a viselkedést játssza el.
//
// Indítás:  node tools/kezelo-proba.mjs   →   http://localhost:8129/kezelo/
// A próba-belépés adatai induláskor a .proba/belepes.txt fájlba kerülnek (a mappa nem kerül a tárolóba).
// Hangolás: PORT · PROBA_JEGY_MP (a belépőjegy élettartama másodpercben) · PROBA_KESES_MS (mesterséges késleltetés)
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8129;
const base = `http://localhost:${PORT}`;
const KEY = 'sb_publishable_proba';
const TOKEN_SEC = Number(process.env.PROBA_JEGY_MP) || 3600;
const DELAY = Number(process.env.PROBA_KESES_MS) || 0;
const BUCKET = 'pieces';
const MAX_FILE = 3 * 1024 * 1024;
const work = join(root, '.proba');
const siteDir = join(work, 'oldal');

// az oldal megépítése úgy, hogy a kezelő és a darablista erre a kiszolgálóra mutasson (a dist mappához nem nyúl)
const built = spawnSync(process.execPath, ['build.mjs'], {
  cwd: root, stdio: 'inherit',
  env: { ...process.env, PREVIEW_URL: base, OAKLINE_PIECES_URL: base, OAKLINE_PIECES_KEY: KEY, OAKLINE_DIST: '.proba/oldal' },
});
if (built.status !== 0) process.exit(1);

// ---- próba-felhasználók: egy szerkesztő és egy olyan, aki nincs felvéve szerkesztőnek ----
const pass = () => randomBytes(9).toString('base64url');
const users = [
  { id: randomUUID(), email: 'szerkeszto@proba.test', password: pass(), editor: true },
  { id: randomUUID(), email: 'vendeg@proba.test', password: pass(), editor: false },
];
mkdirSync(work, { recursive: true });
writeFileSync(join(work, 'belepes.txt'), `${users.map((u) => `${u.editor ? 'szerkesztő' : 'nem szerkesztő'}: ${u.email}  /  ${u.password}`).join('\n')}\n`, 'utf8');

const access = new Map();  // belépőjegy → { user, exp }
const renew = new Map();   // megújító jegy → user
const now = () => Math.floor(Date.now() / 1000);
const issue = (user) => {
  const a = `proba.${randomBytes(24).toString('base64url')}`;
  const r = randomBytes(12).toString('base64url');
  access.set(a, { user, exp: now() + TOKEN_SEC });
  renew.set(r, user);
  return { access_token: a, token_type: 'bearer', expires_in: TOKEN_SEC, expires_at: now() + TOKEN_SEC, refresh_token: r, user: { id: user.id, email: user.email } };
};

// ---- adattábla és képtároló a memóriában ----
let rows = [];
const files = new Map(); // útvonal → { buf, cache }
const COLS = ['id', 'code', 'species', 'kind', 'size', 'drying', 'status', 'price', 'featured', 'note', 'name', 'photos', 'created_at', 'updated_at'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// ugyanazok a megkötések, mint az SQL-ben
const violated = (r) => {
  if (typeof r.code !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/.test(r.code)) return 'pieces_code_check';
  if (!['oak', 'walnut', 'acacia', 'other'].includes(r.species)) return 'pieces_species_check';
  if (!['slab', 'plank', 'pair'].includes(r.kind)) return 'pieces_kind_check';
  if (typeof r.size !== 'string' || r.size.length < 1 || r.size.length > 80) return 'pieces_size_check';
  if (r.drying !== null && !['air', 'kiln'].includes(r.drying)) return 'pieces_drying_check';
  if (!['available', 'reserved', 'sold', 'hidden'].includes(r.status)) return 'pieces_status_check';
  if (typeof r.price !== 'string' || r.price.length > 80) return 'pieces_price_check';
  if (typeof r.featured !== 'boolean') return 'featured';
  if (!isObj(r.note)) return 'pieces_note_check';
  if (!isObj(r.name)) return 'pieces_name_check';
  if (!Array.isArray(r.photos)) return 'pieces_photos_check';
  // pieces_shape: a fotók és a szövegek alakja, vezérlőjel nélküli méret és ár
  const path = /^[0-9a-f-]{36}\/[0-9a-f]{10}-[0-9]{1,4}\.jpg$/;
  const photoOk = (x) => isObj(x) && Object.keys(x).every((k) => ['s', 'sw', 'l', 'lw'].includes(k))
    && typeof x.sw === 'number' && typeof x.lw === 'number' && path.test(x.s ?? '') && path.test(x.l ?? '');
  const textsOk = (t, lim) => Object.entries(t).every(([k, v]) => ['hu', 'fr', 'de', 'ro'].includes(k) && typeof v === 'string' && [...v].length <= lim);
  const ctrl = /[\u0000-\u001f\u007f]/;
  if (r.photos.length > 6 || !r.photos.every(photoOk) || !textsOk(r.note, 600) || !textsOk(r.name, 80) || ctrl.test(r.size) || ctrl.test(r.price)) return 'pieces_shape';
  return '';
};

// ---- válaszok ----
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  // szándékosan szűk lista: amit a kezelő ezen felül küldene, azt a böngésző itt is megtagadja, nem csak élesben
  'Access-Control-Allow-Headers': 'apikey,authorization,content-type,prefer,x-upsert,x-client-info,accept',
  'Access-Control-Max-Age': '600',
};
const send = (res, status, body, headers = {}) => {
  const payload = body === undefined ? '' : Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { ...CORS, ...(body !== undefined && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json; charset=utf-8' } : {}), ...headers });
  res.end(payload);
};
const readBody = (req, cap = 20 * 1024 * 1024) => new Promise((ok, fail) => {
  const chunks = [];
  let size = 0;
  req.on('data', (c) => { size += c.length; if (size > cap) { fail(new Error('túl nagy')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => ok(Buffer.concat(chunks)));
  req.on('error', fail);
});
const json = (buf) => { try { return buf.length ? JSON.parse(buf.toString('utf8')) : {}; } catch { return undefined; } };

// Ki kérdez? A nyilvános kulcs az "apikey" fejlécben kötelező; a hitelesítő fejlécben vagy a belépőjegy áll, vagy ugyanez a kulcs.
const caller = (req) => {
  if (req.headers.apikey !== KEY) return { fail: 'key' };
  const auth = req.headers.authorization;
  if (!auth) return { user: null };
  const token = auth.replace(/^Bearer\s+/i, '');
  if (token === KEY) return { user: null };
  const s = access.get(token);
  if (!s) return { fail: 'invalid' };
  if (s.exp <= now()) return { fail: 'expired' };
  return { user: s.user };
};

const rest = async (req, res, url) => {
  const c = caller(req);
  if (c.fail === 'key') return send(res, 401, { message: 'Invalid API key', hint: 'Double check your API key.' });
  if (c.fail) return send(res, 401, { code: c.fail === 'expired' ? 'PGRST303' : 'PGRST301', message: c.fail === 'expired' ? 'JWT expired' : 'JWT invalid', details: null, hint: null });
  const editor = Boolean(c.user && c.user.editor);
  const wantRows = /return=representation/.test(req.headers.prefer || '');

  if (url.pathname === '/rest/v1/rpc/is_editor') {
    if (req.method !== 'POST') return send(res, 405, { message: 'Method not allowed' });
    return send(res, 200, editor);
  }
  if (url.pathname !== '/rest/v1/pieces') return send(res, 404, { code: 'PGRST205', message: `Could not find the table in the schema cache`, details: null, hint: null });

  // szűrők: oszlop=eq.érték / oszlop=neq.érték
  const filters = [];
  for (const [k, v] of url.searchParams) {
    if (k === 'select' || k === 'order' || k === 'limit') continue;
    const m = /^(eq|neq)\.(.*)$/.exec(v);
    if (!COLS.includes(k) || !m) return send(res, 400, { code: 'PGRST100', message: `nem értelmezhető szűrő: ${k}=${v}`, details: null, hint: null });
    filters.push((r) => (String(r[k]) === m[2]) === (m[1] === 'eq'));
  }
  // a sorszintű védelem megfelelője: aki nem szerkesztő, a rejtett sort nem látja és semmit sem módosíthat
  const visible = (r) => editor || r.status !== 'hidden';
  const matching = () => rows.filter((r) => filters.every((f) => f(r)));

  if (req.method === 'GET') {
    let out = matching().filter(visible);
    for (const part of (url.searchParams.get('order') || '').split(',').filter(Boolean).reverse()) {
      const [col, dir] = part.split('.');
      if (!COLS.includes(col)) return send(res, 400, { code: 'PGRST100', message: `nem rendezhető: ${part}`, details: null, hint: null });
      out = [...out].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
    }
    const sel = url.searchParams.get('select') || '*';
    if (sel !== '*') {
      const cols = sel.split(',');
      const unknown = cols.find((x) => !COLS.includes(x));
      if (unknown) return send(res, 400, { code: '42703', message: `column pieces.${unknown} does not exist`, details: null, hint: null });
      out = out.map((r) => Object.fromEntries(cols.map((x) => [x, r[x]])));
    }
    const max = Number(url.searchParams.get('limit'));
    if (max > 0) out = out.slice(0, max);
    return send(res, 200, out);
  }

  const denied = () => send(res, c.user ? 403 : 401, { code: '42501', message: 'new row violates row-level security policy for table "pieces"', details: null, hint: null });
  const body = req.method === 'DELETE' ? {} : json(await readBody(req));
  if (!isObj(body)) return send(res, 400, { code: 'PGRST102', message: 'Empty or invalid json', details: null, hint: null });
  const stray = Object.keys(body).find((k) => !COLS.includes(k));
  if (stray) return send(res, 400, { code: 'PGRST204', message: `Could not find the '${stray}' column of 'pieces' in the schema cache`, details: null, hint: null });
  const clash = (code, self) => rows.some((r) => r !== self && String(r.code).toLowerCase() === String(code).toLowerCase());
  const dup = () => send(res, 409, { code: '23505', message: 'duplicate key value violates unique constraint "pieces_code_lower"', details: null, hint: null });
  const bad = (name) => send(res, 400, { code: '23514', message: `new row for relation "pieces" violates check constraint "${name}"`, details: null, hint: null });

  if (req.method === 'POST') {
    if (!editor) return denied();
    const stampNow = new Date().toISOString();
    const row = { id: randomUUID(), drying: null, status: 'available', price: '', featured: false, note: {}, name: {}, photos: [], ...body, created_at: stampNow, updated_at: stampNow };
    const broken = violated(row);
    if (broken) return bad(broken);
    if (rows.some((r) => r.id === row.id)) return send(res, 409, { code: '23505', message: 'duplicate key value violates unique constraint "pieces_pkey"', details: null, hint: null });
    if (clash(row.code, null)) return dup();
    rows.push(row);
    return wantRows ? send(res, 201, [row]) : send(res, 201);
  }
  if (req.method === 'PATCH') {
    const hit = editor ? matching() : [];
    for (const r of hit) {
      const next = { ...r, ...body, id: r.id, created_at: r.created_at, updated_at: new Date().toISOString() };
      const broken = violated(next);
      if (broken) return bad(broken);
      if (clash(next.code, r)) return dup();
    }
    hit.forEach((r) => Object.assign(r, body, { updated_at: new Date().toISOString() }));
    return wantRows ? send(res, 200, hit) : send(res, 204);
  }
  if (req.method === 'DELETE') {
    const hit = editor ? matching() : [];
    rows = rows.filter((r) => !hit.includes(r));
    return wantRows ? send(res, 200, hit) : send(res, 204);
  }
  return send(res, 405, { message: 'Method not allowed' });
};

// Űrlapadatként küldött feltöltés szétszedése: { fields: { név: szöveg }, file: { type, buf } }.
const multipart = (buf, contentType) => {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  if (!m) return null;
  const sep = Buffer.from(`--${m[1] || m[2]}`);
  const out = { fields: {}, file: null };
  let at = buf.indexOf(sep);
  while (at !== -1) {
    const start = at + sep.length;
    if (buf.subarray(start, start + 2).toString() === '--') break; // záró határ
    const next = buf.indexOf(sep, start);
    if (next === -1) break;
    const part = buf.subarray(start + 2, next - 2); // a határ utáni és a következő előtti sortörés nélkül
    const split = part.indexOf('\r\n\r\n');
    if (split !== -1) {
      const head = part.subarray(0, split).toString('utf8');
      const body = part.subarray(split + 4);
      if (/filename="/i.test(head)) out.file = { type: ((/content-type:\s*([^\r\n;]+)/i.exec(head) || [])[1] || '').trim().toLowerCase(), buf: Buffer.from(body) };
      else out.fields[(/[; ]name="([^"]*)"/i.exec(head) || [])[1] || ''] = body.toString('utf8');
    }
    at = next;
  }
  return out;
};

// A képtároló a hibák valódi kódját sokszor a válasz törzsében adja – a próba is így tesz, hogy a kezelő ezt is kezelje.
const storageError = (res, statusCode, error, message) => send(res, 400, { statusCode: String(statusCode), error, message });
const storage = async (req, res, url) => {
  const publicPrefix = `/storage/v1/object/public/${BUCKET}/`;
  if (req.method === 'GET' && url.pathname.startsWith(publicPrefix)) {
    const f = files.get(decodeURIComponent(url.pathname.slice(publicPrefix.length)));
    if (!f) return storageError(res, 404, 'not_found', 'Object not found');
    return send(res, 200, f.buf, { 'Content-Type': 'image/jpeg', 'Cache-Control': f.cache });
  }
  const c = caller(req);
  if (c.fail === 'key') return send(res, 401, { message: 'Invalid API key' });
  if (c.fail) return storageError(res, 403, 'Unauthorized', c.fail === 'expired' ? 'jwt expired' : 'jwt malformed');
  const editor = Boolean(c.user && c.user.editor);
  const objectPrefix = `/storage/v1/object/${BUCKET}/`;

  if (req.method === 'POST' && url.pathname.startsWith(objectPrefix)) {
    const path = decodeURIComponent(url.pathname.slice(objectPrefix.length));
    let buf;
    try { buf = await readBody(req); } catch { return storageError(res, 413, 'Payload too large', 'The object exceeded the maximum allowed size'); }
    if (!editor) return storageError(res, 403, 'Unauthorized', 'new row violates row-level security policy');
    if (!path || path.includes('..')) return storageError(res, 400, 'InvalidKey', 'Invalid key');
    const ctype = req.headers['content-type'] || '';
    let type = ctype.split(';')[0].trim().toLowerCase();
    let cache = req.headers['cache-control'] || 'no-cache';
    // a böngészős ügyfél űrlapadatként küld: a kép a fájl-részben, a tárolási idő a cacheControl mezőben (másodperc)
    if (type === 'multipart/form-data') {
      const parts = multipart(buf, ctype);
      if (!parts || !parts.file) return storageError(res, 400, 'InvalidRequest', 'file is required');
      buf = parts.file.buf;
      type = parts.file.type;
      if (/^\d+$/.test(parts.fields.cacheControl || '')) cache = `max-age=${parts.fields.cacheControl}`;
    }
    if (type !== 'image/jpeg' || buf[0] !== 0xff || buf[1] !== 0xd8) return storageError(res, 415, 'invalid_mime_type', `mime type ${type || '?'} is not supported`);
    if (buf.length > MAX_FILE) return storageError(res, 413, 'Payload too large', 'The object exceeded the maximum allowed size');
    if (files.has(path) && req.headers['x-upsert'] !== 'true') return storageError(res, 409, 'Duplicate', 'The resource already exists');
    files.set(path, { buf, cache });
    return send(res, 200, { Key: `${BUCKET}/${path}`, Id: randomUUID() });
  }
  if (req.method === 'DELETE' && url.pathname === `/storage/v1/object/${BUCKET}`) {
    const body = json(await readBody(req));
    if (!isObj(body) || !Array.isArray(body.prefixes)) return storageError(res, 400, 'InvalidRequest', 'prefixes is required');
    const gone = editor ? body.prefixes.filter((p) => files.delete(p)) : [];
    return send(res, 200, gone.map((name) => ({ name, bucket_id: BUCKET })));
  }
  return storageError(res, 404, 'not_found', 'Route not found');
};

const auth = async (req, res, url) => {
  if (req.headers.apikey !== KEY) return send(res, 401, { message: 'Invalid API key' });
  if (req.method !== 'POST') return send(res, 405, { code: 405, msg: 'Method not allowed' });
  if (url.pathname === '/auth/v1/logout') {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const s = access.get(token);
    if (s) for (const [r, u] of renew) if (u === s.user) renew.delete(r);
    access.delete(token);
    return send(res, 204);
  }
  if (url.pathname !== '/auth/v1/token') return send(res, 404, { code: 404, msg: 'Not found' });
  const body = json(await readBody(req)) || {};
  const grant = url.searchParams.get('grant_type');
  if (grant === 'password') {
    const user = users.find((u) => u.email === String(body.email || '').toLowerCase() && u.password === body.password);
    if (!user) return send(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    return send(res, 200, issue(user));
  }
  if (grant === 'refresh_token') {
    const user = renew.get(body.refresh_token);
    if (!user) return send(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' });
    renew.delete(body.refresh_token); // a megújító jegy egyszer használható
    return send(res, 200, issue(user));
  }
  return send(res, 400, { code: 400, error_code: 'invalid_request', msg: 'unsupported_grant_type' });
};

// ---- a megépített oldal kiszolgálása ----
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const page = (res, url) => {
  let file = resolve(siteDir, `.${decodeURIComponent(url.pathname)}`);
  if (file !== siteDir && !file.startsWith(siteDir + sep)) return send(res, 403, { message: 'tilos' });
  if (existsSync(file) && statSync(file).isDirectory()) {
    if (!url.pathname.endsWith('/')) { res.writeHead(301, { Location: `${url.pathname}/${url.search}` }); return res.end(); }
    file = join(file, 'index.html');
  }
  const found = existsSync(file) && statSync(file).isFile();
  const target = found ? file : join(siteDir, '404.html');
  res.writeHead(found ? 200 : 404, { 'Content-Type': TYPES[extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  return res.end(readFileSync(target));
};

const handle = async (req, res) => {
  const url = new URL(req.url, base);
  const api = /^\/(rest|auth|storage)\/v1\//.test(url.pathname);
  try {
    if (api && req.method === 'OPTIONS') return send(res, 204);
    if (api && DELAY) await new Promise((r) => setTimeout(r, DELAY));
    if (url.pathname.startsWith('/rest/v1/')) return await rest(req, res, url);
    if (url.pathname.startsWith('/auth/v1/')) return await auth(req, res, url);
    if (url.pathname.startsWith('/storage/v1/')) return await storage(req, res, url);
    // a próba állapota (ellenőrzéshez): hány sor és mely fájlok vannak a memóriában
    if (url.pathname === '/__proba' && req.method === 'POST') {
      // csak próbához: ellenőrzés nélkül tesz be egy sort – így utánozható egy kézzel elrontott adat
      const raw = json(await readBody(req));
      if (!isObj(raw)) return send(res, 400, { message: 'JSON objektum kell' });
      const at = new Date().toISOString();
      rows.push({ id: randomUUID(), drying: null, status: 'available', price: '', featured: false, note: {}, name: {}, photos: [], created_at: at, updated_at: at, ...raw });
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/__proba') return send(res, 200, { rows: rows.map((r) => ({ code: r.code, status: r.status, photos: Array.isArray(r.photos) ? r.photos.length : -1 })), files: [...files.keys()].sort() });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { message: 'Method not allowed' });
    return page(res, url);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { message: 'próba-kiszolgáló hiba' });
    else res.end();
  }
};

// csak a saját gépről érhető el
http.createServer(handle).listen(PORT, '127.0.0.1', () => {
  console.log(`\nPróba-kezelő:   ${base}/kezelo/`);
  console.log(`Az oldal:       ${base}/termekek/#egyedi`);
  console.log(`Belépési adat:  ${join(work, 'belepes.txt')}`);
  console.log('Minden adat a memóriában van, leállításkor elvész.\n');
});
http.createServer(handle).on('error', () => { /* ahol nincs IPv6, elég az előző */ }).listen(PORT, '::1');
