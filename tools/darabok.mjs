// Egyedi darabok beolvasása a darabok/ mappából.
// Darabonként egy almappa (a neve a darab azonosítója, pl. D-03), benne az adatok.txt és a fotók.
// A kitöltendő minta: darabok/_SABLON/adatok.txt · a menet leírása: darabok/OLVASS-EL.txt
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const PHOTO_EXT = /\.(jpe?g|png|webp|heic|heif|bmp|tiff?)$/i;
// képnek látszik, de ilyen formában nem tudjuk felhasználni – szólunk róla, hogy ne maradjon ki szó nélkül
const OTHER_IMAGE = /\.(jfif|jpe|jp2|gif|avif|jxl|svg|ico|psd|dng|raw|cr2|cr3|nef|arw)$/i;
export const MAX_PHOTOS = 6;
export const WIDTHS = [640, 1200];
// az átméretezett fotók helye és neve: src/assets/img/unique/<azonosító>-<sorszám>-<szélesség>.webp
export const OUT_DIR = 'src/assets/img/unique';
export const outName = (id, n, w) => `${id}-${n}-${w}.webp`;
// csak a pontosan ilyen nevű fájl számít a program által készítettnek (a kézzel betett „dio-01-640.webp” nem)
const OUT_RE = new RegExp(`^(.+)-([1-9]\\d*)-(${WIDTHS.join('|')})\\.webp$`, 'i');

// A darabok mappája; próbához felülírható az OAKLINE_DARABOK környezeti változóval.
export const piecesDir = (root) => process.env.OAKLINE_DARABOK || join(root, 'darabok');

// ékezet, kis-nagybetű és fölös szóköz nélkül hasonlítunk: „Tölgy”, „tolgy”, „ TÖLGY ” ugyanaz
const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// a végéről az írásjel sem számít: „Igen!” = igen, „elkelt.” = elkelt
const plain = (s) => fold(s).replace(/[\s.!?,;:]+$/, '');
const lower = (s) => s.toLowerCase();
const natural = (a, b) => a.localeCompare(b, 'hu', { numeric: true, sensitivity: 'base' });
const cut = (s, n = 60) => (s.length > n ? `${s.slice(0, n)}…` : s);
const az = (word) => (/^[aáeéiíoóöőuúüű]/i.test(word) ? 'az' : 'a');
const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const list = (dir) => { try { return readdirSync(dir); } catch { return []; } };

// Olvasási hiba emberi szóval (programozói hibalista helyett).
const REASONS = {
  EBUSY: 'most egy másik program használja – zárd be benne, és indítsd újra',
  EPERM: 'a gép nem engedi megnyitni – lehet, hogy egy másik programban nyitva van; zárd be, és indítsd újra',
  EACCES: 'a gép nem engedi megnyitni – lehet, hogy egy másik programban nyitva van; zárd be, és indítsd újra',
  ENOENT: 'közben eltűnt – indítsd újra',
  NEM_SZOVEG: 'nem szöveges fájlnak látszik – nyisd meg a Jegyzettömbbel, és mentsd el újra (Mentés másként, Kódolás: UTF-8)',
};
const why = (e) => REASONS[e?.code] || `a gép üzenete: ${cut(String(e?.message || e).split(/\r?\n/)[0], 120)}`;

// A Jegyzettömb mentése lehet UTF-8, „Unicode” (UTF-16) vagy régi közép-európai (ANSI) is.
export function readText(file) {
  const buf = readFileSync(file);
  const decode = (encoding) => new TextDecoder(encoding).decode(buf).replace(/^\uFEFF/, '');
  if (buf[0] === 0xff && buf[1] === 0xfe) return decode('utf-16le');
  if (buf[0] === 0xfe && buf[1] === 0xff) return decode('utf-16be');
  // jelölés nélküli UTF-16: a betűk többségénél minden második bájt nulla – ebből látszik, melyik fajta
  const head = buf.subarray(0, 4000);
  const zeros = [0, 0];
  head.forEach((b, i) => { if (b === 0) zeros[i % 2] += 1; });
  if (zeros[1] > head.length / 8 && zeros[1] > zeros[0] * 4) return decode('utf-16le');
  if (zeros[0] > head.length / 8 && zeros[0] > zeros[1] * 4) return decode('utf-16be');
  if (zeros[0] + zeros[1]) throw Object.assign(new Error('nem szöveges fájl'), { code: 'NEM_SZOVEG' });
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, '');
  } catch {
    return decode('windows-1250');
  }
}

