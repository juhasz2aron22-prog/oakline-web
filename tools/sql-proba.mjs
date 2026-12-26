// A beállítófájl (supabase/egyedi-darabok.sql) próbája valódi Postgres-motoron (PGlite), a szolgáltató
// környezetének utánzatával: anon / authenticated szerepek, auth.users, auth.uid(), storage.buckets, storage.objects.
// Azt ellenőrzi, hogy a fájl hibátlanul és többször is lefut, és hogy a jogosultságok meg a megkötések azt
// engedik-e, amit kell: látogató, bejelentkezett nem szerkesztő és szerkesztő szerepében is.
//
// A PGlite nem része a projektnek. Egyszer le kell tölteni egy külön mappába (kb. 27 MB):
//   mkdir <mappa> && cd <mappa> && npm init -y && npm install --ignore-scripts @electric-sql/pglite
// Indítás:  node tools/sql-proba.mjs <az a mappa> supabase/egyedi-darabok.sql [uj|regi|szigoru]
//   uj      – új projekt: semmilyen jog nem jár magától a tábláknak
//   regi    – régebbi projekt: minden új tábla és függvény magától megkap minden jogot
//   szigoru – a függvények futtatása sem jár magától senkinek
// Ha a beállítófájl változik, mindhárom változatban le kell futtatni.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const [pkgDir, sqlFile, variant = 'uj'] = process.argv.slice(2);
const { PGlite } = await import(pathToFileURL(join(pkgDir, 'node_modules/@electric-sql/pglite/dist/index.js')).href);
const sql = readFileSync(sqlFile, 'utf8');
const db = new PGlite();

let pass = 0;
const fails = [];
const check = (name, ok, detail = '') => { if (ok) pass += 1; else fails.push(`${name}${detail ? ` → ${detail}` : ''}`); };
const q = async (text, params) => {
  try { const r = await db.query(text, params); return { ok: true, rows: r.rows, n: r.affectedRows ?? 0 }; } catch (e) { return { ok: false, code: e.code, msg: e.message }; }
};
const show = (r) => (r.ok ? `ok (${r.rows.length} sor, ${r.n} érintett)` : `${r.code} ${r.msg}`);

// ---- a szolgáltató környezetének utánzata ----
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  create schema storage;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now()
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
    name text, owner uuid, created_at timestamptz default now(), unique (bucket_id, name)
  );
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
`);
if (variant === 'regi') {
  // régebbi projektek: minden új tábla és függvény magától megkap minden jogot
  await db.exec(`
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `);
}
if (variant === 'szigoru') {
  // a lehető legszigorúbb alap: semmi nem jár magától, még a függvények futtatása sem
  await db.exec('alter default privileges revoke execute on functions from public;');
}

// ---- a beállítófájl futtatása ----
const version = (await db.query('select version() as v')).rows[0].v.split(' ').slice(0, 2).join(' ');
let ran = 0;
const runFile = async () => {
  try { await db.exec(sql); ran += 1; return ''; } catch (e) { return `${e.code || ''} ${e.message}${e.position ? ` (hely: ${e.position}, „${sql.slice(Math.max(0, e.position - 60), Number(e.position) + 40).replace(/\s+/g, ' ')}”)` : ''}`; }
};
const first = await runFile();
check('1. futtatás hibátlan', !first, first);
if (first) { console.log(`[${variant}] ${version}\nA beállítófájl hibával állt meg:\n  ${first}`); process.exit(1); }
const second = await runFile();
check('2. futtatás (ismételhető) hibátlan', !second, second);

// ---- szereplők ----
const editor = (await db.query("insert into auth.users (email) values ('Szerkeszto@Pelda.hu') returning id")).rows[0].id;
const guest = (await db.query("insert into auth.users (email) values ('vendeg@pelda.hu') returning id")).rows[0].id;
// az útmutató 5. lépése, szándékosan más kis-nagybetűvel beírt címmel
const step5 = `
  insert into public.editors (user_id)
  select id from auth.users where lower(email) = lower('szerkeszto@PELDA.hu')
  on conflict do nothing;
