// OAKLINE – statikus oldalgenerátor (többoldalas, többnyelvű).
// Szöveg: locales/<nyelv>.json · Termékek: data/products.json · Cégadatok, címek: data/site.json
// Futtatás: npm run build  →  dist/
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readPieces, readyPhotos } from './tools/darabok.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
// A stíluslap és a szkript címe a tartalmukból képzett jelölést kap: módosítás után a böngésző nem a régi, tárolt változatot tölti be.
const ver = (p) => createHash('sha1').update(readFileSync(join(root, p))).digest('hex').slice(0, 8);
const cssV = ver('src/assets/css/site.css');
const jsV = ver('src/assets/js/site.js');
const site = read('data/site.json');
// Próba-építés: PREVIEW_URL=https://… npm run build → a próbacímre szól, és a keresők elől rejtve marad.
const preview = process.env.PREVIEW_URL || '';
if (preview) site.baseUrl = preview.replace(/\/$/, '');
const basePath = `${new URL(site.baseUrl).pathname.replace(/\/$/, '')}/`;
const products = read('data/products.json');
const catalog = read('data/catalog.json');
// Fafajok (data/products.json „supply” mezője): "stock" = állandó kínálat (az összeállítóban választható, gyakori méretekkel),
// "order" = megrendelésre beszerzett fafaj (csak érdeklődni lehet rá), "ask" = az „egyéb fafaj” lehetőség.
// A Termékek oldalon mind egy futó sorban áll (productsSection); a főoldal csempéi az állandó kínálatot mutatják.
// A "pieces": true fafajok adhatók meg egyedi darabnál – ezt a listát az adatbázis is őrzi (supabase/egyedi-darabok.sql).
const stockProducts = products.filter((p) => p.supply === 'stock');
const orderProducts = products.filter((p) => p.supply === 'order');
const pieceProducts = products.filter((p) => p.pieces);
// Őrök: elírt adat ne jusson ki az oldalra.
for (const p of products) {
  if (!['stock', 'order', 'ask'].includes(p.supply)) throw new Error(`data/products.json – ${p.id}: a "supply" értéke stock, order vagy ask lehet`);
  if (p.supply === 'stock' && !p.image) throw new Error(`data/products.json – ${p.id}: állandó kínálatban lévő fafajhoz fotó kell ("image")`);
  if (p.image && !existsSync(join(root, `src/assets/img/${p.image}-640.webp`))) throw new Error(`data/products.json – ${p.id}: nincs meg a fotó (src/assets/img/${p.image}-640.webp)`);
  // amíg egy fafajnak nincs fotója, a kártyáján a fa színárnyalata áll a kép helyén
  if (!p.image && p.supply !== 'ask' && !/^#[0-9a-f]{6}$/i.test(p.tone ?? '')) throw new Error(`data/products.json – ${p.id}: fotó ("image") vagy színárnyalat ("tone", pl. "#d8b99b") kell`);
}
// a „További fafajok” hivatkozások a futó sor első megrendelésre beszerzett fafajára mutatnak (ha nincs ilyen, a sor elejére)
const orderAnchor = `#${orderProducts[0]?.id ?? 'sorozat'}`;
// az egyedi darabok fafajait az adatbázis is ellenőrzi (supabase/egyedi-darabok.sql): a két lista csak együtt bővíthető
if (pieceProducts.map((p) => p.id).sort().join() !== 'acacia,oak,other,walnut') throw new Error('data/products.json – a "pieces": true fafajok listája eltér az adatbázisban rögzítettől (oak, walnut, acacia, other)');
// gyakori méret csak az állandó kínálat fafajaihoz tartozik; a többi sor nem jelenik meg
{
  const dropped = catalog.items.filter((i) => !stockProducts.some((p) => p.id === i.species));
  if (dropped.length) console.warn(`Figyelem: data/catalog.json – ${dropped.length} sor kimarad, mert a fafaja nincs állandó kínálatban (${[...new Set(dropped.map((i) => i.species))].join(', ')}).`);
  catalog.items = catalog.items.filter((i) => !dropped.includes(i));
}
const unique = read('data/unique.json');
// Egyedi darabok élőben: ha a site.json "pieces" része ki van töltve, a darabokat a bejelentkezős kezelő (/kezelo/)
// tárolja, és a látogató böngészője mentés után azonnal a friss listát tölti be. Próbához felülírható környezeti változóval.
const live = {
  api: (process.env.OAKLINE_PIECES_URL || site.pieces?.supabaseUrl || '').replace(/\/+$/, ''),
  key: process.env.OAKLINE_PIECES_KEY || site.pieces?.supabaseKey || '',
  bucket: site.pieces?.bucket || 'pieces',
};
const isLive = Boolean(live.api && live.key);
// A kulcs minden látogatóhoz kikerül, ezért csak a kifejezetten nyilvános fajtát fogadjuk el:
// az új típusút (sb_publishable_…) vagy a régi „anon” kulcsot. Minden másnál megáll az építés.
if (live.key) {
  let role = '';
  try { role = JSON.parse(Buffer.from(live.key.split('.')[1] || '', 'base64url').toString('utf8')).role || ''; } catch { /* nem ilyen formájú kulcs */ }
  if (!/^sb_publishable_/.test(live.key) && role !== 'anon') {
    console.error('\nA site.json "pieces.supabaseKey" mezőjében nem a nyilvános kulcs áll. Ide csak a „Publishable key” (sb_publishable_… kezdetű) kerülhet.\nHa titkos kulcsot (secret / service_role), jelszót vagy más azonosítót írtál be, azt cseréld le a Supabase felületén, mert illetéktelen kézbe kerülhetett.\n');
    process.exit(1);
  }
}
if (live.api) {
  let u = null;
  try { u = new URL(live.api); } catch { /* nem cím */ }
  const local = u && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (!u || !(u.protocol === 'https:' || (u.protocol === 'http:' && local))) {
    console.error('\nA site.json "pieces.supabaseUrl" mezőjébe a projekt teljes címe kell, https://-sel az elején (pl. https://abcdefgh.supabase.co).\n');
    process.exit(1);
  }
}
if (!isLive && (live.api || live.key)) console.warn('FIGYELEM – a site.json "pieces" részében csak az egyik mező van kitöltve; a kezelő addig nincs bekapcsolva, amíg a cím és a kulcs is meg nem van.');
// Valódi egyedi darabok mappából: darabok/<azonosító>/adatok.txt + fotók (a menet: darabok/OLVASS-EL.txt).
// Amint van legalább egy kitöltött darab, a data/unique.json mintadarabjai helyére lépnek.
// Élő módban a mappa tartalma nem kerül az oldalra (és a hibái sem állítják meg az építést).
const pieces = isLive ? { items: [], hidden: [], errors: [], warnings: [] } : readPieces(root);
if (isLive && readPieces(root).items.length) console.warn('FIGYELEM – az egyedi darabokat most a bejelentkezős kezelő tárolja; a darabok/ mappában lévő darabok nem kerülnek az oldalra.');
for (const w of pieces.warnings) console.warn(`FIGYELEM – ${w}`);
const pieceItems = pieces.items.map((p) => {
  const photos = readyPhotos(root, p.id);
  if (!photos.length) pieces.errors.push(`${p.id}: nincs feltöltésre előkészített fotó – indítsd el a feltoltes.cmd-t, az méretezi át a képeket.`);
  return { ...p, image: photos[0], images: photos.slice(1) };
});
if (pieces.errors.length) {
  console.error(`\nAz egyedi darabok adataiban hiba van:\n- ${pieces.errors.join('\n- ')}\n`);
  process.exit(1);
}
if (pieces.items.length + pieces.hidden.length) {
  unique.items = pieceItems;
  unique.isSample = false;
}
// A kimenet mappája (alapból dist); a próba-kiszolgáló másik mappába építtet, hogy a feltöltésre szánt változatot ne írja felül.
const dist = join(root, process.env.OAKLINE_DIST || 'dist');

// szöveg vagy nyelvenkénti { hu, fr, de, ro } – a hiányzó nyelv a magyarra esik vissza
const pick = (v, lang) => (typeof v === 'string' ? v : v?.[lang] ?? v?.hu ?? '');
// ugyanez visszaesés nélkül: ami nincs lefordítva, az azon a nyelven nem jelenik meg (egyedi darabok megjegyzése, saját címe)
const only = (v, lang) => (typeof v === 'string' ? v : v?.[lang] ?? '');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const langDir = (l) => (l === site.defaultLang ? '' : `${l}/`);
const abs = (path) => `${site.baseUrl}/${path}`;
const PAGES = ['home', 'products', 'about', 'processing', 'contact', 'cart', 'imprint', 'privacy', 'terms'];
// amit a kereső ne vegyen fel: a kosár a látogató saját listája, nincs benne kereshető tartalom
const NOINDEX_PAGES = ['cart'];
const LEGAL_PAGES = ['imprint', 'privacy', 'terms'];

let locales = {};
// Jogi szövegek (impresszum, adatkezelési tájékoztató, ÁSZF): legal/<nyelv>.json – a cégadatok a site.json "legal" részéből jönnek.
let legalTexts = {};
// Egy oldal útvonala a gyökértől (pl. "fr/produits/").
const pathOf = (lang, page) => {
  if (page === 'home') return langDir(lang);
  const slug = LEGAL_PAGES.includes(page) ? legalTexts[lang][page].slug : site.slugs[lang][page];
  return `${langDir(lang)}${slug}/`;
};

// Kép: helyi fájlok az src/assets/img mappából, <név>-<szélesség>.webp formában (640, 1200 és ha van, 1800).
function img(name, alt, { sizes = '100vw', eager = false, cls = '', r = '' } = {}) {
  const attrs = `alt="${esc(alt)}"${cls ? ` class="${cls}"` : ''} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"`;
  // kiterjesztéssel megadott fájl (pl. "unique/dio-01.jpg") úgy megy ki, ahogy van
  if (/\.\w+$/.test(name)) return `<img src="${r}assets/img/${name}" ${attrs}>`;
  const widths = [640, 1200, 1800].filter((w) => existsSync(join(root, `src/assets/img/${name}-${w}.webp`)));
  const u = (w) => `${r}assets/img/${name}-${w}.webp`;
  return `<img src="${u(widths[Math.min(1, widths.length - 1)])}" srcset="${widths.map((w) => `${u(w)} ${w}w`).join(', ')}" sizes="${sizes}" alt="${esc(alt)}"${cls ? ` class="${cls}"` : ''} ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}

// ---- közös keret ----
function layout(t, lang, page, { title, crumb = '', description: fullDescription, body, bodyClass = '', extra = '' }) {
  const noindex = NOINDEX_PAGES.includes(page);
  // a keresőben kb. 155 karakter látszik: szóhatáron vágunk
  const description = fullDescription.length <= 158 ? fullDescription : fullDescription.slice(0, 155).replace(/\s+\S*$/, '') + '…';
  const path = pathOf(lang, page);
  const r = '../'.repeat(path.split('/').length - 1);
  const href = (p, hash = '') => `${r}${pathOf(lang, p)}${hash}` || './';
  const alternates = site.languages.map((l) => `<link rel="alternate" hreflang="${l}" href="${abs(pathOf(l, page))}">`).join('\n  ');
  const navItems = [['home', t.nav.home], ['products', t.nav.products], ['about', t.nav.about], ['processing', t.nav.processing], ['contact', t.nav.contact]];
  // a Termékek alatt lenyíló almenü: egyedi darabok, fafajok, a rendelés összeállítója
  const subnav = [
    [href('products', '#egyedi'), t.unique.title],
    ...stockProducts.map((p) => [href('products', `#${p.id}`), t.products.items[p.id].name]),
    [href('products', orderAnchor), t.products.orderNav],
    [href('products', '#kereso'), t.builder.title],
  ];
  const links = navItems.map(([p, label]) => `<li${p === 'products' ? ' class="has-sub"' : ''}><a href="${href(p)}"${p === page ? ' aria-current="page"' : ''}>${esc(label)}</a>${p === 'products' ? `<ul class="sub">${subnav.map(([h, l]) => `<li><a href="${h}">${esc(l)}</a></li>`).join('')}</ul>` : ''}</li>`).join('');
  const langs = site.languages.map((l) =>
    `<li><a href="${`${r}${pathOf(l, page)}` || './'}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${l.toUpperCase()}</a></li>`).join('');
  const contactItems = [
    site.email && `<a href="mailto:${site.email}">${site.email}</a>`,
    site.phone && `<a href="tel:${site.phone.replace(/\s/g, '')}">${esc(site.phone)}</a>`,
    site.address && `<span>${esc(site.address)}</span>`,
  ].filter(Boolean).map((x) => `<li>${x}</li>`).join('');

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">${preview ? '\n  <meta name="robots" content="noindex, nofollow">' : noindex ? '\n  <meta name="robots" content="noindex">' : ''}
  <link rel="canonical" href="${abs(path)}">
  ${alternates}
  <link rel="alternate" hreflang="x-default" href="${abs(pathOf(site.defaultLang, page))}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${site.brand}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${abs(path)}">
  <meta property="og:locale" content="${t.meta.ogLocale}">
  <meta property="og:image" content="${abs('assets/img/hero-og.jpg')}">
  <meta name="theme-color" content="#171918">
  <link rel="icon" href="${r}assets/favicon.svg" type="image/svg+xml">
  <link rel="preload" href="${r}assets/fonts/manrope-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
  ${page === 'home' ? `<link rel="preload" as="image" type="image/webp" href="${r}assets/img/hero-1200.webp" imagesrcset="${[640, 1200, 1800].map((w) => `${r}assets/img/hero-${w}.webp ${w}w`).join(', ')}" imagesizes="100vw">` : ''}
  <link rel="stylesheet" href="${r}assets/css/site.css?v=${cssV}">
</head>
<body class="${page === 'home' ? 'page-home' : 'page-plain'} ${bodyClass}">
<a class="skip" href="#main">${esc(t.nav.skip)}</a>
<header class="site-header" id="top">
  <div class="wrap header-in">
    <a class="logo" href="${href('home')}" aria-label="${site.brand}">${site.brand}</a>
    <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="nav" data-open="${esc(t.nav.menu)}" data-close="${esc(t.nav.close)}"><span class="nav-toggle-label">${esc(t.nav.menu)}</span></button>
    <nav class="nav" id="nav" aria-label="${esc(t.nav.menu)}">
      <ul class="nav-links">${links}</ul>
      <ul class="langs" aria-label="${esc(t.nav.language)}">${langs}</ul>${site.phone ? `
      <a class="nav-phone" href="tel:${site.phone.replace(/\s/g, '')}">${esc(site.phone)}</a>` : ''}
    </nav>
    <a class="nav-list" id="nav-list" href="${href('cart')}"${page === 'cart' ? ' aria-current="page"' : ''} hidden>${esc(t.extra.list)} (<span>0</span>)</a>
  </div>
</header>
<main id="main">
${body({ r, href, lang })}
</main>
<footer class="site-footer">
  <div class="wrap footer-in">
    <div>
      <p class="logo logo-footer">${site.brand}</p>
      <p>${esc(t.footer.tagline)}</p>
    </div>
    <nav aria-label="${esc(t.footer.navTitle)}">
      <h2>${esc(t.footer.navTitle)}</h2>
      <ul>${navItems.slice(1).map(([p, label]) => `<li><a href="${href(p)}">${esc(label)}</a></li>`).join('')}</ul>
    </nav>
    <div>
      <h2>${esc(t.footer.contactTitle)}</h2>
      <ul>${contactItems}</ul>
    </div>
  </div>
  <div class="wrap footer-base">
    <p>© ${new Date().getFullYear()} ${site.brand}. ${esc(t.footer.rights)}</p>
    <ul class="footer-legal">${LEGAL_PAGES.map((p) => `<li><a href="${href(p)}"${p === page ? ' aria-current="page"' : ''}>${esc(legalTexts[lang][p].title)}</a></li>`).join('')}</ul>
    <p>${esc(t.footer.cookieNote)}</p>
  </div>
</footer>
<aside class="lang-offer" id="lang-offer" hidden aria-label="${esc(t.nav.language)}" data-offers="${esc(JSON.stringify(Object.fromEntries(site.languages.filter((l) => l !== lang).map((l) => [l, { t: locales[l].extra.langOffer, g: locales[l].extra.langGo, c: locales[l].nav.close, h: `${r}${pathOf(l, page)}` || './' }]))))}">
  <span class="lang-offer-code" aria-hidden="true"></span>
  <div class="lang-offer-body"><p></p><a class="text-link"></a></div>
  <button type="button" aria-label="${esc(t.nav.close)}"></button>
</aside>
<script src="${r}assets/js/site.js?v=${jsV}" defer></script>
${page === 'home' ? '' : `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: t.nav.home, item: abs(pathOf(lang, 'home')) }, { '@type': 'ListItem', position: 2, name: crumb || title.split(/[ \u00a0]– /)[0], item: abs(path) }] })}</script>`}
${extra}
</body>
</html>
`;
}

// ---- szakaszok (H: a címsor szintje – aloldal tetején h1, egyébként h2) ----
const aboutSection = (t, { r, href }, { H = 'h2', full = true } = {}) => `
  <section class="section about">
    <div class="wrap about-in">
      <div class="about-text reveal reveal-left">
        <${H}>${esc(t.about.title)}</${H}>
        <p class="lead">${esc(t.about.p1)}</p>
        ${full ? `<p>${esc(t.about.p2)}</p>\n        <p>${esc(t.about.p3)}</p>` : `<a class="btn btn-dark" href="${href('about')}">${esc(t.nav.about)}</a>`}
      </div>
      <div class="offset reveal reveal-right"><figure class="about-media">${img(site.images.about, t.about.imgAlt, { sizes: '(min-width: 700px) 70vw, 100vw', r, eager: H === 'h1' })}</figure></div>
    </div>
  </section>`;

// Főoldal: kosár-ajánló (kép balra, szöveg jobbra) és a három vevőtípus-csempe (ez utóbbi közvetlenül a nyitó alatt áll).
const listTeaserSection = (t, { r, href }) => `
  <section class="section split">
    <div class="wrap split-in">
      <div class="offset reveal reveal-left"><figure class="split-media">${img(site.images.materials.applications, t.home.list.imgAlt, { sizes: '(min-width: 900px) 45vw, 100vw', r })}</figure></div>
      <div class="split-text reveal reveal-right">
        <h2>${esc(t.home.list.title)}</h2>
        <p class="lead">${esc(t.home.list.text)}</p>
        <a class="btn btn-dark" href="${href('products', '#kereso')}">${esc(t.home.list.cta)}</a>
      </div>
    </div>
  </section>`;

const audienceSection = (t, { r, href }) => {
  const tiles = [
    { ...t.home.audience[0], link: '#kamion', image: site.images.truck },
    { ...t.home.audience[1], link: href('products', '#sorozat'), image: site.images.processing },
    { ...t.home.audience[2], link: href('products', '#egyedi'), image: site.images.materials.texture },
  ];
  return `
  <section class="audience" aria-label="${esc(t.home.audienceLabel)}">
    <ul class="audience-grid">
      ${tiles.map((x, i) => `<li class="reveal" style="--d:${i * 0.15}s"><a href="${x.link}">
        ${img(x.image, '', { sizes: '(min-width: 900px) 55vw, 135vw', r })}
        <h2>${esc(x.title)}</h2>
        <p>${esc(x.text)}</p>
        <span class="btn btn-line">${esc(x.cta)}</span>
      </a></li>`).join('\n      ')}
    </ul>
  </section>`;
};

// Egy fafaj kártyája a Termékek oldal futó sorában (productsSection).
// Minden fafaj kártyája egyforma felépítésű: tiszta kép, a bal alsó sarkába vágott fülön a kínálat jele („Állandó kínálat” vagy
// „Megrendelésre”), alatta a név és a latin név, a leírás, kétoszlopos adatsorok (szín, felhasználás), legalul a teendő –
// a sorok a kártyák között egy vonalban állnak (a rácsot a site.css adja).
// Amelyik fafajhoz még nincs fotó, annál a fa színárnyalata áll a kép helyén (data/products.json: „tone”); a fotó az „image” mezővel pótolható.
// A záró kártya („ask”: más fafaj) egyetlen magas, képes hivatkozás. Ami minden fafajra ugyanaz (minőség, méretek), a sor alatt egyszer szerepel.
function productBlock(t, p, { r, href }) {
  const x = t.products.items[p.id];
  const more = p.supply === 'ask';
  if (!x || !x.name || !x.desc || (p.image && !more && !x.imgAlt)) throw new Error(`locales – products.items.${p.id}: hiányzik a név, a leírás (desc) vagy a kép leírása (imgAlt)`);
  const L = t.products.labels;
  const stock = p.supply === 'stock';
  const shot = (sizes, alt = x.imgAlt) => (p.image ? `<figure>${img(p.image, alt, { sizes, r })}</figure>` : '');
  if (more) {
    // a magas kártyát a kép a magasságával tölti ki, ezért a kártya szélességénél jóval szélesebb forrás kell;
    // a kép itt díszítés (üres leírással), hogy a hivatkozás neve a kártya címével kezdődjön, mint a többi képes csempénél
    return `<article class="species species-more" id="${p.id}">
        <a href="${href('contact', `?p=${p.id}`)}">
          ${shot('(min-width: 700px) 880px, 400px', '')}
          <div class="species-label">
            <h4>${esc(x.name)}</h4>
            <p>${esc(x.desc)}</p>
            <span class="species-go">${esc(t.products.orderCta)}</span>
          </div>
        </a>
      </article>`;
  }
  // megnevezett fafajnál a szín és a felhasználás is kell, hogy a kártyák egyformák legyenek (a latin név elmaradhat, a sora ilyenkor üres)
  if (!(x.colour && x.uses)) throw new Error(`locales – products.items.${p.id}: megnevezett fafajnál kell a szín (colour) és a felhasználás (uses)`);
  const facts = [[L.colour, x.colour], [L.uses, x.uses]];
  const dims = p.dimensions?.length
    ? `<h5>${esc(t.products.dimsTitle)}</h5><table class="dims"><thead><tr><th>${esc(t.products.dimThickness)}</th><th>${esc(t.products.dimWidth)}</th><th>${esc(t.products.dimLength)}</th></tr></thead><tbody>${p.dimensions.map((d) => `<tr><td>${esc(d.thickness)}</td><td>${esc(d.width)}</td><td>${esc(d.length)}</td></tr>`).join('')}</tbody></table>`
    : '';
  // fotó nélküli kártya: a színmezőre kiírjuk, mit mutat; a felirat színe a mező világosságához igazodik (sötét árnyalaton fehér)
  const deep = !p.image && toneIsDeep(p.tone);
  const ask = href('contact', `?p=${p.id}`);
  const actions = stock
    ? `${catalog.items.some((i) => i.species === p.id) ? `<a class="text-link" href="#kereso" data-species="${p.id}">${esc(t.extra.sizesLink)}</a>` : ''}
        <a class="text-link" href="${ask}">${esc(t.products.cta)}</a>`
    : `<a class="text-link" href="${ask}" aria-label="${esc(`${t.products.orderCta}: ${x.name}`)}">${esc(t.products.orderCta)}</a>`;
  return `<article class="species" id="${p.id}" aria-labelledby="n-${p.id}">
        <div class="species-media${p.image ? '' : ` is-tone${deep ? ' is-deep' : ''}`}"${p.image ? '' : ` style="--tone:${p.tone}"`}>
          ${p.image ? shot('(min-width: 1431px) 372px, (min-width: 1047px) 26vw, (min-width: 700px) 272px, 78vw') : `<p class="species-tone">${esc(t.products.toneLabel)}</p>`}
          <p class="species-status${stock ? ' is-stock' : ''}">${esc(stock ? t.products.stockTitle : t.products.orderLabel)}</p>
        </div>
        <div class="species-name">
          <h4 id="n-${p.id}">${esc(x.name)}</h4>
          ${p.botanical ? `<p class="species-latin" lang="la">${esc(p.botanical)}</p>` : ''}
        </div>
        <div class="species-text"><p class="species-desc">${esc(x.desc)}</p>${dims}</div>
        <dl class="species-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        <p class="species-actions">
        ${actions}
        </p>
      </article>`;
}

// Sötét-e a színárnyalat annyira, hogy a ráírt szöveg fehérben olvashatóbb, mint a sötét betűszínnel (#171918)?
function toneIsDeep(hex) {
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (L + 0.05) > (L + 0.05) / 0.059;
}

// Az egyedi darab ára szabad szöveg a kezelőből (pl. „185 000 Ft + áfa”). A hosszú, tagolatlan számot ezres csoportokra bontjuk,
// a számon belüli és a pénznem előtti szóközt pedig nem törőre cseréljük, hogy az ár ne törjön ketté. Ami nem ár, azt békén
// hagyjuk: a betűhöz (kötőjellel is) vagy pluszjelhez tapadó számsort – cikkszám, telefonszám – nem tagoljuk.
// Ugyanez fut a böngészőben is (site.js) – a kettő egyezzen.
const priceText = (s) => String(s)
  .replace(/\d{5,}/g, (m, at, all) => (/[\p{L}+]/u.test(all[at - 1] || '') || (/[-/]/.test(all[at - 1] || '') && /\p{L}/u.test(all[at - 2] || ''))
    ? m : m.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')))
  .replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0')
  .replace(/(\d|,-|,–|\.-|\.–) (?=(?:Ft|HUF|forint|EUR|euró|euro|RON|lei|lej|€)(?!\p{L}))/giu, '$1\u00a0');

// A futó fafaj-sor gombjainak rajza (előző, következő, megállítás / indítás).
const stripIcon = {
  prev: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  next: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  pause: '<svg class="i-pause" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3v10M10.5 3v10" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  play: '<svg class="i-play" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3l8 5-8 5z" fill="currentColor"/></svg>',
};

// A Termékek oldal eleje: cím, alatta a két vásárlási út egy-egy fotós belépővel (egyedi darabok · fűrészáru sorozatban).
// A fűrészáru fafajai egy futó sorban állnak (állandó kínálat és megrendelésre beszerzett fafajok, a kártyán jelölve); a mozgást a site.js adja.
const productsSection = (t, ctx) => {
  const paths = [
    ['#egyedi', t.unique.title, t.products.pathUnique, site.images.materials.colour],
    ['#sorozat', t.unique.bulkTitle, t.products.pathBulk, site.images.about],
  ];
  return `
  <section class="section products-head">
    <div class="wrap">
      <header class="section-head reveal">
        <h1>${esc(t.products.title)}</h1>
        <p>${esc(t.products.intro)}</p>
      </header>
      <ul class="paths">
        ${paths.map(([to, title, text, image], k) => `<li class="reveal" style="--d:${k * 0.1}s"><a href="${to}">
          <figure>${img(image, '', { sizes: '(min-width: 760px) 50vw, 100vw', eager: true, r: ctx.r })}</figure>
          <span class="paths-label"><strong>${esc(title)}</strong><span>${esc(text)}</span></span>
        </a></li>`).join('\n        ')}
      </ul>
    </div>
  </section>
${uniqueSection(t, ctx)}
  <section class="section products" id="sorozat">
    <div class="wrap">
      <header class="shop-head reveal">
        <div>
          <h2>${esc(t.unique.bulkTitle)}</h2>
          <p>${esc(t.unique.bulkIntro)}</p>
        </div>
        <a class="btn btn-dark" href="#kereso">${esc(t.builder.title)}</a>
      </header>
      <div class="strip-head reveal">
        <h3 id="fafajok-cim">${esc(t.home.speciesTitle)}</h3>
        <div class="strip-ctrl" data-strip-ctrl hidden>
          <button type="button" data-strip-prev aria-label="${esc(t.products.strip.prev)}">${stripIcon.prev}</button>
          <button type="button" data-strip-next aria-label="${esc(t.products.strip.next)}">${stripIcon.next}</button>
          <button type="button" data-strip-toggle aria-label="${esc(t.products.strip.pause)}" data-pause="${esc(t.products.strip.pause)}" data-play="${esc(t.products.strip.play)}">${stripIcon.pause}${stripIcon.play}</button>
        </div>
      </div>
    </div>
    <div class="strip reveal" data-strip role="group" aria-labelledby="fafajok-cim">
      <div class="strip-track">
      ${products.map((p) => productBlock(t, p, ctx)).join('\n      ')}
      </div>
    </div>
    <div class="wrap">
      <dl class="species-common reveal">
        <div><dt class="species-mark is-stock">${esc(t.products.stockTitle)}</dt><dd>${esc(t.products.stockText)}</dd></div>
        <div><dt class="species-mark">${esc(t.products.orderLabel)}</dt><dd>${esc(t.products.orderText)}</dd></div>
        <div><dt>${esc(t.products.labels.grade)}</dt><dd>${esc(t.products.gradeValue)}</dd></div>
        <div><dt>${esc(t.products.dimsTitle)}</dt><dd>${esc(t.products.dimsFallback)}</dd></div>
      </dl>
    </div>
  </section>`;
};

// Egyedi darabok: fotóval, darabonként (darabok/ mappa; amíg üres, a data/unique.json mintái). limit: a főoldali ízelítőhöz.
function uniqueSection(t, { r, href, lang }, { limit = 0 } = {}) {
  const u = t.unique;
  // a kártya címe a darab részletes nézetére mutat (#darab-KÓD); a főoldali ízelítőből a Termékek oldalra visz
  const open = limit ? href('products', '#darab-') : '#darab-';
  const view = limit ? '' : ` data-close="${esc(t.nav.close)}" data-photo="${esc(u.photo)}" data-zoom-tap="${esc(u.zoomTap)}"`;
  // fejléc: a főoldali ízelítőé a szokásos kétoszlopos; a Termékek oldalon tömörebb, jobb szélén a fafaj-szűrővel
  const head = (filter = '') => (limit ? `<header class="section-head reveal">
        <h2>${esc(u.title)}</h2>
        <p>${esc(u.intro)}</p>
      </header>` : `<header class="shop-head reveal">
        <div>
          <h2>${esc(u.title)}</h2>
          <p>${esc(u.intro)}</p>
          <p>${esc(u.holdNote)}</p>
        </div>
        ${filter}
      </header>`);
  // Élő mód: a kártyákat a böngésző tölti be a kezelő adataiból (site.js), itt csak a keret és a feliratok készülnek el.
  if (isLive) {
    const data = {
      api: live.api, key: live.key, bucket: live.bucket, open,
      species: Object.fromEntries(products.map((p) => [p.id, t.products.items[p.id].name])),
      kinds: u.kinds, dryings: t.catalog.dryings, status: u.status,
      s: { priceOnRequest: u.priceOnRequest, add: u.add, added: u.added, remove: u.remove, photo: u.photo, all: u.all, none: u.none, unavailable: u.unavailable },
    };
    return `
  <section class="section unique" id="egyedi" data-live${limit ? ` data-limit="${limit}"` : ''}${view}>
    <div class="wrap">
      ${head('<div class="piece-filter" id="piece-filter" hidden></div>')}
      <p class="pieces-state" id="pieces-state" role="status" hidden>${esc(u.loading)}</p>
      <noscript><p class="pieces-state">${esc(u.unavailable)}</p></noscript>
      <ul class="pieces${limit ? ' pieces-teaser' : ''}" id="pieces-live"></ul>
      ${limit ? `<p class="pieces-more"><a class="btn btn-dark" href="${href('products', '#egyedi')}">${esc(u.more)}</a></p>` : ''}
    </div>
    <script type="application/json" id="pieces-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
  </section>`;
  }
  const all = unique.items;
  const items = limit ? all.filter((i) => i.status === 'available').slice(0, limit) : all;
  // nincs látható darab: a főoldali ízelítő kimarad, a Termékek oldalon a hely megmarad (oda mutatnak a menü hivatkozásai)
  if (!items.length) return limit ? '' : `
  <section class="section unique" id="egyedi">
    <div class="wrap">
      ${head()}
      <p class="pieces-state">${esc(u.none)}</p>
    </div>
  </section>`;
  const species = [...new Set(all.map((i) => i.species))];
  // mekkora helyre kerül a kártya fotója: egy darabnál széles kártya, kettőnél két hasáb, különben három (mint a site.js sizesFor-ja)
  const shotSizes = `${items.length > 2 ? '(min-width: 1000px) 33vw, ' : items.length === 2 ? '(min-width: 900px) 50vw, ' : '(min-width: 900px) 58vw, '}(min-width: 640px) 50vw, 100vw`;
  const cards = items.map((i, k) => {
    const title = only(i.name, lang) || `${t.products.items[i.species].name}\u00a0– ${u.kinds[i.kind]}`;
    const note = only(i.note, lang);
    const link = open + encodeURIComponent(i.id);
    return `<li class="piece reveal" style="--d:${(k % 3) * 0.1}s" data-sp="${i.species}" data-status="${i.status}" data-code="${esc(i.id)}">
          <div class="piece-media">
            <a class="piece-shot" href="${esc(link)}" tabindex="-1" aria-hidden="true"><figure>${img(i.image, title, { sizes: shotSizes, r })}</figure></a>
            ${!limit && i.images?.length ? `<div class="piece-thumbs">${[i.image, ...i.images].map((n, k) => `<button type="button" aria-label="${esc(title)} – ${k + 1}. ${esc(u.photo)}" aria-pressed="${k === 0}">${img(n, '', { sizes: '80px', r })}</button>`).join('')}</div>` : ''}
          </div>
          <div class="piece-body">
            <h3><a class="piece-open" href="${esc(link)}">${esc(title)}</a></h3>
            <p class="piece-meta">${esc(i.size)}${i.drying ? ` · ${esc(t.catalog.dryings[i.drying])}` : ''} · ${esc(i.id)}</p>
            ${note ? `<p class="piece-note">${esc(note)}</p>` : ''}
            <p class="piece-buy"><span class="piece-status">${esc(u.status[i.status])}</span>${i.status !== 'sold' ? `<span class="piece-price${i.price ? '' : ' is-ask'}">${esc(i.price ? priceText(i.price) : u.priceOnRequest)}</span>` : ''}</p>
            ${limit || i.status !== 'available' ? '' : `<button type="button" class="btn btn-dark" data-unique="${esc(i.id)}" data-kind="${i.kind}" data-size="${esc(i.size)}" data-add="${esc(u.add)}" data-added="${esc(u.added)}" data-remove="${esc(u.remove)}" hidden>${esc(u.add)}</button>`}
          </div>
        </li>`;
  }).join('\n        ');
  return `
  <section class="section unique" id="egyedi"${view}>
    <div class="wrap">
      ${head(species.length < 2 ? '' : `<div class="piece-filter" id="piece-filter" hidden><button type="button" data-f="" aria-pressed="true">${esc(u.all)}</button>${species.map((s) => `<button type="button" data-f="${s}" aria-pressed="false">${esc(t.products.items[s].name)}</button>`).join('')}</div>`)}
      ${unique.isSample ? `<p class="draft">${esc(u.sample)}</p>` : ''}
      <ul class="pieces${limit ? ' pieces-teaser' : ''}">
        ${cards}
      </ul>
      ${limit ? `<p class="pieces-more"><a class="btn btn-dark" href="${href('products', '#egyedi')}">${esc(u.more)}</a></p>` : ''}
    </div>
  </section>`;
}

// A kosár feliratai és a gyakori méretek – a böngészőoldali kosárkezelő ebből dolgozik.
// szótár a tételek szöveges leírásához egy nyelven
const listWords = (t) => {
  const b = t.builder;
  return {
    species: Object.fromEntries(products.map((p) => [p.id, t.products.items[p.id].name])),
    types: t.catalog.types, dryings: t.catalog.dryings, kinds: t.unique.kinds,
    s: { uniqueLabel: t.unique.listLabel, unitM3: b.unitM3, unitPcs: b.unitPcs, customBadge: b.customBadge, remove: b.remove, total: b.total, truckHint: b.truckHint, invalid: b.invalid, varWidthTag: b.varWidthTag, planedTag: b.planedTag, memoLabel: b.memoLabel, added: b.added, quantity: b.quantity },
  };
};
// ownerFrom: az űrlapos oldalak (Kapcsolat, Kosár) nyelve – idegen nyelvű oldalon az alapnyelv szótára is megy az oldallal,
// mert a cégnek menő levélben a tételek az alapnyelven állnak.
// thumbs: a Kosár oldal tételsoraihoz fafajonként egy kép – az érték az oldaltól a gyökérig vezető útvonal
const listData = (t, { ownerFrom = '', thumbs = null } = {}) => {
  const data = { ...listWords(t), items: catalog.items, truck: site.truckVolumeM3 || 0 };
  if (thumbs !== null) data.img = Object.fromEntries(products.filter((p) => p.image).map((p) => [p.id, `${thumbs}assets/img/${p.image}-640.webp`]));
  if (ownerFrom && ownerFrom !== site.defaultLang) data.owner = { lang: site.defaultLang, ...listWords(locales[site.defaultLang]) };
  return `<script type="application/json" id="ml-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
};
// A cégnek menő levél mezőnevei és választható értékei az alapnyelven (az űrlap data-own jellemzőjében utaznak).
const ownWords = (kind) => {
  const O = locales[site.defaultLang];
  const f = O.contact.form;
  const common = { lang: O.nav.language, yes: f.yes };
  return JSON.stringify(kind === 'order'
    ? { ...common, subject: O.cart.subject, list: O.cart.listHead, fields: { company: O.cart.name, phone: f.phone, delivery: O.cart.delivery, message: O.cart.note }, values: {} }
    : { ...common, subject: f.subject,
      fields: { company: f.company, person: f.person, country: f.country, phone: f.phone, callback: f.callback, product: f.product, volume: f.volume, schedule: f.schedule, dimensions: f.dimensions, quantity: f.quantity, message: f.message },
      values: { ...Object.fromEntries(products.map((p) => [p.id, O.products.items[p.id].name])), ...f.volumeOptions, ...f.scheduleOptions } });
};