const FIELDS = {
  fafaj: 'species', fajta: 'kind', tipus: 'kind', meret: 'size', szaritas: 'drying', allapot: 'status', ar: 'price', kiemelt: 'featured',
  megjegyzes: 'note.hu', 'megjegyzes hu': 'note.hu', 'megjegyzes fr': 'note.fr', 'megjegyzes de': 'note.de', 'megjegyzes ro': 'note.ro',
  megnevezes: 'name.hu', 'megnevezes hu': 'name.hu', 'megnevezes fr': 'name.fr', 'megnevezes de': 'name.de', 'megnevezes ro': 'name.ro',
};
// csak ezek a mezők folytatódhatnak több sorban (megjegyzés, megnevezés – minden nyelven)
const FREE_TEXT = /^(note|name)\./;

const VALUES = {
  species: {
    oak: ['tolgy', 'europai tolgy', 'oak'],
    walnut: ['dio', 'fekete dio', 'walnut'],
    acacia: ['akac', 'robinia', 'acacia'],
    other: ['egyeb', 'mas', 'other'],
  },
  kind: {
    slab: ['ronkszelet', 'szelet', 'slab'],
    plank: ['szeles pallo', 'pallo', 'plank'],
    pair: ['pallopar', 'osszetartozo pallopar', 'par', 'pair'],
  },
  drying: {
    air: ['legszaraz', 'legszaritott', 'air'],
    kiln: ['muszaritott', 'szaritott', 'kiln'],
  },
  status: {
    available: ['elerheto', 'elado', 'kaphato', 'available'],
    reserved: ['foglalt', 'reserved'],
    sold: ['elkelt', 'eladva', 'sold'],
    hidden: ['rejtett', 'vazlat', 'hidden'],
  },
};
const CHOICES = {
  species: 'tölgy / dió / akác / egyéb',
  kind: 'rönkszelet / széles palló / pallópár',
  drying: 'légszáraz / műszárított (vagy üresen)',
  status: 'elérhető / foglalt / elkelt / rejtett',
};
const LABELS = { species: 'Fafaj', kind: 'Fajta', size: 'Méret', drying: 'Szárítás', status: 'Állapot', price: 'Ár', featured: 'Kiemelt' };
const TEXT_LABELS = { note: 'Megjegyzés', name: 'Megnevezés' };
// a mező neve úgy, ahogy az adatlapon áll: „Állapot”, „Megjegyzés FR”
const labelOf = (key) => {
  if (LABELS[key]) return LABELS[key];
  const [group, lang] = key.split('.');
  return `${TEXT_LABELS[group]}${lang === 'hu' ? '' : ` ${lang.toUpperCase()}`}`;
};
const YES = ['igen', 'i', 'x', '1', 'yes', 'y'];
const NO = ['', 'nem', 'n', '0', 'no', '-'];
const lookup = (field, value) => Object.keys(VALUES[field]).find((k) => VALUES[field][k].includes(plain(value))) || '';
// a választható értékű mezők (és a Kiemelt) értéke egységes alakban; '' ha nem érvényes választás
const choice = (key, value) => (VALUES[key] ? lookup(key, value) : key === 'featured' && YES.includes(plain(value)) ? 'yes' : '');

// „60x900x2400”, „60x900x2400mm” → „60 × 900 × 2400 mm”; „kb. 60x900x2400” → „kb. 60 × 900 × 2400 mm”.
// Amiben a számok mellett már mértékegység áll („6 cm x 90 cm x 2,4 m”), azt nem bántjuk.
const NUM = String.raw`(?:\d{1,3}(?: \d{3})+|\d+)(?:[.,]\d+)?`;
const SIZE_CHAIN = new RegExp(String.raw`${NUM}(?:[-–/]${NUM})?(?: × ${NUM}(?:[-–/]${NUM})?)+`);
function normSize(v) {
  const s = v.trim().replace(/\s+/g, ' ').replace(/(\d)\s*[x×*]\s*(?=\d)/gi, '$1 × ').replace(/(\d)(mm|cm|dm|m)\b/gi, '$1 $2');
  if (/\d\s*(mm|cm|dm|m)\b/i.test(s)) return s;
  const chain = SIZE_CHAIN.exec(s);
  if (chain) return `${s.slice(0, chain.index + chain[0].length)} mm${s.slice(chain.index + chain[0].length)}`;
  return /^[\d.,\s]+$/.test(s) ? `${s} mm` : s;
}