`;
await db.exec(step5);
await db.exec(step5);
const editors = (await db.query('select count(*)::int as n from public.editors')).rows[0].n;
check('szerkesztő felvétele (kétszer futtatva is egy sor)', editors === 1, `sorok: ${editors}`);

const as = async (role, sub, fn) => {
  await db.query("select set_config('request.jwt.claims', $1, false)", [sub ? JSON.stringify({ sub, role }) : '']);
  await db.exec(`set role ${role};`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
};
const denied = (r) => !r.ok && r.code === '42501';

// ---- jogok a jogosultsági táblák szerint ----
const priv = async (role, table, what) => (await db.query('select has_table_privilege($1, $2, $3) as p', [role, table, what])).rows[0].p;
const fpriv = async (role, fn) => (await db.query("select has_function_privilege($1, $2, 'execute') as p", [role, fn])).rows[0].p;
check('anon: pieces olvasható', await priv('anon', 'public.pieces', 'select'));
for (const w of ['insert', 'update', 'delete', 'truncate', 'references', 'trigger']) check(`anon: pieces ${w} nincs`, !(await priv('anon', 'public.pieces', w)));
for (const w of ['select', 'insert', 'update', 'delete']) check(`authenticated: pieces ${w} van`, await priv('authenticated', 'public.pieces', w));
for (const w of ['truncate', 'references', 'trigger']) check(`authenticated: pieces ${w} nincs`, !(await priv('authenticated', 'public.pieces', w)));
for (const role of ['anon', 'authenticated']) for (const w of ['select', 'insert', 'update', 'delete', 'truncate']) check(`${role}: editors ${w} nincs`, !(await priv(role, 'public.editors', w)));
check('anon: is_editor nem futtatható', !(await fpriv('anon', 'public.is_editor()')));
check('authenticated: is_editor futtatható', await fpriv('authenticated', 'public.is_editor()'));
check('authenticated: piece_photos_ok futtatható', await fpriv('authenticated', 'public.piece_photos_ok(jsonb)'));
check('authenticated: piece_texts_ok futtatható', await fpriv('authenticated', 'public.piece_texts_ok(jsonb, integer)'));

// ---- minta adatok ----
const ID1 = '11111111-1111-4111-8111-111111111111';
const ph = (id, stem, s = 640, l = 1200) => ({ s: `${id}/${stem}-${s}.jpg`, sw: s, l: `${id}/${stem}-${l}.jpg`, lw: l });
const good = {
  id: ID1, code: 'T-001', species: 'oak', kind: 'slab', size: '60 × 900 × 2400 mm', drying: 'kiln', status: 'available',
  price: '185 000 Ft + áfa', featured: true,
  note: { hu: 'Élénk rajzolat, az egyik végén rövid repedés.', de: 'Lebhafte Maserung.' }, name: { hu: 'Tölgy asztallap-szelet' },
  photos: [ph(ID1, '0123456789'), ph(ID1, 'abcdef0123', 500, 500)],
};
const COLS = ['id', 'code', 'species', 'kind', 'size', 'drying', 'status', 'price', 'featured', 'note', 'name', 'photos'];
const insert = (row) => {
  const cols = COLS.filter((c) => c in row);
  const vals = cols.map((c) => (['note', 'name', 'photos'].includes(c) ? JSON.stringify(row[c]) : row[c]));
  return q(`insert into public.pieces (${cols.join(', ')}) values (${cols.map((c, i) => `$${i + 1}${['note', 'name', 'photos'].includes(c) ? '::jsonb' : ''}`).join(', ')}) returning id, created_at, updated_at`, vals);
};
const uuid = () => crypto.randomUUID();
let seq = 100;
const variantOf = (patch) => { const id = uuid(); seq += 1; return { ...good, id, code: `B-${seq}`, photos: [ph(id, '0123456789')], ...patch }; };

// ---- szerkesztő ----
await as('authenticated', editor, async () => {
  const me = await q('select public.is_editor() as e');
  check('szerkesztő: is_editor igaz', me.ok && me.rows[0].e === true, show(me));
  const a = await insert(good);
  check('szerkesztő: érvényes darab felvehető', a.ok, show(a));
  const h = await insert(variantOf({ code: 'R-001', status: 'hidden', photos: [], note: {}, name: {} }));
  check('szerkesztő: rejtett, fotó nélküli darab felvehető', h.ok, show(h));
  const edge = await insert(variantOf({ code: 'E-001', note: { hu: 'ő'.repeat(600), fr: 'é', de: 'ü', ro: 'ș' }, name: { hu: 'Ű'.repeat(80) }, drying: null, price: '' }));
  check('szerkesztő: határértékek (600 és 80 jel, mind a négy nyelv) elfogadva', edge.ok, show(edge));
  const six = await insert(variantOf({ code: 'E-002', photos: Array.from({ length: 6 }, (_, i) => ph(ID1, `000000000${i}`)) }));
  check('szerkesztő: hat fotó elfogadva', six.ok, show(six));
  const all = await q('select code, status from public.pieces order by code');
  check('szerkesztő: a rejtettet is látja', all.ok && all.rows.some((r) => r.status === 'hidden') && all.rows.length === 4, show(all));

  const dup = await insert(variantOf({ code: 't-001' }));
  check('azonos azonosító más betűzéssel: elutasítva (23505)', !dup.ok && dup.code === '23505', show(dup));
  const dupId = await insert({ ...good, code: 'T-777' });
  check('azonos belső azonosító: elutasítva (23505)', !dupId.ok && dupId.code === '23505', show(dupId));

  const bad = {
    'azonosító szóközzel': { code: 'T 01' },
    'azonosító 31 jel': { code: 'T'.repeat(31) },
    'ismeretlen fafaj': { species: 'pine' },
    'ismeretlen típus': { kind: 'beam' },
    'üres méret': { size: '' },
    'méret 81 jel': { size: 'x'.repeat(81) },
    'ismeretlen szárítás': { drying: 'sun' },
    'ismeretlen állapot': { status: 'gone' },
    'ár 81 jel': { price: '1'.repeat(81) },
    'fotók nem lista': { photos: {} },
    'hét fotó': { photos: Array.from({ length: 7 }, (_, i) => ph(ID1, `000000000${i}`)) },
    'fotó fölös mezővel': { photos: [{ ...ph(ID1, '0123456789'), x: 1 }] },
    'fotó „..” útvonallal': { photos: [{ s: '../../auth/v1/x', sw: 1, l: '../x', lw: 1 }] },
    'fotó szám útvonallal': { photos: [{ s: 1, sw: 640, l: `${ID1}/0123456789-1200.jpg`, lw: 1200 }] },
    'fotó szöveges szélességgel': { photos: [{ ...ph(ID1, '0123456789'), sw: '640' }] },
    'fotó nagy változat nélkül': { photos: [{ s: `${ID1}/0123456789-640.jpg`, sw: 640 }] },
    'fotó nem jpg': { photos: [{ ...ph(ID1, '0123456789'), l: `${ID1}/0123456789-1200.png` }] },
    'fotó nem objektum': { photos: ['a.jpg'] },
    'fotó null': { photos: [null] },
    'megjegyzés ismeretlen nyelven': { note: { en: 'x' } },
    'megjegyzés szám': { note: { hu: 5 } },
    'megjegyzés 601 jel': { note: { hu: 'x'.repeat(601) } },
    'megjegyzés lista': { note: ['x'] },
    'saját név 81 jel': { name: { hu: 'x'.repeat(81) } },
    'saját név beágyazott objektum': { name: { hu: { a: 1 } } },
    'méret sortöréssel': { size: '60\n900' },
    'ár sortöréssel': { price: '1\r\nBcc: x' },
    'méret tabulátorral': { size: '60\t900' },
  };
  for (const [name, patch] of Object.entries(bad)) {
    const r = await insert(variantOf(patch));
    check(`hibás érték elutasítva: ${name}`, !r.ok && r.code === '23514', show(r));
  }
  const nullNote = await insert(variantOf({ note: null })); // JSON null: nem objektum
  check('megjegyzés null: elutasítva', !nullNote.ok && nullNote.code === '23514', show(nullNote));
  const sqlNull = await q('update public.pieces set photos = null where id = $1', [ID1]);
  check('fotólista üresre (NULL) nem állítható', !sqlNull.ok && sqlNull.code === '23502', show(sqlNull));

  const before = (await q('select updated_at from public.pieces where id = $1', [ID1])).rows[0].updated_at;
  await new Promise((r) => setTimeout(r, 30));
  const up = await q("update public.pieces set status = 'reserved', price = '190 000 Ft + áfa' where id = $1 returning status, updated_at", [ID1]);
  check('szerkesztő: módosíthat', up.ok && up.rows.length === 1 && up.rows[0].status === 'reserved', show(up));
  check('módosításkor frissül az updated_at', up.ok && new Date(up.rows[0].updated_at) > new Date(before));
  const upBad = await q("update public.pieces set photos = $2::jsonb where id = $1", [ID1, JSON.stringify([{ s: '../x', l: '../y', sw: 1, lw: 1 }])]);
  check('módosítással sem írható be hibás fotó', !upBad.ok && upBad.code === '23514', show(upBad));

  const o1 = await q("insert into storage.objects (bucket_id, name, owner) values ('pieces', $1, $2) returning id", [`${ID1}/0123456789-640.jpg`, editor]);
  check('szerkesztő: tölthet fel képet a tárolóba', o1.ok, show(o1));
  const o2 = await q("insert into storage.objects (bucket_id, name, owner) values ('masik', 'x.jpg', $1)", [editor]);
  check('szerkesztő: más tárolóba nem tölthet', denied(o2), show(o2));
  const o3 = await q("select name from storage.objects where bucket_id = 'pieces'");
  check('szerkesztő: látja a feltöltött fájlt', o3.ok && o3.rows.length === 1, show(o3));
});

// más tároló a próbához (rendszergazdaként), benne egy idegen fájl
await db.exec("insert into storage.buckets (id, name, public) values ('masik', 'masik', false); insert into storage.objects (bucket_id, name) values ('masik', 'idegen.jpg');");

// ---- látogató (belépés nélkül) ----
await as('anon', '', async () => {
  const s = await q('select code, status, note from public.pieces order by code');
  check('látogató: csak a nem rejtett darabokat látja', s.ok && s.rows.length === 3 && s.rows.every((r) => r.status !== 'hidden'), show(s));
  const h = await q("select code from public.pieces where status = 'hidden'");
  check('látogató: rejtettre szűrve sem kap semmit', h.ok && h.rows.length === 0, show(h));
  check('látogató: nem vehet fel darabot', denied(await insert(variantOf({ code: 'A-001' }))));
  check('látogató: nem módosíthat', denied(await q("update public.pieces set price = '1 Ft'")));
  check('látogató: nem törölhet', denied(await q('delete from public.pieces')));
  check('látogató: a szerkesztők tábláját nem olvashatja', denied(await q('select * from public.editors')));
  check('látogató: nem veheti fel magát szerkesztőnek', denied(await q('insert into public.editors (user_id) values ($1)', [guest])));
  check('látogató: is_editor nem hívható', denied(await q('select public.is_editor()')));
  check('látogató: a tárolóba nem tölthet fel', denied(await q("insert into storage.objects (bucket_id, name) values ('pieces', 'x.jpg')")));
  const ls = await q('select name from storage.objects');
  check('látogató: a tároló fájljait nem listázhatja', ls.ok && ls.rows.length === 0, show(ls));
  const del = await q("delete from storage.objects where bucket_id = 'pieces'");
  check('látogató: a tárolóból nem törölhet', del.ok && del.n === 0, show(del));
});

// ---- bejelentkezett, de nem szerkesztő ----
await as('authenticated', guest, async () => {
  const me = await q('select public.is_editor() as e');
  check('nem szerkesztő: is_editor hamis', me.ok && me.rows[0].e === false, show(me));
  const s = await q('select code, status from public.pieces');
  check('nem szerkesztő: csak a nem rejtett darabokat látja', s.ok && s.rows.length === 3 && s.rows.every((r) => r.status !== 'hidden'), show(s));
  check('nem szerkesztő: nem vehet fel darabot', denied(await insert(variantOf({ code: 'G-001' }))));
  const up = await q("update public.pieces set price = '1 Ft' returning id");
  check('nem szerkesztő: a módosítása semmit sem érint', up.ok && up.rows.length === 0, show(up));
  const del = await q('delete from public.pieces returning id');
  check('nem szerkesztő: a törlése semmit sem érint', del.ok && del.rows.length === 0, show(del));
  check('nem szerkesztő: a szerkesztők tábláját nem olvashatja', denied(await q('select * from public.editors')));
  check('nem szerkesztő: nem veheti fel magát szerkesztőnek', denied(await q('insert into public.editors (user_id) values ($1)', [guest])));
  check('nem szerkesztő: a tárolóba nem tölthet fel', denied(await q("insert into storage.objects (bucket_id, name) values ('pieces', 'y.jpg')")));
  const ls = await q('select name from storage.objects');
  check('nem szerkesztő: a tároló fájljait nem listázhatja', ls.ok && ls.rows.length === 0, show(ls));
  const od = await q("delete from storage.objects where bucket_id = 'pieces' returning id");
  check('nem szerkesztő: a tárolóból nem törölhet', od.ok && od.rows.length === 0, show(od));
});

// ---- szerkesztő: más tárolóhoz nem fér hozzá, törölni tud ----
await as('authenticated', editor, async () => {
  const other = await q("select name from storage.objects where bucket_id = 'masik'");
  check('szerkesztő: más tároló fájljait nem látja', other.ok && other.rows.length === 0, show(other));
  const od = await q("delete from storage.objects where bucket_id = 'masik' returning id");
  check('szerkesztő: más tárolóból nem törölhet', od.ok && od.rows.length === 0, show(od));
});

// ---- harmadik futtatás, már adatokkal: semmit nem ront el ----
const countBefore = (await db.query('select count(*)::int as n from public.pieces')).rows[0].n;
const third = await runFile();
check('3. futtatás adatokkal hibátlan', !third, third);
const state = (await db.query(`
  select
    (select count(*)::int from public.pieces) as pieces,
    (select count(*)::int from public.editors) as editors,
    (select count(*)::int from storage.buckets where id = 'pieces' and public and file_size_limit = 3145728 and allowed_mime_types = array['image/jpeg']) as bucket,
    (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'pieces') as piece_policies,
    (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'editors') as editor_policies,
    (select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects') as storage_policies,
    (select count(*)::int from pg_constraint where conrelid = 'public.pieces'::regclass and conname = 'pieces_shape') as shape,
    (select count(*)::int from pg_trigger where tgrelid = 'public.pieces'::regclass and not tgisinternal) as triggers,
    (select relrowsecurity from pg_class where oid = 'public.pieces'::regclass) as rls_pieces,
    (select relrowsecurity from pg_class where oid = 'public.editors'::regclass) as rls_editors
`)).rows[0];
check('az adatok megmaradtak', state.pieces === countBefore && state.editors === 1, JSON.stringify(state));
check('a képtároló beállítása rendben (nyilvános, 3 MB, csak JPEG)', state.bucket === 1, JSON.stringify(state));
check('szabályok száma: 5 a darabokon, 0 a szerkesztőkön, 4 a tárolón', state.piece_policies === 5 && state.editor_policies === 0 && state.storage_policies === 4, JSON.stringify(state));
check('egy megkötés, egy trigger, a sorszintű védelem mindkét táblán be van kapcsolva', state.shape === 1 && state.triggers === 1 && state.rls_pieces && state.rls_editors, JSON.stringify(state));

await as('authenticated', editor, async () => {
  const still = await q("update public.pieces set status = 'sold' where id = $1 returning status", [ID1]);
  check('újrafuttatás után a szerkesztő továbbra is módosíthat', still.ok && still.rows.length === 1, show(still));
  const del = await q('delete from public.pieces where id = $1 returning id', [ID1]);
  check('szerkesztő: törölhet darabot', del.ok && del.rows.length === 1, show(del));
  const od = await q("delete from storage.objects where bucket_id = 'pieces' returning id");
  check('szerkesztő: törölhet képet a tárolóból', od.ok && od.rows.length === 1, show(od));
});
// a felhasználó törlésével a szerkesztői sora is megszűnik
await db.query('delete from auth.users where id = $1', [editor]);
check('törölt felhasználó nem marad szerkesztő', (await db.query('select count(*)::int as n from public.editors')).rows[0].n === 0);

console.log(`[${variant}] ${version} · a fájl ${ran}× lefutott · ${pass} ellenőrzés rendben, ${fails.length} hibás`);
fails.forEach((f) => console.log(`  HIBA: ${f}`));
process.exit(fails.length ? 1 : 0);
