// Egyedi darabok beolvasása a darabok/ mappából.
// Darabonként egy almappa (a neve a darab azonosítója, pl. D-03), benne az adatok.txt és a fotók.
// A kitöltendő minta: darabok/_SABLON/adatok.txt · a menet leírása: darabok/OLVASS-EL.txt
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const PHOTO_EXT = /\.(jpe?g|png|webp|heic|heif|bmp|tiff?)$/i;
export const MAX_PHOTOS = 6;
export const WIDTHS = [640, 1200];
// az átméretezett fotók helye és neve: src/assets/img/unique/<azonosító>-<sorszám>-<szélesség>.webp
export const OUT_DIR = 'src/assets/img/unique';
export const outName = (id, n, w) => `${id}-${n}-${w}.webp`;
const OUT_RE = /^(.+)-(\d+)-(\d+)\.webp$/;

// A darabok mappája; próbához felülírható az OAKLINE_DARABOK környezeti változóval.
export const piecesDir = (root) => process.env.OAKLINE_DARABOK || join(root, 'darabok');

// ékezet, kis-nagybetű és fölös szóköz nélkül hasonlítunk: „Tölgy”, „tolgy”, „ TÖLGY ” ugyanaz
const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const natural = (a, b) => a.localeCompare(b, 'hu', { numeric: true, sensitivity: 'base' });

// A Jegyzettömb mentése lehet UTF-8, „Unicode” (UTF-16) vagy régi közép-európai (ANSI) is.
export function readText(file) {
  const buf = readFileSync(file);
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf).replace(/^\uFEFF/, '');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1250').decode(buf);
  }
}

const FIELDS = {
  fafaj: 'species', fajta: 'kind', tipus: 'kind', meret: 'size', szaritas: 'drying', allapot: 'status', ar: 'price', kiemelt: 'featured',
  megjegyzes: 'note.hu', 'megjegyzes hu': 'note.hu', 'megjegyzes fr': 'note.fr', 'megjegyzes de': 'note.de', 'megjegyzes ro': 'note.ro',
  megnevezes: 'name.hu', 'megnevezes hu': 'name.hu', 'megnevezes fr': 'name.fr', 'megnevezes de': 'name.de', 'megnevezes ro': 'name.ro',
};
// ezekbe a mezőkbe több sor is írható
const FREE_TEXT = /^(note|name|price|size)/;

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
const LABELS = { species: 'Fafaj', kind: 'Fajta', drying: 'Szárítás', status: 'Állapot', size: 'Méret' };
const lookup = (field, value) => Object.keys(VALUES[field]).find((k) => VALUES[field][k].includes(fold(value))) || '';

// „60x900x2400” → „60 × 900 × 2400 mm”; ami már mértékegységgel vagy szöveggel jön, azt nem bántjuk
function normSize(v) {
  const s = v.trim().replace(/(\d)\s*[x×*]\s*(?=\d)/gi, '$1 × ');
  return /^[\d.,\s×]+$/.test(s) ? `${s} mm` : s;
}

// Egy adatok.txt beolvasása: „Mező: érték” sorok, a # kezdetű sor megjegyzés.
function parseSheet(text) {
  const raw = {};
  const problems = [];
  let last = '';
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim();
    if (!l || l.startsWith('#')) continue;
    const colon = l.indexOf(':');
    const key = colon > 0 ? FIELDS[fold(l.slice(0, colon))] : '';
    if (key) {
      raw[key] = l.slice(colon + 1).trim();
      last = key;
    } else if (last && FREE_TEXT.test(last) && !(colon > 0 && colon <= 24)) {
      raw[last] = raw[last] ? `${raw[last]} ${l}` : l; // a megjegyzés folytatása új sorban
    } else {
      problems.push(`nem értem ezt a sort: „${l.length > 60 ? `${l.slice(0, 60)}…` : l}”`);
    }
  }
  return { raw, problems };
}

// Az eredeti fotók a darab mappájában, név szerint sorban (1.jpg, 2.jpg, …) – az első a fő fotó.
export function sourcePhotos(dir) {
  return readdirSync(dir).filter((f) => PHOTO_EXT.test(f) && statSync(join(dir, f)).isFile()).sort(natural);
}