// „Mező: érték” sor szétszedése; null, ha a kettőspont előtt nem ismert mezőnév áll
function splitKey(l) {
  const colon = l.indexOf(':');
  const key = colon > 0 ? FIELDS[fold(l.slice(0, colon))] : '';
  return key ? { key, value: l.slice(colon + 1).trim() } : null;
}

// Kettőspont nélküli sor, amely mezőnévvel kezdődik: „Szárítás légszáraz”, „Kiemelt igen”.
// sure: a folytatás tényleg a mező értékének látszik – megjegyzés közben csak ilyenkor szólunk
// („Szárítás után gyalulva” maradhat a megjegyzés része).
function missingColon(l) {
  const words = l.split(/\s+/);
  for (const n of [2, 1]) {
    const label = words.slice(0, n).join(' ');
    const key = words.length >= n ? FIELDS[fold(label)] : '';
    if (!key) continue;
    const rest = words.slice(n).join(' ');
    const sure = !rest || Boolean(choice(key, rest))
      || (key === 'featured' && NO.includes(plain(rest)))
      || (key === 'size' && /^(kb\.?\s*)?\d+([.,]\d+)?\s*[x×*]\s*\d/i.test(rest))
      || (key === 'price' && /\d/.test(rest))
      || (n === 2 && /^[A-Z]{2}$/.test(words[1]));
    return { key, label, rest, sure };
  }
  return null;
}

// Elírt mezőnév („Kiemlet: igen”, „Mérete: …”): két szó távolsága betűcserével, -kihagyással, -felcseréléssel számolva.
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1]));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
// A kettőspont előtti rész majdnem egy mezőnév: egy betű eltérés („Kiemlet”, „Alapot”), rövid toldalék („Állapota”)
// vagy hozzáírt szó („Méret (mm)”). Szándékosan szűk, hogy a „Szállítás: …” ne számítson elírt „Szárítás”-nak;
// a kétbetűs „Ár” kimarad, ahhoz túl sok rövid szó hasonlít („Ág: …”).
function nearKey(prefix) {
  const p = fold(prefix);
  return Object.keys(FIELDS).find((k) => k.length >= 5 && (distance(p, k) <= 1 || (p.startsWith(k) && (p.length - k.length <= 2 || ' ('.includes(p[k.length]))))) || '';
}