// A kosár doboza: a tételek, az összesítés és a műveletek. A Termékek oldalon az összeállító alatt áll tömör táblázatként
// (innen visz tovább a rendeléshez); a Kosár oldalon (cart) képes tételsorok állnak benne, az összesítés ott az űrlap fölé kerül.
const listBox = (t, { href }, { cart = false } = {}) => {
  const b = t.builder;
  if (cart) return `<div class="mylist is-cart" id="mylist" hidden>
        <p class="mylist-empty">${esc(t.cart.empty)}</p>
        <p class="mylist-empty mylist-empty-text">${esc(t.cart.emptyText)}</p>
        <p class="mylist-empty mylist-empty-cta"><a class="btn btn-dark" href="${href('products', '#kereso')}">${esc(b.title)}</a><a class="btn btn-ghost" href="${href('products', '#egyedi')}">${esc(t.unique.title)}</a></p>
        <ul class="cart-items"></ul>
        <div class="mylist-foot">
          <a class="text-link" href="${href('products', '#kereso')}">${esc(t.cart.more)}</a>
          <div class="mylist-actions">
            <button type="button" class="cat-reset" id="mylist-print">${esc(t.extra.print)}</button>
            <button type="button" class="cat-reset" id="mylist-clear">${esc(b.clear)}</button>
          </div>
        </div>
      </div>`;
  return `<div class="mylist" id="mylist" hidden>
        <h3>${esc(b.listTitle)}</h3>
        <p class="mylist-empty">${esc(b.empty)}</p>
        <table class="cat-table mylist-table"><thead><tr><th>${esc(b.item)}</th><th>${esc(b.quantity)}</th><th></th></tr></thead><tbody></tbody></table>
        <div class="mylist-foot">
          <p class="mylist-total" role="status" aria-live="polite"></p>
          <div class="mylist-actions">
            <button type="button" class="cat-reset" id="mylist-clear">${esc(b.clear)}</button>
            <button type="button" class="cat-reset" id="mylist-print">${esc(t.extra.print)}</button>
            <a class="btn btn-oak" href="${href('cart')}">${esc(b.send)}</a>
          </div>
        </div>
      </div>`;
};