// A már átméretezett fotók egy darabhoz: ["unique/D-03-1", "unique/D-03-2", …]
export function readyPhotos(root, id) {
  const dir = join(root, OUT_DIR);
  if (!existsSync(dir)) return [];
  const nums = new Set();
  for (const f of readdirSync(dir)) {
    const m = OUT_RE.exec(f);
    if (m && m[1] === id && WIDTHS.includes(+m[3])) nums.add(+m[2]);
  }
  return [...nums].sort((a, b) => a - b)
    .filter((n) => WIDTHS.every((w) => existsSync(join(dir, outName(id, n, w)))))
    .map((n) => `unique/${id}-${n}`);
}

// Minden átméretezett fájl azonosító szerint – a már nem létező darabok képeinek kitakarításához.
export function readyFiles(root) {
  const dir = join(root, OUT_DIR);
  const byId = {};
  if (existsSync(dir)) for (const f of readdirSync(dir)) {
    const m = OUT_RE.exec(f);
    if (m) (byId[m[1]] ||= []).push(f);
  }
  return byId;
}

// A darabok beolvasása és ellenőrzése.
// Visszaad: items (megjelenítési sorrendben, a rejtettek nélkül), hidden (rejtett azonosítók), errors, warnings.
export function readPieces(root) {
  const base = piecesDir(root);
  const out = { dir: base, items: [], hidden: [], errors: [], warnings: [] };
  if (!existsSync(base)) return out;

  const folders = readdirSync(base)
    .filter((f) => !/^[._]/.test(f) && statSync(join(base, f)).isDirectory())
    .sort(natural);

  for (const id of folders) {
    const dir = join(base, id);
    const err = (m) => out.errors.push(`${id}: ${m}`);
    const warn = (m) => out.warnings.push(`${id}: ${m}`);

    if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(id)) {
      err('a mappa neve csak ékezet nélküli betűt, számot és kötőjelet tartalmazhat (pl. D-03).');
      continue;
    }
    const sheets = readdirSync(dir).filter((f) => /\.txt$/i.test(f));
    const sheet = sheets.find((f) => fold(f) === 'adatok.txt') || (sheets.length === 1 ? sheets[0] : '');
    if (!sheet) {
      err(sheets.length ? 'több szövegfájl van a mappában – az adatlap neve legyen adatok.txt.' : 'hiányzik az adatok.txt (másold át a _SABLON mappából, és töltsd ki).');
      continue;
    }

    const { raw, problems } = parseSheet(readText(join(dir, sheet)));
    problems.forEach(warn);

    const item = { id, source: dir, photos: sourcePhotos(dir) };
    let ok = true;
    for (const f of ['species', 'kind']) {
      item[f] = lookup(f, raw[f] || '');
      if (!item[f]) {
        ok = false;
        err(raw[f] ? `a ${LABELS[f]} mezőben ez áll: „${raw[f]}” – ezek közül válassz: ${CHOICES[f]}.` : `üres a ${LABELS[f]} mező – ezek közül válassz: ${CHOICES[f]}.`);
      }
    }
    item.size = normSize(raw.size || '');
    if (!item.size) { ok = false; err('üres a Méret mező (pl. 60 x 900 x 2400).'); }

    item.drying = raw.drying ? lookup('drying', raw.drying) : '';
    if (raw.drying && !item.drying) { ok = false; err(`a Szárítás mezőben ez áll: „${raw.drying}” – ezek közül válassz: ${CHOICES.drying}.`); }

    item.status = raw.status ? lookup('status', raw.status) : 'available';
    if (!item.status) { ok = false; err(`az Állapot mezőben ez áll: „${raw.status}” – ezek közül válassz: ${CHOICES.status}.`); }

    item.price = raw.price || '';
    item.featured = ['igen', 'i', 'x', '1', 'yes'].includes(fold(raw.featured || ''));
    for (const group of ['note', 'name']) {
      const texts = {};
      for (const lang of ['hu', 'fr', 'de', 'ro']) if (raw[`${group}.${lang}`]) texts[lang] = raw[`${group}.${lang}`];
      if (Object.keys(texts).length) item[group] = texts;
    }
    if (item.photos.length > MAX_PHOTOS) {
      warn(`${item.photos.length} fotó van a mappában, az első ${MAX_PHOTOS} kerül fel.`);
      item.photos = item.photos.slice(0, MAX_PHOTOS);
    }

    if (!ok) continue;
    if (item.status === 'hidden') out.hidden.push(id);
    else out.items.push(item);
  }

  // sorrend: a kiemeltek elöl, utána elérhető → foglalt → elkelt, azon belül azonosító szerint
  const rank = { available: 0, reserved: 1, sold: 2 };
  out.items.sort((a, b) => (b.featured - a.featured) || (rank[a.status] - rank[b.status]) || natural(a.id, b.id));
  return out;
}