// Egy adatok.txt beolvasása: „Mező: érték” sorok, a # kezdetű sor megjegyzés.
// A megjegyzés és a megnevezés több sorban is folytatódhat; ami sehová nem tehető, az hiba (semmi nem vész el szó nélkül).
function parseSheet(text) {
  const entries = []; // minden „Mező:” sor egy bejegyzés – így az ismétlődés is látszik
  const errors = [];
  const warnings = [];
  const commented = []; // „# Állapot: elkelt”: kitöltött sornak látszik, de # áll előtte
  const noColon = new Set(); // mezők, amelyeknél a kettőspont hiányzott (ne szóljunk kétszer ugyanazért)
  let open = null; // a nyitott megjegyzés / megnevezés, amelyhez a következő sor még hozzátartozhat
  for (const line of text.split(/\r?\n|\r/)) {
    const l = line.trim();
    if (!l) { if (open && !open.value) open = null; continue; } // üres sor: a még üres mező itt lezárul
    if (l.startsWith('#')) {
      const c = splitKey(l.replace(/^#+\s*/, ''));
      if (c && choice(c.key, c.value)) commented.push({ ...c, line: l });
      continue;
    }
    const entry = splitKey(l);
    if (entry) {
      entries.push(entry);
      open = FREE_TEXT.test(entry.key) ? entry : null;
      continue;
    }
    const colon = l.indexOf(':');
    const near = colon > 0 && colon <= 24 ? nearKey(l.slice(0, colon)) : '';
    if (near) {
      errors.push(`ilyen mezőt nem ismerek: „${l.slice(0, colon).trim()}” (a sor: „${cut(l)}”). Ha erre gondoltál: „${labelOf(FIELDS[near])}:”, javítsd ki; ha ez a megjegyzés szövege, fogalmazd át úgy, hogy ne mezőnévvel kezdődjön.`);
      continue;
    }
    const m = missingColon(l);
    if (m && (!open || m.sure)) {
      noColon.add(m.key);
      errors.push(`ebből a sorból hiányzik a kettőspont: „${cut(l)}” – így írd: „${m.label}:${m.rest ? ` ${cut(m.rest, 40)}` : ''}”.`);
      continue;
    }
    if (open) { open.value = open.value ? `${open.value} ${l}` : l; continue; } // a megjegyzés folytatása új sorban
    errors.push(`nem tudom, hova tartozik ez a sor: „${cut(l)}” – ha a megjegyzés része, írd a „Megjegyzés:” sorba vagy közvetlenül alá; ha nem kell, töröld, vagy tegyél elé # jelet.`);
  }

  const raw = {};
  for (const key of new Set(entries.map((e) => e.key))) {
    const values = entries.filter((e) => e.key === key).map((e) => e.value);
    const filled = [...new Map(values.filter(Boolean).map((v) => [fold(v), v])).values()]; // a különböző kitöltött értékek
    const label = labelOf(key);
    raw[key] = filled[0] || '';
    if (filled.length > 1) errors.push(`${az(label)} ${label} sor többször szerepel, eltérő értékkel (${filled.map((v) => `„${cut(v, 30)}”`).join(' és ')}) – csak az egyik maradjon.`);
    else if (values.length > 1 && filled.length) warnings.push(`${az(label)} ${label} sor többször szerepel – a kitöltöttet vettem figyelembe, a fölösleges sort töröld.`);
  }
  for (const c of commented) {
    if (choice(c.key, raw[c.key] || '') !== choice(c.key, c.value)) warnings.push(`a „${cut(c.line)}” sort nem olvasom be, mert # jellel kezdődik. Ha ezt akartad beállítani, a # nélküli „${labelOf(c.key)}:” sorba írd.`);
  }
  return { raw, errors, warnings, noColon };
}

// Az eredeti fotók a darab mappájában, név szerint sorban (1.jpg, 2.jpg, …) – az első a fő fotó.
export function sourcePhotos(dir) {
  return list(dir).filter((f) => PHOTO_EXT.test(f) && isFile(join(dir, f))).sort(natural);
}

// A már átméretezett fotók egy darabhoz: ["unique/D-03-1", "unique/D-03-2", …]
// A darabot kis-nagybetűtől függetlenül keressük (a mappa átnevezése d-03 → D-03 ne számítson másik darabnak),
// a nevet viszont úgy adjuk vissza, ahogy a fájl a lemezen áll: a tárhely megkülönbözteti a kis- és nagybetűt.
export function readyPhotos(root, id) {
  const found = new Map(); // "D-03-1" → { sorszám, a meglévő szélességek }
  for (const f of list(join(root, OUT_DIR))) {
    const m = OUT_RE.exec(f);
    if (!m || lower(m[1]) !== lower(id)) continue;
    const name = `${m[1]}-${m[2]}`;
    if (!found.has(name)) found.set(name, { n: +m[2], widths: new Set() });
    found.get(name).widths.add(+m[3]);
  }
  return [...found].filter(([, p]) => WIDTHS.every((w) => p.widths.has(w)))
    .sort(([a, p], [b, q]) => (p.n - q.n) || (b.startsWith(`${id}-`) - a.startsWith(`${id}-`)))
    .filter(([, p], i, all) => !i || all[i - 1][1].n !== p.n)
    .map(([name]) => `unique/${name}`);
}

// Minden átméretezett fájl a darab kisbetűs azonosítója szerint – a levett darabok képeinek kitakarításához.
export function readyFiles(root) {
  const byId = {};
  for (const f of list(join(root, OUT_DIR))) {
    const m = OUT_RE.exec(f);
    if (m) (byId[lower(m[1])] ||= []).push(f);
  }
  return byId;
}

// A minta maga van-e kitöltve (az Állapot előre beírt „elérhető” értéke nem számít annak).
function templateTouched(dir) {
  try {
    const { raw, errors } = parseSheet(readText(join(dir, 'adatok.txt')));
    return errors.length > 0 || sourcePhotos(dir).length > 0 || Object.entries(raw).some(([k, v]) => v && !(k === 'status' && lookup('status', v) === 'available'));
  } catch {
    return false;
  }
}

// A darabok beolvasása és ellenőrzése.
// Visszaad: items (megjelenítési sorrendben, a rejtettek nélkül), hidden (rejtett azonosítók), errors, warnings.
export function readPieces(root) {
  const base = piecesDir(root);
  const out = { dir: base, items: [], hidden: [], errors: [], warnings: [] };
  if (!existsSync(base)) return out;
  let names;
  try {
    names = readdirSync(base);
  } catch (e) {
    out.errors.push(`a darabok mappát nem tudtam megnyitni (${why(e)}).`);
    return out;
  }

  // Ami közvetlenül a darabok mappában áll, azt a program nem olvassa be – szólunk, hogy ne maradjon ki szó nélkül.
  const loose = names.filter((f) => isFile(join(base, f)));
  const loosePhotos = loose.filter((f) => PHOTO_EXT.test(f) || OTHER_IMAGE.test(f));
  if (loosePhotos.length) out.warnings.push(`a darabok mappában közvetlenül ${loosePhotos.length} kép van (pl. ${loosePhotos[0]}) – ${loosePhotos.length > 1 ? 'ezeket' : 'ezt'} nem veszem figyelembe. A fotók a darab saját mappájába valók (pl. darabok\\D-03).`);
  const looseSheet = loose.find((f) => /^adatok.*\.txt$/i.test(f));
  if (looseSheet) out.warnings.push(`a darabok mappában közvetlenül ott van egy adatlap (${looseSheet}) – nem olvasom be. Az adatlap a darab saját mappájába való (pl. darabok\\D-03\\adatok.txt).`);

  const folders = [];
  for (const f of names.filter((n) => isDir(join(base, n))).sort(natural)) {
    if (f.startsWith('.')) continue;
    if (fold(f) === '_sablon') {
      if (templateTouched(join(base, f))) out.warnings.push(`${f}: magát a mintát töltötted ki (vagy fotót tettél mellé), de ezt a mappát a program nem olvassa be. Másold le a mappát, a másolatot nevezd át a darab azonosítójára (pl. D-03), és azt töltsd ki.`);
    } else if (f.startsWith('_')) {
      out.warnings.push(`„${f}”: az aláhúzással kezdődő mappát kihagyom. Ha ez egy darab, nevezd át az azonosítójára (pl. D-03).`);
    } else folders.push(f);
  }

  for (const id of folders) {
    const dir = join(base, id);
    const err = (m) => out.errors.push(`${id}: ${m}`);
    const warn = (m) => out.warnings.push(`${id}: ${m}`);

    if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(id)) {
      err('a mappa neve csak ékezet nélküli betűt, számot és kötőjelet tartalmazhat (pl. D-03).');
      continue;
    }
    const twin = folders.find((f) => f !== id && lower(f) === lower(id));
    if (twin) {
      err(`van egy „${twin}” nevű mappa is – a két név csak kis- és nagybetűben tér el, így nem tudom megkülönböztetni őket. Az egyiket nevezd át.`);
      continue;
    }

    let files;
    let text;
    try {
      files = readdirSync(dir);
      const sheets = files.filter((f) => /\.txt$/i.test(f));
      const name = sheets.find((f) => fold(f) === 'adatok.txt') || (sheets.length === 1 ? sheets[0] : '');
      if (!name) {
        err(sheets.length ? 'több szövegfájl van a mappában – az adatlap neve legyen adatok.txt.' : 'hiányzik az adatok.txt (másold át a _SABLON mappából, és töltsd ki).');
        continue;
      }
      if (isDir(join(dir, name))) {
        err(`az „${name}” itt egy mappa, nem szövegfájl. Töröld, és másold a helyére az adatok.txt-t a _SABLON mappából.`);
        continue;
      }
      if (fold(name) !== 'adatok.txt') warn(`az adatlap neve itt „${name}” – nevezd át adatok.txt-re (más néven a biztonsági mentésbe sem kerül be).`);
      text = readText(join(dir, name));
    } catch (e) {
      err(`az adatlapot nem tudtam elolvasni: ${why(e)}.`);
      continue;
    }

    const sheet = parseSheet(text);
    sheet.warnings.forEach(warn);
    const { raw } = sheet;
    const status = raw.status ? lookup('status', raw.status) : 'available';
    // a rejtett darab félkész is lehet: ami hiányzik vagy hibás, arra csak figyelmeztetünk
    const hidden = status === 'hidden';
    const problems = [...sheet.errors];
    const missing = [];
    const empty = (f, m) => { if (hidden) missing.push(LABELS[f]); else if (!sheet.noColon.has(f)) problems.push(m); };

    const item = { id, source: dir, photos: sourcePhotos(dir) };
    for (const f of ['species', 'kind']) {
      item[f] = lookup(f, raw[f] || '');
      if (!raw[f]) empty(f, `üres a ${LABELS[f]} mező – ezek közül válassz: ${CHOICES[f]}.`);
      else if (!item[f]) problems.push(`a ${LABELS[f]} mezőben ez áll: „${raw[f]}” – ezek közül válassz: ${CHOICES[f]}.`);
    }
    item.size = normSize(raw.size || '');
    if (!item.size) empty('size', 'üres a Méret mező (pl. 60 x 900 x 2400).');

    item.drying = raw.drying ? lookup('drying', raw.drying) : '';
    if (raw.drying && !item.drying) problems.push(`a Szárítás mezőben ez áll: „${raw.drying}” – ezek közül válassz: ${CHOICES.drying}.`);

    item.status = status;
    if (!status) problems.push(`az Állapot mezőben ez áll: „${raw.status}” – ezek közül válassz: ${CHOICES.status}.`);

    item.price = raw.price || '';
    item.featured = YES.includes(plain(raw.featured || ''));
    if (!item.featured && !NO.includes(plain(raw.featured || ''))) warn(`a Kiemelt mezőben ez áll: „${raw.featured}” – ide „igen” írható, vagy maradjon üresen. Most nem kiemeltként kezelem.`);
    for (const group of ['note', 'name']) {
      const texts = {};
      for (const lang of ['hu', 'fr', 'de', 'ro']) if (raw[`${group}.${lang}`]) texts[lang] = raw[`${group}.${lang}`];
      if (Object.keys(texts).length) item[group] = texts;
    }
    if (item.photos.length > MAX_PHOTOS) {
      warn(`${item.photos.length} fotó van a mappában, az első ${MAX_PHOTOS} kerül fel.`);
      item.photos = item.photos.slice(0, MAX_PHOTOS);
    }
    const unusable = files.filter((f) => OTHER_IMAGE.test(f) && isFile(join(dir, f)));
    if (unusable.length) warn(`${unusable.length > 1 ? 'ezeket a képeket' : 'ezt a képet'} nem tudom felhasználni, mert ilyen fajta fájlt nem olvasok: ${unusable.join(', ')} – mentsd el JPG-ként, és úgy tedd a mappába.`);

    if (hidden) {
      if (missing.length) warn(`rejtett darab, még hiányzik belőle: ${missing.join(', ')} – töltsd ki, mielőtt láthatóvá teszed.`);
      problems.forEach((m) => warn(`rejtett darab, ezért most nem akadály, de javítsd ki, mielőtt láthatóvá teszed – ${m}`));
      out.hidden.push(id);
    } else if (problems.length) problems.forEach(err);
    else out.items.push(item);
  }

  // sorrend: elérhető → foglalt → elkelt; az azonos állapotúak között a kiemeltek elöl, utána azonosító szerint
  const rank = { available: 0, reserved: 1, sold: 2 };
  out.items.sort((a, b) => (rank[a.status] - rank[b.status]) || (b.featured - a.featured) || natural(a.id, b.id));
  out.errors = [...new Set(out.errors)];
  // A feltöltő (feltolt.mjs) a figyelmeztetéseket már kiírta: az általa indított építés ne ismételje meg őket.
  out.warnings = process.env.OAKLINE_FIGYELEM_KIIRVA ? [] : [...new Set(out.warnings)];
  return out;
}