// Kosár oldal: balra a tételek és a rendelés menete, jobbra az összesítés és a rendelés űrlapja. Fizetés nincs az oldalon –
// a rendelést a cég árral és szállítási határidővel igazolja vissza. Üres kosárnál a jobb oldal és a lépések nem látszanak (site.js).
function cartSection(t, { href, r, lang }) {
  const c = t.cart;
  const f = t.contact.form;
  return `
  <section class="section cart">
    <div class="wrap">
      <header class="section-head">
        <h1>${esc(c.title)}</h1>
        <p>${esc(c.intro)}</p>
      </header>
      <noscript><p class="cart-noscript">${esc(c.noScript)}${[site.email && `<a href="mailto:${site.email}">${site.email}</a>`, site.phone && `<a href="tel:${site.phone.replace(/\s/g, '')}">${esc(site.phone)}</a>`].filter(Boolean).map((a) => ` ${a}`).join(' ·')}</p></noscript>
      <p class="cart-done" id="cart-done" role="status" tabindex="-1" hidden>${esc(c.success)}</p>
      <div class="cart-in">
        <div class="cart-list">
          ${listBox(t, { href }, { cart: true })}
        </div>
        <div class="cart-side" id="cart-side" hidden>
          <div class="cart-sum">
            <h2>${esc(c.sumTitle)}</h2>
            <dl>
              <div><dt>${esc(c.sumItems)}</dt><dd id="cart-count"></dd></div>
              <div><dt>${esc(t.builder.quantity)}</dt><dd><span class="mylist-total" role="status" aria-live="polite"></span><small id="cart-truck"></small></dd></div>
              <div><dt>${esc(c.sumPrice)}</dt><dd>${esc(c.sumPriceValue)}</dd></div>
            </dl>
          </div>
          <form class="form cart-form" id="order" novalidate data-endpoint="${esc(site.formEndpoint)}" data-email="${esc(site.email)}"
            data-subject="${esc(c.subject)}" data-success="${esc(c.success)}" data-mailto="${esc(c.mailto)}" data-error="${esc(c.error)}" data-invalid="${esc(f.invalid)}" data-sending="${esc(f.sending)}"
            data-need="${esc(c.needItems)}" data-listhead="${esc(c.listHead)}" data-own="${esc(ownWords('order'))}">
            <h2 class="field-wide">${esc(c.orderTitle)}</h2>
            <div class="field field-wide"><label for="f-company">${esc(c.name)} <span aria-hidden="true">*</span></label><input id="f-company" name="company" autocomplete="organization" required></div>
            <div class="field"><label for="f-email">${esc(f.email)} <span aria-hidden="true">*</span></label><input id="f-email" name="email" type="email" autocomplete="email" required></div>
            <div class="field"><label for="f-phone">${esc(f.phone)}</label><input id="f-phone" name="phone" type="tel" autocomplete="tel"></div>
            <div class="field field-wide"><label for="f-delivery">${esc(c.delivery)}</label><input id="f-delivery" name="delivery" aria-describedby="h-delivery"><small id="h-delivery">${esc(c.deliveryHint)}</small></div>
            <div class="field field-wide"><label for="f-message">${esc(c.note)}</label><textarea id="f-message" name="message" rows="3"></textarea></div>
            <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
            <p class="field-wide cart-pay">${esc(c.payNote)}</p>
            <div class="field-wide form-foot">
              <button class="btn btn-oak" type="submit">${esc(c.submit)}</button>
              <p class="form-req">* ${esc(f.required)}</p>
            </div>
            <p class="form-status field-wide" role="status" aria-live="polite"></p>
            <p class="field-wide form-privacy">${esc(c.privacyNote)} <a href="${href('privacy')}">${esc(legalTexts[lang].privacy.title)}</a></p>
            <p class="field-wide form-privacy">${esc(c.termsNote)} <a href="${href('terms')}">${esc(legalTexts[lang].terms.title)}</a></p>
          </form>
        </div>
        <div class="cart-next" id="cart-next" hidden>
          <h2>${esc(c.nextTitle)}</h2>
          <ol>${c.next.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
          ${site.phone ? `<p class="cart-help">${esc(c.help)} <a href="tel:${site.phone.replace(/\s/g, '')}">${esc(site.phone)}</a></p>` : ''}
        </div>
      </div>
      ${listData(t, { ownerFrom: lang, thumbs: r })}
    </div>
  </section>`;
}

// A rendelés összeállítója: gyakori méretből vagy egyedi mérettel (eltérő ár) rakható össze a kosár.
function builderSection(t, { href, lang }) {
  const b = t.builder, c = t.catalog;
  const opt = (obj) => Object.entries(obj).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  return `
  <section class="section builder-section" id="kereso">
    <div class="wrap">
      <header class="shop-head reveal">
        <div>
          <h2>${esc(b.title)}</h2>
          <p>${esc(b.intro)}</p>
        </div>
      </header>
      ${catalog.isSample ? `<p class="draft">${esc(c.sample)}</p>` : ''}
      <div class="bench">
      <div class="bench-side">
      <form class="builder" id="builder" novalidate hidden>
        <div class="field"><label for="b-species">${esc(c.species)}</label><select id="b-species" name="species" aria-describedby="h-species">${stockProducts.map((p) => `<option value="${p.id}">${esc(t.products.items[p.id].name)}</option>`).join('')}</select><small id="h-species">${esc(b.otherSpecies)} <a href="${orderAnchor}">${esc(t.products.orderNav)}</a></small></div>
        <div class="field"><label for="b-type">${esc(c.type)}</label><select id="b-type" name="type">${opt(c.types)}</select></div>
        <fieldset class="b-mode">
          <legend>${esc(b.sizeMode)}</legend>
          <label><input type="radio" name="mode" value="std" checked> ${esc(b.standard)}</label>
          <label><input type="radio" name="mode" value="custom"> ${esc(b.custom)}</label>
        </fieldset>
        <div class="field b-std"><label for="b-size">${esc(b.standard)}</label><select id="b-size" name="size"></select></div>
        <div class="b-custom" hidden>
          <div class="field"><label for="b-t">${esc(b.thickness)}</label><input id="b-t" name="t" type="number" min="1" step="1" inputmode="numeric"></div>
          <div class="field"><label for="b-w">${esc(b.width)}</label><input id="b-w" name="w" type="number" min="1" step="1" inputmode="numeric"></div>
          <div class="field"><label for="b-l">${esc(b.length)}</label><input id="b-l" name="l" type="number" min="1" step="1" inputmode="numeric"></div>
          <label class="b-check"><input type="checkbox" name="wvar" aria-describedby="b-wvar-hint"> ${esc(b.varWidth)}</label>
          <p class="b-hint" id="b-wvar-hint" hidden>${esc(b.varWidthHint)}</p>
          <p class="b-note">${esc(b.customNote)}</p>
        </div>
        <label class="b-check"><input type="checkbox" name="planed"> ${esc(b.planed)}</label>
        <div class="field b-memo"><label for="b-memo">${esc(b.memo)}</label><input id="b-memo" name="memo" type="text" maxlength="80" autocomplete="off" placeholder="${esc(b.memoPlaceholder)}"></div>
        <div class="field b-qty"><label for="b-qty">${esc(b.quantity)}</label><input id="b-qty" name="qty" type="number" min="0" step="any" inputmode="decimal"></div>
        <div class="field b-unit"><label for="b-unit">${esc(b.unit)}</label><select id="b-unit" name="unit"><option value="m3">${esc(b.unitM3)}</option><option value="m2">m²</option><option value="pcs">${esc(b.unitPcs)}</option></select></div>
        <div class="b-foot">
          <button class="btn btn-dark" type="submit">${esc(b.add)}</button>
          <p class="form-status" role="status" aria-live="polite"></p>
        </div>
      </form>
      ${listBox(t, { href })}
      </div>
${catalogBlock(t, { href, lang })}
      </div>
      ${listData(t)}
    </div>
  </section>`;
}

// Gyakori méretek: a sorok a data/catalog.json-ból jönnek; JS nélkül teljes listaként látszik.
// A rendelés összeállítója mellett áll (bal oszlop): egy sor „Kiválasztom” gombja a jobb oldali összeállítót tölti ki.
function catalogBlock(t, { href, lang }) {
  const c = t.catalog;
  const items = catalog.items;
  const hasW = items.some((i) => i.width), hasL = items.some((i) => i.length);
  const mm = (s) => `${s} mm`;
  const uniq = (key) => [...new Set(items.map((i) => i[key]))];
  // a találatszám a nyelv többesszám-szabálya szerint (franciául „1 article”, románul 20-tól „de”): a site.js ugyanígy számol
  const plural = new Intl.PluralRules(lang);
  const countText = (n) => (c.results[plural.select(n)] || c.results.other).replace('{n}', n);
  // A szűrő választógombokból áll (nem lenyílókból): minden érték egyszerre látszik, egy kattintás szűkít, egy csoportban több is
  // bejelölhető. Egy csoport több sorból is állhat – a sima vastagságok és a keresztmetszetek külön sorba kerülnek; a mértékegység
  // a csoport felirata mellett áll, a gombokon csak a szám (a méret a gombon nem törik ketté).
  const sizes = uniq('size');
  // minden oszlop fejlécében rejtve ott áll az oszlop összes értéke a cellák betűjével: az oszlopok így akkor is ugyanolyan szélesek,
  // ha a legszélesebb sor éppen nem látszik (szűrés, rövidített lista) – szűrés közben a táblázat egyetlen oszlopa sem mozdul
  // (site.css: c-sizer; `wrap`: az oszlop cellái törhetnek, a méretező is úgy törik)
  const sizer = (values, wrap) => `<span class="c-sizer${wrap ? ' is-wrap' : ''}" aria-hidden="true">${[...new Set(values)].map((v) => `<span>${esc(v)}</span>`).join('')}</span>`;
  const isCross = (s) => /[×x]/i.test(s);
  const chipLine = (key, values, text) => `<span class="facet-line">${values.map((v) => `<label class="chip"><input type="checkbox" name="${key}" value="${esc(v)}"><span>${esc(text(v))}</span></label>`).join('')}</span>`;
  const facet = (key, label, lines, text, unit) => `<div class="facet" role="group" aria-labelledby="f-${key}">
          <span class="facet-label" id="f-${key}">${esc(label)}${unit ? `\u00a0<span class="facet-unit">(${esc(unit)})</span>` : ''}</span>
          <div class="facet-opts">${lines.filter((l) => l.length).map((l) => chipLine(key, l, text)).join('')}</div>
        </div>`;
  const rows = items.map((i) => {
    // [felirat, érték, törés nélküli-e, az oszlop kulcsa (a kereső ebből tudja, melyik szó melyik oszlopra vonatkozik – site.js)]
    const cells = [
      [c.species, t.products.items[i.species].name, 'c-fix', 'species'],
      [c.type, c.types[i.type], '', 'type'],
      [c.size, mm(i.size), 'c-fix', 'size'],
      ...(hasW ? [[c.width, i.width || '–', '', 'width']] : []),
      ...(hasL ? [[c.length, i.length || '–', '', 'length']] : []),
      [c.drying, c.dryings[i.drying], 'c-fix', 'drying'],
    ];
    const text = cells.map(([, v]) => v).join(', ');
    // telefonon a sor három rövid sorból áll: fent a fafaj és a vastagság (a méret nem törik ketté), alatta a típus, a harmadik
    // sorban a többi adat – ezeket a két első cella végére írt kiegészítés hordozza (széles képernyőn nem látszik),
    // a többi cella ott rejtve marad. A kereső ezt a kiegészítést nem olvassa be (site.js).
    const sub = [i.width && `${c.width}: ${i.width}`, i.length && `${c.length}: ${i.length}`, c.dryings[i.drying]].filter(Boolean).join(' · ');
    const extra = { 0: ['c-main', ` ${mm(i.size).replace(/ /g, '\u00a0')}`], 1: ['c-sub', sub] };
    // c-fix: széles nézetben nem törik (fafaj, méret, szárítás) – ha szűk a hely, a típus neve törik, a vesszőnél
    const cls = (n, fix) => [extra[n] && extra[n][0], fix].filter(Boolean).join(' ');
    return `<tr data-species="${i.species}" data-type="${i.type}" data-size="${esc(i.size)}" data-drying="${i.drying}">${cells.map(([k, v, fix, col], n) => `<td data-label="${esc(k)}" data-k="${col}"${cls(n, fix) ? ` class="${cls(n, fix)}"` : ''}>${esc(v)}${extra[n] ? `<span class="c-more">${esc(extra[n][1])}</span>` : ''}</td>`).join('')}<td class="cat-act"><button type="button" class="cat-pick" data-pick hidden aria-label="${esc(`${t.builder.choose}: ${text}`)}">${esc(t.builder.choose)}</button></td></tr>`;
  }).join('\n          ');
  return `      <div class="bench-main" id="gyakori">
      <h3>${esc(t.builder.commonTitle)}</h3>
      <p class="bench-intro">${esc(c.intro)}</p>
      <form class="cat-filters" id="cat-filters" role="search" hidden>
        ${facet('species', c.species, [uniq('species')], (v) => t.products.items[v].name)}
        ${facet('type', c.type, [uniq('type')], (v) => c.types[v])}
        ${facet('size', c.size, [sizes.filter((s) => !isCross(s)), sizes.filter(isCross)], (v) => v.replace(/ /g, '\u00a0'), 'mm')}
        ${facet('drying', c.drying, [uniq('drying')], (v) => c.dryings[v])}
        <div class="facet facet-search"><label class="facet-label" for="c-q">${esc(c.search)}</label><div class="facet-opts"><input id="c-q" type="search" placeholder="${esc(c.searchPlaceholder)}" autocomplete="off"></div></div>
      </form>
      <p class="cat-meta"><span id="cat-count" role="status" aria-live="polite" tabindex="-1" data-one="${esc(c.results.one)}" data-few="${esc(c.results.few)}" data-other="${esc(c.results.other)}">${esc(countText(items.length))}</span> <button type="button" id="cat-reset" class="cat-reset" hidden>${esc(c.reset)}</button><span id="cat-note" class="vh" role="status" data-tpl="${esc(c.dropped)}"></span></p>
      <table class="cat-table" id="cat-table">
        <thead><tr><th>${esc(c.species)}${sizer(items.map((i) => t.products.items[i.species].name))}</th><th>${esc(c.type)}${sizer(items.map((i) => c.types[i.type]), true)}</th><th class="c-tight">${esc(c.size)}${sizer(sizes.map(mm))}</th>${hasW ? `<th>${esc(c.width)}${sizer(items.map((i) => i.width || '–'), true)}</th>` : ''}${hasL ? `<th>${esc(c.length)}${sizer(items.map((i) => i.length || '–'), true)}</th>` : ''}<th>${esc(c.drying)}${sizer(items.map((i) => c.dryings[i.drying]))}</th><th></th></tr></thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
      <p class="cat-more"><button type="button" class="btn btn-dark" id="cat-more" hidden>${esc(c.showAll)}</button></p>
      <p class="cat-none" id="cat-none" hidden>${esc(c.none)} <a href="${href('contact')}">${esc(t.nav.quote)}</a></p>
      </div>`;
}

// Főoldal: az állandó kínálat fafajai nagy képes csempén (a kép sarkában ugyanaz a jel, mint a Termékek oldal kártyáin),
// alattuk egy sorban a megrendelésre beszerzett fafajok neve – mindegyik a saját kártyájára visz. A lista a products.json-ból
// áll össze, így a fafajok változásakor itt nincs mit átírni.
const categoriesSection = (t, { r, href }) => `
  <section class="section cats-section">
    <div class="wrap">
      <header class="section-head reveal">
        <h2>${esc(t.home.speciesTitle)}</h2>
      </header>
      <ul class="cats">
        ${stockProducts.map((p, k) => { const x = t.products.items[p.id]; return `<li class="reveal" style="--d:${(k % 2) * 0.12}s"><a href="${href('products', `#${p.id}`)}">
          <figure>${img(p.image, x.imgAlt, { sizes: '(min-width: 800px) 50vw, 100vw', r })}<figcaption class="species-status is-stock">${esc(t.products.stockTitle)}</figcaption></figure>
          <div class="cats-row"><h3>${esc(x.name)}</h3><span class="more">${esc(t.nav.details)}</span></div>
        </a></li>`; }).join('\n        ')}
      </ul>
      ${orderProducts.length ? `<div class="cats-order reveal">
        <h3 class="species-mark">${esc(t.products.orderLabel)}</h3>
        <ul>${orderProducts.map((p) => `<li><a href="${href('products', `#${p.id}`)}">${esc(t.products.items[p.id].name)}</a></li>`).join('')}</ul>
      </div>` : ''}
    </div>
  </section>`;

const materialsSection = (t, { r }) => `
  <section class="section materials">
    <div class="wrap">
      <header class="section-head reveal">
        <h2>${esc(t.materials.title)}</h2>
        <p>${esc(t.materials.intro)}</p>
      </header>
      <ul class="materials-grid">
      ${Object.entries(t.materials.items).map(([k, m]) => `<li class="material material-${k} reveal">
        <figure>${img(site.images.materials[k], m.title, { sizes: '(min-width: 900px) 45vw, 100vw', r })}</figure>
        <h3>${esc(m.title)}</h3>
        <p>${esc(m.text)}</p>
      </li>`).join('\n      ')}
      </ul>
    </div>
  </section>`;

const processingSection = (t, { r, href }) => `
  <section class="section processing">
    <div class="wrap processing-in">
      <div class="processing-side reveal">
        <h1>${esc(t.processing.title)}</h1>
        <p class="lead">${esc(t.processing.intro)}</p>
        <div class="offset"><figure>${img(site.images.processing, t.processing.imgAlt, { sizes: '(min-width: 900px) 40vw, 100vw', r, eager: true })}</figure></div>
      </div>
      <div class="capabilities-col reveal">
        <dl class="capabilities">${Object.values(t.processing.items).map((m) => `<div><dt>${esc(m.title)}</dt><dd>${esc(m.text)}</dd></div>`).join('')}</dl>
        <p class="capabilities-cta"><a class="btn btn-dark" href="${href('products', '#kereso')}">${esc(t.builder.title)}</a></p>
      </div>
    </div>
  </section>`;

const whySection = (t) => `
  <section class="section why">
    <div class="wrap">
      <h2 class="reveal">${esc(t.why.title)}</h2>
      <ul class="pillars">${Object.values(t.why.items).map((m, k) => `<li class="reveal" style="--d:${k * 0.1}s"><h3>${esc(m.title)}</h3><p>${esc(m.text)}</p></li>`).join('')}</ul>
    </div>
  </section>`;

const b2bSection = (t, { href }) => `
  <section class="section b2b">
    <div class="wrap b2b-in">
      <div class="reveal">
        <h2>${esc(t.b2b.title)}</h2>
        <p class="lead">${esc(t.b2b.text)}</p>
        <a class="btn btn-dark" href="${href('contact')}">${esc(t.b2b.cta)}</a>
      </div>
      <div class="reveal">
        <h3>${esc(t.b2b.listTitle)}</h3>
        <ul class="plain-list">${t.b2b.list.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      </div>
    </div>
  </section>`;

const truckSection = (t, { r, href }) => `
  <section class="truck" id="kamion">
    <figure class="truck-media">${img(site.images.truck, t.truck.imgAlt, { sizes: '(min-width: 900px) 90vw, 130vw', r })}</figure>
    <div class="truck-body reveal reveal-right">
      <h2>${esc(t.truck.title)}</h2>
      <p class="lead">${esc(t.truck.text)}</p>
      <ul class="plain-list">${t.truck.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="truck-actions">
        <a class="btn btn-oak" href="${href('contact', '?v=truck')}">${esc(t.truck.cta)}</a>
        <a class="truck-link" href="${href('products', '#kereso')}">${esc(t.truck.ctaList)}</a>
      </p>
    </div>
  </section>`;

const ctaSection = (t, { href }) => `
  <section class="section cta-band">
    <div class="wrap cta-in reveal">
      <h2>${esc(t.contact.title)}</h2>
      <div>
        <p class="lead">${esc(t.contact.text)}</p>
        <p class="cta-actions">
          <a class="btn btn-oak" href="${href('contact')}">${esc(t.nav.quote)}</a>${site.phone ? `
          <a class="btn btn-ghost" href="tel:${site.phone.replace(/\s/g, '')}">${esc(site.phone)}</a>` : ''}
        </p>
      </div>
    </div>
  </section>`;

function contactSection(t, { href, r, lang }) {
  const f = t.contact.form;
  const productOptions = products.map((p) => `<option data-key="${p.id}">${esc(t.products.items[p.id].name)}</option>`).join('');
  return `
  <section class="section contact">
    <div class="wrap contact-in">
      <div class="contact-side">
        <h1>${esc(t.contact.title)}</h1>
        <p class="lead">${esc(t.contact.text)}</p>
        <p class="contact-hint">${esc(t.contact.cartHint)} <a href="${href('products', '#kereso')}">${esc(t.builder.title)}</a></p>
        <h2>${esc(t.extra.steps.title)}</h2>
        <ul class="contact-steps">${t.extra.steps.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${site.email || site.phone ? `<h2>${esc(t.contact.directTitle)}</h2>
        <ul class="contact-direct">
          ${site.email ? `<li><a href="mailto:${site.email}">${site.email}</a></li>` : ''}
          ${site.phone ? `<li><a href="tel:${site.phone.replace(/\s/g, '')}">${esc(site.phone)}</a></li>` : ''}
          ${site.address ? `<li>${esc(site.address)}</li>` : ''}
        </ul>` : ''}
        ${(site.contacts || []).length ? `<h2>${esc(t.contact.teamTitle)}</h2>
        <ul class="team">${site.contacts.map((p) => `<li>
          ${p.photo ? img(p.photo, p.name, { sizes: '72px', r }) : ''}
          <div><strong>${esc(p.name)}</strong>${p.role ? `<span>${esc(pick(p.role, lang))}</span>` : ''}${p.languages ? `<span>${esc(t.contact.teamLangs)}: ${esc(p.languages)}</span>` : ''}
          ${p.phone ? `<a href="tel:${p.phone.replace(/\s/g, '')}">${esc(p.phone)}</a>` : ''}${p.email ? `<a href="mailto:${p.email}">${p.email}</a>` : ''}</div>
        </li>`).join('')}</ul>` : ''}
      </div>
      <form class="form" id="inquiry" novalidate data-endpoint="${esc(site.formEndpoint)}" data-email="${esc(site.email)}"
        data-subject="${esc(f.subject)}" data-success="${esc(f.success)}" data-mailto="${esc(f.mailto)}" data-error="${esc(f.error)}" data-invalid="${esc(f.invalid)}" data-sending="${esc(f.sending)}" data-own="${esc(ownWords('inquiry'))}">
        <div class="field-wide list-summary" id="list-summary" data-tpl="${esc(t.builder.onContact)}" hidden>
          <p></p>
          <a href="${href('cart')}">${esc(t.builder.edit)}</a>
        </div>
        <div class="field"><label for="f-company">${esc(f.company)} <span aria-hidden="true">*</span></label><input id="f-company" name="company" autocomplete="organization" required></div>
        <div class="field"><label for="f-person">${esc(f.person)}</label><input id="f-person" name="person" autocomplete="name"></div>
        <div class="field"><label for="f-email">${esc(f.email)} <span aria-hidden="true">*</span></label><input id="f-email" name="email" type="email" autocomplete="email" required></div>
        <div class="field"><label for="f-country">${esc(f.country)} <span aria-hidden="true">*</span></label><input id="f-country" name="country" autocomplete="country-name" required></div>
        <div class="field"><label for="f-phone">${esc(f.phone)}</label><input id="f-phone" name="phone" type="tel" autocomplete="tel"></div>
        <div class="field field-check"><input id="f-callback" name="callback" type="checkbox" value="${esc(f.yes)}"><label for="f-callback">${esc(f.callback)}</label></div>
        <div class="field"><label for="f-product">${esc(f.product)}</label><select id="f-product" name="product"><option value="">${esc(f.productPlaceholder)}</option>${productOptions}</select></div>
        <div class="field"><label for="f-volume">${esc(f.volume)}</label><select id="f-volume" name="volume"><option value="">${esc(f.productPlaceholder)}</option><option data-key="truck">${esc(f.volumeOptions.truck)}</option><option data-key="partial">${esc(f.volumeOptions.partial)}</option><option data-key="unsure">${esc(f.volumeOptions.unsure)}</option></select></div>
        <div class="field"><label for="f-schedule">${esc(f.schedule)}</label><select id="f-schedule" name="schedule"><option value="">${esc(f.productPlaceholder)}</option><option data-key="once">${esc(f.scheduleOptions.once)}</option><option data-key="regular">${esc(f.scheduleOptions.regular)}</option></select></div>
        <div class="field"><label for="f-quantity">${esc(f.quantity)}</label><input id="f-quantity" name="quantity" aria-describedby="h-quantity"><small id="h-quantity">${esc(f.quantityHint)}</small></div>
        <div class="field field-wide"><label for="f-dimensions">${esc(f.dimensions)}</label><textarea id="f-dimensions" name="dimensions" rows="3" aria-describedby="h-dimensions"></textarea><small id="h-dimensions">${esc(f.dimensionsHint)}</small></div>
        <div class="field field-wide"><label for="f-message">${esc(f.message)}</label><textarea id="f-message" name="message" rows="5"></textarea></div>
        <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
        <p class="field-wide form-privacy">${esc(f.privacyNote)} <a href="${href('privacy')}">${esc(legalTexts[lang].privacy.title)}</a></p>
        <div class="field-wide form-foot">
          <button class="btn btn-oak" type="submit">${esc(f.submit)}</button>
          <p class="form-req">* ${esc(f.required)}</p>
        </div>
        <p class="form-status field-wide" role="status" aria-live="polite"></p>
      </form>
    </div>
  </section>`;
}

// ---- oldalak ----
const sub = (t, key) => `${key} – ${site.brand}`;
const pages = {
  home(t, lang) {
    const jsonLd = {
      '@context': 'https://schema.org', '@type': 'Organization', name: site.brand, url: site.baseUrl,
      description: t.meta.description, ...(site.email && { email: site.email }), ...(site.phone && { telephone: site.phone }),
      ...(LG.companyName && { legalName: LG.companyName }), ...(LG.euVatNumber && { vatID: LG.euVatNumber }),
      address: { '@type': 'PostalAddress', addressCountry: 'HU', ...(site.address && { streetAddress: site.address }) },
    };
    return layout(t, lang, 'home', {
      title: t.meta.title, description: t.meta.description,
      extra: `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`,
      body: (c) => `
  <section class="hero">
    <div class="hero-media"><figure class="hero-frame">${img(site.images.hero, t.hero.imgAlt, { eager: true, sizes: '100vw', r: c.r })}</figure></div>
    <div class="hero-panel">
      <div class="hero-in">
        <h1>${esc(t.hero.title)}</h1>
        <p class="hero-sub">${esc(t.hero.sub)}</p>
        <div class="hero-cta">
          <a class="btn btn-oak" href="${c.href('products')}">${esc(t.hero.ctaProducts)}</a>
          <a class="btn btn-line" href="${c.href('contact')}">${esc(t.hero.ctaQuote)}</a>
        </div>
        <p class="hero-note"><a href="#kamion">${esc(t.hero.note)}</a></p>
      </div>
    </div>
  </section>
${audienceSection(t, c)}
${aboutSection(t, c, { full: false })}
${listTeaserSection(t, c)}
${categoriesSection(t, c)}
${uniqueSection(t, c, { limit: 3 })}
${truckSection(t, c)}
${ctaSection(t, c)}`,
    });
  },
  products: (t, lang) => layout(t, lang, 'products', {
    title: sub(t, t.meta.titles.products), crumb: t.nav.products, description: t.products.intro,
    body: (c) => `${productsSection(t, c)}\n${builderSection(t, c)}\n${truckSection(t, c)}`,
  }),
  about: (t, lang) => layout(t, lang, 'about', {
    title: sub(t, t.meta.titles.about), crumb: t.nav.about, description: t.about.p1,
    body: (c) => `${aboutSection(t, c, { H: 'h1' })}\n${whySection(t)}\n${b2bSection(t, c)}\n${truckSection(t, c)}`,
  }),
  processing: (t, lang) => layout(t, lang, 'processing', {
    title: sub(t, t.meta.titles.processing), crumb: t.processing.title, description: t.processing.intro,
    body: (c) => `${processingSection(t, c)}\n${materialsSection(t, c)}\n${ctaSection(t, c)}`,
  }),
  contact: (t, lang) => layout(t, lang, 'contact', {
    title: sub(t, t.meta.titles.contact), crumb: t.contact.title, description: t.contact.text, bodyClass: 'page-contact',
    body: (c) => contactSection(t, c),
  }),
  cart: (t, lang) => layout(t, lang, 'cart', {
    title: sub(t, t.cart.title), description: t.cart.intro,
    body: (c) => cartSection(t, c),
  }),
  imprint: (t, lang) => legalPage(t, lang, 'imprint'),
  privacy: (t, lang) => legalPage(t, lang, 'privacy'),
  terms: (t, lang) => legalPage(t, lang, 'terms'),
};

// ---- jogi oldalak ----
// A szöveg blokkokból áll: "szöveg" = bekezdés · [..] = felsorolás · { h } = alcím · { rows: [[címke, érték, nemKötelezőKulcs?]] } = adatsor.
// A { when: "form" | "mailto" } blokk csak akkor jelenik meg, ha az űrlap szolgáltatón át megy / a levelezőprogramot nyitja.
// A {kulcs} helyére a site.json "legal" adatai kerülnek; ami hiányzik, sárga jelölést kap. A {confirm} a cég által
// megerősítendő állítást jelöli – a "final": true beállítás után eltűnik. A {todo} olyan adat helye, amelyet a cégnek
// kell megadnia (határidő napokban, illetékes testület): sárga jelölést kap, amíg a szövegbe be nem írják.
const LG = site.legal || {};
const legalValues = (lang) => {
  const both = (o) => [o?.name, o?.address].filter(Boolean).join(', ');
  return {
    brand: site.brand,
    company: LG.companyName, seat: LG.seat, regno: LG.registryNumber, court: LG.registryCourt,
    tax: LG.taxNumber, euvat: LG.euVatNumber, rep: LG.representative, phone: site.phone,
    host: LG.hosting?.name, hostAddr: LG.hosting?.address, hostEmail: LG.hosting?.email, logDays: LG.hosting?.logDays,
    hostFull: both(LG.hosting), mail: both(LG.mailProvider), formProc: both(LG.formProcessor),
    months: LG.inquiryRetentionMonths,
    effective: LG.effective ? new Intl.DateTimeFormat(lang, { dateStyle: 'long' }).format(new Date(LG.effective)) : '',
  };
};
function legalPage(t, lang, page) {
  const lt = legalTexts[lang];
  const doc = lt[page];
  const c = lt.common;
  const values = legalValues(lang);
  const has = (k) => values[k] !== '' && values[k] != null;
  const flags = { form: !!site.formEndpoint, mailto: !site.formEndpoint };
  const on = (b) => !b.when || flags[b.when];
  return layout(t, lang, page, {
    title: sub(t, doc.title), description: doc.metaDescription,
    body: ({ href }) => {
      const missing = `<mark>${esc(c.placeholder)}</mark>`;
      const mail = LG.privacyEmail || site.email;
      const html = {
        email: mail ? `<a href="mailto:${mail}">${mail}</a>` : missing,
        contactEmail: site.email ? `<a href="mailto:${site.email}">${site.email}</a>` : missing,
        privacyLink: `<a href="${href('privacy')}">${esc(lt.privacy.title)}</a>`,
        imprintLink: `<a href="${href('imprint')}">${esc(lt.imprint.title)}</a>`,
        termsLink: `<a href="${href('terms')}">${esc(lt.terms.title)}</a>`,
        todo: missing,
        confirm: LG.final ? '' : ` <mark>${esc(c.confirm)}</mark>`,
      };
      const fill = (s) => esc(s)
        .replace(/\s*\{confirm\}/g, html.confirm)
        .replace(/\{(\w+)\}/g, (m, k) => (k in html ? html[k] : k in values ? (has(k) ? esc(values[k]) : missing) : m));
      const block = (b) => {
        if (typeof b === 'string') return `<p>${fill(b)}</p>`;
        if (Array.isArray(b)) return `<ul>${b.filter((i) => typeof i === 'string' || on(i)).map((i) => `<li>${fill(typeof i === 'string' ? i : i.t)}</li>`).join('')}</ul>`;
        if (!on(b)) return '';
        if (b.h) return `<h3>${fill(b.h)}</h3>`;
        if (b.rows) return `<dl class="facts">${b.rows.filter(([, , opt]) => !opt || !LG.final || has(opt)).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${fill(v)}</dd></div>`).join('')}</dl>`;
        if (b.p) return `<p>${fill(b.p)}</p>`;
        if (b.list) return block(b.list);
        return '';
      };
      return `
  <section class="section">
    <div class="wrap prose">
      <h1>${esc(doc.title)}</h1>
      ${LG.final ? '' : `<p class="draft">${esc(c.draft)}</p>`}
      ${doc.lead ? `<p class="lead">${fill(doc.lead)}</p>` : ''}
      ${doc.summary ? `<div class="prose-summary"><h2>${esc(doc.summary.title)}</h2><ul>${doc.summary.items.map((x) => `<li>${fill(x)}</li>`).join('')}</ul></div>` : ''}
      ${doc.toc ? `<nav class="prose-toc" aria-label="${esc(c.toc)}"><h2>${esc(c.toc)}</h2><ul>${doc.sections.map((s) => `<li><a href="#${s.id}">${esc(s.title)}</a></li>`).join('')}</ul></nav>` : ''}
      ${doc.sections.map((s) => `<h2 id="${s.id}">${esc(s.title)}</h2>\n      ${s.body.map(block).filter(Boolean).join('\n      ')}`).join('\n      ')}
      <p class="prose-foot">${esc(c.effective)} ${has('effective') ? esc(values.effective) : missing}${lang === site.defaultLang ? '' : ` · ${esc(c.prevails)}`}</p>
      <p class="prose-foot prose-more">${LEGAL_PAGES.filter((p) => p !== page).map((p) => `<a class="text-link" href="${href(p)}">${esc(lt[p].title)}</a>`).join('')}</p>
    </div>
  </section>`;
    },
  });
}

// ---- build ----
const wantedLanguages = site.languages;
site.languages = site.languages.filter((l) => existsSync(join(root, `locales/${l}.json`)) && existsSync(join(root, `legal/${l}.json`)));
const skippedLanguages = wantedLanguages.filter((l) => !site.languages.includes(l));
if (skippedLanguages.length) console.warn(`FIGYELEM: kimaradt nyelv (hiányzik a locales/ vagy a legal/ fájlja): ${skippedLanguages.join(', ')}`);
// Tipográfia beolvasáskor, csak a szövegértékeken (a nyelvi fájlokban sima szóköz és sima kötőjel marad, úgy könnyebb szerkeszteni):
// – gondolatjellel és törtvonallal egyik nyelven sem kezdődhet sor: az előtte álló szóköz nem törő szóköz lesz
//   („Vastagság / keresztmetszet” így mindig a törtvonal után törik);
// – az „e-mail” szó nem törhet ketté a kötőjelnél: a kötőjel után láthatatlan szóösszekötő jel (U+2060) áll
//   (nem a nem törő kötőjel, mert azt a betűkészlet nem tartalmazza, és más betűből rajzolódna ki);
// – franciául a : ; ? ! és a » előtt, illetve a « után sem törhet a sor.
const mapTexts = (v, fn) => (typeof v === 'string' ? fn(v)
  : Array.isArray(v) ? v.map((w) => mapTexts(w, fn))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, mapTexts(w, fn)]))
  : v);
const lineRules = (s) => s.replace(/ (?=[–—]|\/ )/g, '\u00a0').replace(/\b([eE])-(?=[mM]ail)/g, '$1-\u2060');
const frSpaces = (s) => s.replace(/ (?=[:;?!»])/g, '\u00a0').replace(/(?<=«) /g, '\u00a0');
const readTexts = (dir, l) => mapTexts(read(`${dir}/${l}.json`), (s) => lineRules(l === 'fr' ? frSpaces(s) : s));
locales = Object.fromEntries(site.languages.map((l) => [l, readTexts('locales', l)]));
legalTexts = Object.fromEntries(site.languages.map((l) => [l, readTexts('legal', l)]));

if (existsSync(dist)) for (const e of readdirSync(dist)) rmSync(join(dist, e), { recursive: true, force: true });
const out = (p, s) => { mkdirSync(dirname(join(dist, p)), { recursive: true }); writeFileSync(join(dist, p), s, 'utf8'); };

cpSync(join(root, 'src/assets'), join(dist, 'assets'), { recursive: true });
mkdirSync(join(dist, 'assets/fonts'), { recursive: true });
for (const fam of ['manrope', 'inter'])
  for (const subset of ['latin', 'latin-ext']) {
    const file = `${fam}-${subset}-wght-normal.woff2`;
    cpSync(join(root, `node_modules/@fontsource-variable/${fam}/files/${file}`), join(dist, 'assets/fonts', file));
  }

const urls = [];
for (const lang of site.languages)
  for (const page of PAGES) {
    const p = pathOf(lang, page);
    out(`${p}index.html`, pages[page](locales[lang], lang));
    if (!NOINDEX_PAGES.includes(page)) urls.push(p);
  }
out('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${abs(u)}</loc></url>`).join('\n')}\n</urlset>\n`);
// 404: bármely mélységből kiszolgálható, ezért gyökérhöz kötött címekkel, mind a négy nyelven.
out('404.html', `<!doctype html>
<html lang="${site.defaultLang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>404 – ${site.brand}</title>
  <link rel="stylesheet" href="${basePath}assets/css/site.css?v=${cssV}">
</head>
<body class="page-plain">
<header class="site-header"><div class="wrap header-in"><a class="logo" href="${basePath}">${site.brand}</a></div></header>
<main id="main">
  <section class="section">
    <div class="wrap notfound">
      ${site.languages.map((l) => `<div lang="${l}"><h${l === site.defaultLang ? 1 : 2}>${esc(locales[l].extra.notFound.title)}</h${l === site.defaultLang ? 1 : 2}><p>${esc(locales[l].extra.notFound.text)}</p><a class="text-link" href="${basePath}${pathOf(l, 'home')}">${esc(locales[l].nav.home)}</a></div>`).join('\n      ')}
    </div>
  </section>
</main>
</body>
</html>
`);
// Az egyedi darabok kezelője (csak magyarul, a keresők elől rejtve, a menüben nem szerepel). A felület itt készül el,
// a működés az assets/js/kezelo.js; a jogosultságokat a háttérszolgáltatás ellenőrzi (supabase/egyedi-darabok.sql).
{
  const hu = locales[site.defaultLang];
  // Megosztott cím: ha az oldal egy gépnév alkönyvtárában fut (pl. a próbacím), ugyanazon a gépnéven más oldalak is lehetnek,
  // és azok elérnék a böngészőben tárolt belépést. Ilyenkor a kezelő a belépést csak a nyitott lap idejére tartja meg.
  const sharedOrigin = basePath !== '/' || /\.github\.io$/i.test(new URL(site.baseUrl).hostname);
  const opts = (map) => Object.entries(map).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  const statusNames = { ...hu.unique.status, hidden: 'Rejtett (az oldalon nem látszik)' };
  const data = {
    api: live.api, key: live.key, bucket: live.bucket,
    species: Object.fromEntries(pieceProducts.map((p) => [p.id, hu.products.items[p.id].name])),
    kinds: hu.unique.kinds,
    status: statusNames,
    statusShort: { available: 'elérhető', reserved: 'foglalt', sold: 'elkelt', hidden: 'rejtett' },
    shared: sharedOrigin,
  };
  const origin = isLive ? new URL(live.api).origin : '';
  const csp = `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob: ${origin}; connect-src ${origin || "'none'"}; base-uri 'none'; form-action 'none'`;
  const otherLangs = [['fr', 'franciául'], ['de', 'németül'], ['ro', 'románul']];
  out('kezelo/index.html', `<!doctype html>
<html lang="hu">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="${esc(csp)}">
  <title>Egyedi darabok kezelése – ${esc(site.brand)}</title>
  <link rel="icon" href="../assets/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="../assets/css/site.css?v=${cssV}">
  <link rel="stylesheet" href="../assets/css/kezelo.css?v=${ver('src/assets/css/kezelo.css')}">
</head>
<body class="page-admin">
<header class="adm-head"><div class="adm-wrap">
  <a class="logo" href="../">${esc(site.brand)}</a>
  <span class="adm-title">Egyedi darabok kezelése</span>
  <span class="adm-who" id="adm-who" hidden></span>
  <button type="button" class="adm-out" id="adm-out" hidden>Kilépés</button>
</div></header>
<main id="main" class="adm-wrap adm-main">
  <noscript><p>A kezelő használatához engedélyezni kell a JavaScriptet a böngészőben.</p></noscript>

  <section id="v-wait"><p class="adm-lead">Betöltés…</p></section>

  <section id="v-off" hidden>
    <h1>A kezelő még nincs bekapcsolva</h1>
    <p class="adm-lead" id="off-text">Itt lehet majd bejelentkezés után egyedi darabokat és fotókat feltölteni. Előbb a hozzá tartozó háttérszolgáltatást kell beállítani – a lépések a projekt KEZELO-BEALLITAS.md fájljában vannak.</p>
  </section>

  <section id="v-login" hidden>
    <h1>Belépés</h1>
    <p class="adm-lead">Az egyedi darabok feltöltése és szerkesztése. Ez az oldal a cég munkatársainak szól.</p>
    <form class="adm-box" id="login" method="post" novalidate>
      <div class="field"><label for="l-email">E-mail cím</label><input id="l-email" name="email" type="email" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" required></div>
      <div class="field"><label for="l-pass">Jelszó</label><input id="l-pass" name="password" type="password" autocomplete="current-password" required></div>
      <button type="submit" class="btn btn-dark">Belépés</button>
      <p class="form-status" id="login-status" role="status"></p>
    </form>${sharedOrigin ? `
    <p class="adm-note">Ezen a próbacímen a belépés csak addig él, amíg ez a lap nyitva van: újratöltés után újra be kell lépni. A végleges, saját címen megmarad.</p>` : ''}
  </section>

  <section id="v-list" hidden>
    <h1>Egyedi darabok</h1>
    <p class="adm-summary" id="adm-summary"></p>
    <div class="adm-bar">
      <button type="button" class="btn btn-dark" id="adm-new">Új darab</button>
      <a href="../${site.slugs[site.defaultLang].products}/#egyedi">Megnézem az oldalon</a>
    </div>
    <p class="form-status" id="list-status" role="status"></p>
    <div class="field adm-search" id="adm-search" hidden><label for="adm-q">Keresés</label><input id="adm-q" type="search" placeholder="azonosító, fafaj, méret, állapot" autocomplete="off"></div>
    <ul class="adm-rows" id="adm-rows"></ul>
    <p class="adm-note" id="adm-empty" hidden>Még nincs feltöltött darab. Az „Új darab” gombbal veheted fel az elsőt.</p>
    <p class="adm-note" id="adm-nohit" hidden>Erre a keresésre nincs találat.</p>
  </section>

  <section id="v-form" hidden>
    <h1 id="form-title">Új darab</h1>
    <form class="adm-form" id="piece" novalidate>
      <h2>Fotók</h2>
      <div class="adm-wide">
        <ul class="adm-photos" id="p-photos"></ul>
        <input class="adm-file" id="p-file" type="file" accept="image/*" multiple>
        <label class="btn adm-btn-line" for="p-file" id="p-file-label" tabindex="-1">Fotók hozzáadása</label>
        <p class="adm-note" id="p-photo-hint"></p>
      </div>

      <h2>Adatok</h2>
      <div class="field adm-half"><label for="p-species">Fafaj</label><select id="p-species" name="species">${opts(data.species)}</select></div>
      <div class="field adm-half"><label for="p-kind">Fajta</label><select id="p-kind" name="kind">${opts(data.kinds)}</select></div>
      <fieldset class="field adm-set">
        <legend>Méret (mm)</legend>
        <div class="adm-size" id="size-parts">
          <label>Vastagság<input name="size_t" type="text" inputmode="decimal" autocomplete="off" placeholder="60"></label>
          <label>Szélesség<input name="size_w" type="text" inputmode="decimal" autocomplete="off" placeholder="900"></label>
          <label>Hossz<input name="size_l" type="text" inputmode="decimal" autocomplete="off" placeholder="2400"></label>
        </div>
        <div id="size-free" hidden><input name="size_text" type="text" maxlength="80" autocomplete="off" aria-label="Méret szabadon beírva" placeholder="pl. 60 × 800–950 × 2400 mm"></div>
        <button type="button" class="adm-link" id="size-switch"></button>
      </fieldset>
      <div class="field adm-half"><label for="p-code">Azonosító</label><input id="p-code" name="code" type="text" maxlength="30" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="pl. T-014"><small>Ez látszik az oldalon, és ezzel hivatkozik rá a vevő.</small></div>
      <div class="field adm-half"><label for="p-drying">Szárítás</label><select id="p-drying" name="drying"><option value="">nincs megadva</option>${opts(hu.catalog.dryings)}</select></div>
      <div class="field adm-half"><label for="p-status">Állapot</label><select id="p-status" name="status">${opts(statusNames)}</select></div>
      <div class="field adm-half"><label for="p-price">Ár</label><input id="p-price" name="price" type="text" maxlength="80" autocomplete="off" placeholder="pl. 185 000 Ft + áfa"><small>Ha üres, az oldalon ez áll: „${esc(hu.unique.priceOnRequest)}”.</small></div>
      <div class="adm-wide adm-check"><input id="p-featured" name="featured" type="checkbox"><label for="p-featured">Kiemelt darab – az azonos állapotúak között előre kerül, így a főoldalra is</label></div>

      <h2>Szöveg</h2>
      <div class="field"><label for="p-note-hu">Megjegyzés</label><textarea id="p-note-hu" name="note_hu" maxlength="600" placeholder="pl. Élénk rajzolat, az egyik végén rövid repedés."></textarea><small>Nem kötelező. Egy-két mondat arról, amit a fotó nem mutat meg.</small></div>
      <div class="field"><label for="p-name-hu">Saját megnevezés</label><input id="p-name-hu" name="name_hu" type="text" maxlength="80" autocomplete="off"><small>Nem kötelező. Ha üres, a fafaj és a fajta adja a címet (pl. „${esc(data.species.oak)} – ${esc(data.kinds.slab)}”).</small></div>
      <details id="p-more">
        <summary>Szöveg más nyelven (nem kötelező)</summary>
        <p class="adm-note">Ami nincs kitöltve, az azon a nyelven nem jelenik meg – a darab a méretével és az állapotával ott is látszik.</p>
        ${otherLangs.map(([l, how]) => `<div class="field"><label for="p-note-${l}">Megjegyzés ${how}</label><textarea id="p-note-${l}" name="note_${l}" lang="${l}" maxlength="600"></textarea></div>
        <div class="field"><label for="p-name-${l}">Saját megnevezés ${how}</label><input id="p-name-${l}" name="name_${l}" lang="${l}" type="text" maxlength="80" autocomplete="off"></div>`).join('\n        ')}
      </details>

      <div class="adm-save">
        <p class="form-status" id="form-status" role="status"></p>
        <button type="submit" class="btn btn-dark" id="p-save">Mentés</button>
        <button type="button" class="btn adm-btn-line" id="p-cancel">Mégse</button>
      </div>
    </form>
    <div class="adm-danger" id="p-delete-box" hidden>
      <p>Ha a darab elkelt, elég az állapotát „Elkelt”-re vagy „Rejtett”-re állítani. A törlés a fotókkal együtt végleg eltávolítja.</p>
      <button type="button" class="btn" id="p-delete">Darab törlése</button>
    </div>
  </section>
</main>
<script type="application/json" id="adm-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script src="../assets/js/kezelo.js?v=${ver('src/assets/js/kezelo.js')}" defer></script>
</body>
</html>
`);
}
out('robots.txt', preview ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\n\nSitemap: ${abs('sitemap.xml')}\n`);
out('.nojekyll', '');
console.log(`Kész: ${urls.length} oldal, nyelvek: ${site.languages.join(', ')}`);
// jogi oldalak: mi hiányzik még a site.json "legal" részéből
const legalNeeds = { companyName: LG.companyName, seat: LG.seat, registryNumber: LG.registryNumber, registryCourt: LG.registryCourt, taxNumber: LG.taxNumber, 'hosting.name': LG.hosting?.name, 'hosting.address': LG.hosting?.address, 'hosting.email': LG.hosting?.email, 'hosting.logDays': LG.hosting?.logDays, 'mailProvider.name': LG.mailProvider?.name, effective: LG.effective, ...(site.formEndpoint && { 'formProcessor.name': LG.formProcessor?.name }) };
const legalMissing = Object.keys(legalNeeds).filter((k) => !legalNeeds[k]);
if (legalMissing.length) console.log(`Jogi oldalak – hiányzó adat: ${legalMissing.join(', ')}`);
if (!LG.final) console.log('Jogi oldalak – tervezet ("legal.final": false): a „megerősítendő” jelzések látszanak.');
const legalTodo = (JSON.stringify(Object.values(legalTexts)[0] || {}).match(/\{todo\}/g) || []).length;
if (legalTodo) console.log(`Jogi oldalak – a szövegben kitöltendő hely ({todo}): nyelvenként ${legalTodo}, a legal/<nyelv>.json fájlokban pótolandó.`);
