(() => {
  const doc = document.documentElement;
  doc.classList.add('js');

  // fejléc: a hero fölött átlátszó, görgetés után tömör
  const header = document.querySelector('.site-header');
  const onScroll = () => header.classList.toggle('is-solid', window.scrollY > 40);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  // Megérkezés és visszatérés. Aki horgonnyal érkezik (pl. …/termekek/#kereso), annál a hivatkozott rész a helyén marad akkor is, ha
  // fölötte még változik az elrendezés (betűk, képek, élő darablista) – amíg maga nem görget. Aki újratölt vagy visszalép, azt az oldal
  // oda és úgy várja, ahol és ahogy otthagyta. A böngésző saját „helyben tartó” kiegyenlítése ki van kapcsolva (site.css: overflow-anchor),
  // mert a betöltés közben változó részek mellett kiszámíthatatlanul mozdította el a lapot – ami számít, azt itt igazítjuk.
  const entry = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
  const restored = !!entry && (entry.type === 'reload' || entry.type === 'back_forward'); // újratöltés vagy visszalépés (újra felépített oldallal)
  // Amit ehhez az előzmény-bejegyzéshez megjegyzünk (history.state): a lap helye (y, a, o), a méretlista szűrője (f), a darabok fafaj-szűrője (pf).
  // Újratöltésnél és visszalépésnél ebből áll vissza az oldal. A böngésző saját visszaállítása erre nem elég: a Chrome nem mindig a mentett
  // helyre áll, hanem egy elemhez viszonyít, még a képek és a darablista megérkezése előtt (a lap alja közelében így száz-kétszáz képponttal
  // feljebb állt meg), a szűrő mezőit pedig újratöltéskor kiüríti – más lista alatt ugyanaz a hely már mást mutat.
  const past = restored && history.state && typeof history.state === 'object' ? history.state : {};
  const spot = Number.isFinite(past.y) ? past.y : null; // a hely, ahol a látogató az oldalt otthagyta
  // A hely a tartalomhoz kötve is megvan: melyik rész (azonosítós szakasz vagy a méretlista) kezdődik a képernyő felső harmadában vagy
  // följebb (a), és a lap annak a tetejétől mennyivel állt lejjebb (o). Visszatéréskor ebből számolunk, amíg az a rész megvan: így akkor
  // is ugyanaz a tartalom áll a képernyőn, ha közben fölötte más lett a lap magassága (kevesebb sor a kosárban, új darab a listán).
  const mark = () => {
    const limit = header.getBoundingClientRect().bottom + window.innerHeight / 3;
    let hit = null;
    document.querySelectorAll('main section[id], #gyakori').forEach((el) => {
      if (!el.getClientRects().length) return;
      const top = el.getBoundingClientRect().top;
      if (top <= limit && (!hit || top >= hit.top)) hit = { el, top };
    });
    return hit;
  };
  // Az első szövegblokk, amelyik a fejléc vonala alatt kezdődik: ablakméret-váltáskor ez marad a helyén (a böngészők saját kiegyenlítése
  // is egy ilyen elemhez igazít). A képernyőhöz tapadó doboz (az összeállító és a kosár oldalsó oszlopa, a kapcsolat és a feldolgozás
  // oldalsó szövege) elemei nem jöhetnek szóba: azok a görgetéssel együtt járnak, hozzájuk igazítani nem lehet.
  const loose = (el) => {
    for (let a = el; a && a !== document.body; a = a.parentElement) if (/sticky|fixed/.test(getComputedStyle(a).position)) return false;
    return true;
  };
  const look = () => {
    const line = header.getBoundingClientRect().bottom;
    for (const el of document.querySelectorAll('main h1,main h2,main h3,main h4,main p,main li,main tr,main figure')) {
      const r = el.getBoundingClientRect();
      if (!r.height || r.top < line - 1 || r.top >= window.innerHeight || !loose(el)) continue;
      return { el, gap: r.top - line };
    }
    return null;
  };
  let seen = null; // a legutóbb látott első szövegblokk – a feljegyzés írásakor frissül
  const place = () => {
    const el = past.a && Number.isFinite(past.o) ? document.getElementById(past.a) : null;
    return el && el.getClientRects().length ? Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY + past.o)) : spot;
  };
  let away = restored; // a látogató már nem a címben álló horgonyra tart
  let stirred = false; // ezen a betöltésen belül a látogató már maga görgetett vagy kattintott
  let aimed = spot;    // a lap helye közvetlenül a legutóbbi igazításunk után
  let holding = true;  // az igazítás él (a sima görgetés bekapcsolásával végleg leáll)
  let watching = false; // a betöltés végéig a böngésző maga is görget (horgonyhoz igazít, helyet állít vissza): addig a görgetés nem a látogatóé
  const memo = {};
  let memoTimer = 0;
  let memoAt = -1e9; // az utolsó írás ideje
  const writeMemo = () => {
    clearTimeout(memoTimer);
    memoTimer = 0;
    memoAt = performance.now();
    seen = look();
    // amíg a korábbi helyet tartjuk (lásd keep), az marad feljegyezve: a betöltés közbeni, átmeneti hely nem írhatja felül
    if (spot === null || stirred) {
      const m = mark();
      memo.y = Math.round(window.scrollY);
      memo.a = m ? m.el.id : ''; // ha nincs ilyen rész (a lap teteje, azonosító nélküli szakaszok), marad a lap helye (y)
      memo.o = m ? Math.round(-m.top) : 0;
    }
    try {
      const now = history.state && typeof history.state === 'object' ? history.state : {};
      if (Object.keys(memo).some((k) => JSON.stringify(now[k]) !== JSON.stringify(memo[k]))) history.replaceState({ ...now, ...memo }, '');
    } catch { /* a böngésző nem engedi (például túl sűrű írás): marad a böngésző saját visszaállítása */ }
  };
  // Az írás ritkítva történik: csendes időszak után szinte azonnal, folyamatos görgetés vagy gépelés közben legfeljebb 400 ezredmásodpercenként,
  // és az utolsó változás után még egyszer – a böngészők a túl sűrű előzmény-írást letiltják (a legszigorúbb 30 másodperc alatt százat enged).
  // Újratöltéskor csak az számít, amit addig leírtunk: az oldal elhagyásakor írt bejegyzést a böngésző újratöltésnél nem őrzi meg.
  const later = () => { if (!memoTimer) memoTimer = setTimeout(writeMemo, Math.max(0, 400 - (performance.now() - memoAt))); };
  const remember = (key, value) => { memo[key] = value; later(); };
  // Az oldal elhagyásakor csak a még le nem írt változás kerül be: ha a lap egy ideje áll, a feljegyzés már pontos, és nem mérünk újra –
  // az elhagyás pillanatában az elrendezés már nem biztosan az, amit a látogató látott (a fejlesztői eszköz telefonos nézete ilyenkor
  // visszavált). Ami görgetés nélkül változtat a lapon (megérkező darabok és betűk, a kosár módosulása, ablakméret), az maga kér új írást.
  window.addEventListener('pagehide', () => { if (memoTimer) writeMemo(); });
  window.addEventListener('hashchange', later); // lapon belüli ugrás: az új előzmény-bejegyzés is megkapja a feljegyzést
  ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((ev) => window.addEventListener(ev, () => { away = true; stirred = true; }, { passive: true }));
  // A görgetősáv húzása nem ad egér- vagy billentyűeseményt: ha a lap nem ott áll, ahová legutóbb igazítottuk, a látogató maga görgetett.
  // (Nem az, ha csak a lap lett rövidebb, és ezért áll feljebb, a lap legalján.) Csak a betöltés után figyeljük: addig a böngésző maga is
  // újra meg újra görget, és az ő mozdítását nem szabad a látogatóénak nézni.
  let watchedAt = 0; // mikor ért véget a betöltés alatti igazítás
  window.addEventListener('scroll', () => {
    later();
    if (!watching || aimed === null || Math.abs(window.scrollY - aimed) <= 2) return;
    if (window.scrollY < aimed && window.scrollY >= doc.scrollHeight - window.innerHeight - 2) return;
    // A böngésző a saját visszaállítását megkésve, a betöltés után is elvégezheti (telefonon így tesz): az pontosan a régi helyre tesz.
    // Ha mi a tartalomhoz kötve máshová igazítottunk, ez nem a látogató görgetése – visszaigazítunk.
    if (spot !== null && !stirred && Math.abs(window.scrollY - spot) <= 1 && performance.now() - watchedAt < 3000 && keep()) return;
    away = true; stirred = true;
  }, { passive: true });
  // lapon belüli hivatkozásra kattintott: innentől annak a célja a mérvadó
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href*="#"]');
    if (a && a.hash.length > 1 && a.pathname === location.pathname && a.search === location.search) { away = false; aimed = null; }
  });
  const aim = () => {
    if (!holding || away || location.hash.length < 2) return false;
    let el = null;
    try { el = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch { /* hibás kódolású horgony: nincs teendő */ }
    if (!el) return false;
    el.scrollIntoView({ behavior: 'instant' });
    aimed = window.scrollY;
    return true;
  };
  // A lap a helyén marad: újratöltés és visszalépés után a feljegyzett helyen (amíg a látogató nem nyúl az oldalhoz), egyébként a címben
  // álló horgonynál. Ha a lap még rövidebb a kelleténél, addig megy, ameddig tud – és amint megnő, a helyére áll.
  const keep = () => {
    if (!holding) return false;
    if (spot === null || stirred) return aim();
    const want = place();
    if (Math.abs(window.scrollY - want) > 1) window.scrollTo({ top: want, behavior: 'instant' });
    aimed = window.scrollY;
    return true;
  };
  // Ablakméret-váltás, elforgatás: ugyanaz a szövegblokk marad ugyanott a fejléc alatt – a böngésző saját kiegyenlítése helyett, amely ki
  // van kapcsolva. Csak a szélesség változása számít (telefonon a címsor eltűnése a magasságot változtatja, a lapot nem); a lap legtetején
  // nincs mit igazítani; amíg a betöltés alatti igazítás él, azt a keep végzi.
  let wide = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === wide) return;
    wide = window.innerWidth;
    later();
    if (keep() || window.scrollY < 1 || !seen || !seen.el.isConnected) return;
    const r = seen.el.getBoundingClientRect();
    if (!r.height || !loose(seen.el)) { seen = look(); return; } // az új szélességnél nincs kint, vagy már a képernyőhöz tapad: innen újat keresünk
    const want = Math.max(0, Math.round(r.top + window.scrollY - header.getBoundingClientRect().bottom - seen.gap));
    if (Math.abs(window.scrollY - want) > 1) window.scrollTo({ top: want, behavior: 'instant' });
  });
  // Minden elrendezés-változás után (ha a lap magassága változik), még a kirajzolás előtt újra a helyére igazítunk – így a cél betöltés
  // közben sem áll máshol egyetlen képkockán sem, bármi változott is fölötte.
  const watcher = 'ResizeObserver' in window ? new ResizeObserver(() => { keep(); }) : null;
  if (watcher) watcher.observe(document.body);
  // Visszatérésnél akkor is, amikor ez a szkript végzett az oldal előkészítésével (szűrő, összeállító, rövidített lista: a lap ekkor kapja
  // meg a szkriptes alakját), és a betöltés végéig minden képkocka kirajzolása előtt: a böngésző a saját visszaállításával közben is
  // odébb teheti a lapot, és az a hely egyetlen képkockára se látsszon.
  if (spot !== null) {
    queueMicrotask(keep);
    const everyFrame = () => { if (watching || stirred) return; keep(); requestAnimationFrame(everyFrame); };
    requestAnimationFrame(everyFrame);
  }

  // Sima görgetés csak a látogató saját, lapon belüli ugrásainál van, és csak a végleges oldalon: ha a lap betöltődött, a betűk megjöttek,
  // és az élő darablista is megérkezett. Addig minden ugrás azonnali – a mozgásban lévő sima görgetésre a fenti igazítás rárakódna,
  // és a lap rossz helyen, akár a legalján állna meg. Ezért amint a sima görgetés bekapcsol, az igazítás végleg leáll.
  let acted = false; // a látogató már hozzányúlt az oldalhoz
  const pending = new Set(['load', 'fonts']); // ami még mozdíthat az elrendezésen
  if (document.getElementById('pieces-live')) pending.add('pieces');
  const smooth = () => {
    if (!acted || pending.size) return;
    if (watcher) watcher.disconnect();
    holding = false;
    doc.classList.add('is-smooth');
  };
  const done = (what) => { keep(); pending.delete(what); smooth(); later(); };
  ['pointerdown', 'keydown', 'touchstart', 'click'].forEach((ev) => window.addEventListener(ev, () => { acted = true; smooth(); }, { once: true, passive: true, capture: true }));
  // a betöltés után a böngésző még egyszer visszaállíthat egy helyet: azt a következő körben igazítjuk a sajátunkra, és onnantól figyeljük,
  // görget-e a látogató
  const loaded = () => { done('load'); setTimeout(() => { keep(); watching = true; watchedAt = performance.now(); later(); }, 0); };
  if (document.readyState === 'complete') loaded(); else window.addEventListener('load', loaded, { once: true });
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => done('fonts'), () => done('fonts'));

  // mobil menü
  const toggle = document.querySelector('.nav-toggle');
  const nav = document.getElementById('nav');
  const setNav = (open) => {
    nav.classList.toggle('is-open', open);
    header.classList.toggle('nav-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.firstElementChild.textContent = open ? toggle.dataset.close : toggle.dataset.open;
    document.body.style.overflow = open ? 'hidden' : '';
  };
  toggle.addEventListener('click', () => setNav(!nav.classList.contains('is-open')));
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) setNav(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setNav(false); });
  // ablakméret-váltás (pl. tablet elforgatása): amíg tart, a menü áttűnései ki vannak kapcsolva, különben a mobil menü sötét lapja
  // vagy a lenyíló almenü egy pillanatra felvillanna; ha közben asztali szélességre vált a lap, a nyitott mobil menü bezárul
  let resizeTimer = 0;
  const wideNav = matchMedia('(min-width:1021px)');
  window.addEventListener('resize', () => {
    doc.classList.add('is-resizing');
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => doc.classList.remove('is-resizing'), 250);
    if (wideNav.matches && nav.classList.contains('is-open')) setNav(false);
  });

  // megjelenés görgetésre (a hajtás feletti tartalom azonnal látszik)
  const reveals = document.querySelectorAll('.reveal');
  let watch = (el) => el.classList.add('is-in'); // a később beérkező elemekhez (élő darablista)
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
    }), { rootMargin: '0px 0px -8% 0px' });
    watch = (el) => io.observe(el);
    reveals.forEach((el) => io.observe(el));
    setTimeout(() => reveals.forEach((el) => { if (el.getBoundingClientRect().top < innerHeight) el.classList.add('is-in'); }), 600);
  } else reveals.forEach((el) => el.classList.add('is-in'));

  // futó fafaj-sor (Termékek oldal): a kártyák folyamatosan haladnak; megállnak, ha rámutatnak, billentyűzettel rálépnek vagy megfogják.
  // Húzható, a nyilakkal kártyánként léptethető, a gombbal megállítható. Csökkentett mozgásnál és JS nélkül kézzel görgethető sor marad.
  const strip = document.querySelector('[data-strip]');
  const stripTrack = strip && strip.querySelector('.strip-track');
  if (stripTrack && stripTrack.children.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const track = stripTrack;
    const head = document.querySelector('.strip-head');
    const ctrl = document.querySelector('[data-strip-ctrl]');
    const originals = [...track.children];
    const SPEED = 38; // képpont másodpercenként
    const holds = new Set(); // ami éppen megállítja a sort: rámutatás, fókusz, lenyomás, gomb, időzített szünet
    const timers = {};
    let setW = 1, inset = 0, lo = 0, x = 0, builtW = -1, last = 0, raf = 0, rt = 0, glide = null, drag = null;

    const hold = (key, ms) => { holds.add(key); clearTimeout(timers[key]); if (ms) timers[key] = setTimeout(() => holds.delete(key), ms); };
    const release = (key) => { clearTimeout(timers[key]); holds.delete(key); };
    // egy hely a sor egy készletnyi tartományába hozva – a látvány ettől nem változik, mert a kártyák készletenként ismétlődnek
    const wrap = (v) => lo + ((((v - lo) % setW) + setW) % setW);
    // billentyűzetről érkezett-e a fókusz (ahol a böngésző ezt nem tudja megmondani, annak vesszük)
    const byKeyboard = (el) => { try { return el.matches(':focus-visible'); } catch { return true; } };

    // a másolatok töltik ki a sort a végtelenítéshez: kattinthatók, de a felolvasó és a Tab csak az eredeti kártyákat látja
    const copy = (el) => {
      const c = el.cloneNode(true);
      c.removeAttribute('id'); c.dataset.clone = ''; c.setAttribute('aria-hidden', 'true');
      c.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
      c.querySelectorAll('a').forEach((a) => { a.tabIndex = -1; });
      return c;
    };
    const place = () => {
      const n = wrap(x);
      if (!glide && !(drag && drag.moved)) x = n;
      track.style.transform = `translate3d(${-n}px,0,0)`;
    };
    const later = () => { clearTimeout(rt); rt = setTimeout(build, 150); };
    const build = () => {
      if (strip.clientWidth === builtW) return;
      if (drag) { later(); return; } // húzás közben nem rendezzük át a sort
      const rel = (x - lo) / setW;
      builtW = strip.clientWidth;
      track.querySelectorAll('[data-clone]').forEach((n) => n.remove());
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      const end = originals[originals.length - 1];
      setW = Math.max(1, end.offsetLeft + end.offsetWidth - originals[0].offsetLeft + gap);
      // egy másolat a sor elé (a bal margót tölti ki), mögé annyi, amennyi a képernyő szélességéhez kell
      track.prepend(...originals.map(copy));
      for (let k = Math.ceil(builtW / setW); k > 0; k--) track.append(...originals.map(copy));
      inset = head ? Math.max(0, head.getBoundingClientRect().left - strip.getBoundingClientRect().left) : 0;
      lo = originals[0].offsetLeft - inset;
      glide = null; x = lo + rel * setW; place();
    };

    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(now - last, 60); last = now;
      if (glide) {
        const p = Math.min(1, Math.max(0, (now - glide.t0) / glide.dur));
        x = glide.from + (glide.to - glide.from) * (1 - (1 - p) ** 3);
        if (p === 1) glide = null;
      } else if (!holds.size) x += (SPEED * dt) / 1000;
      else return;
      place();
    };
    // csak akkor fut, amíg a sor a képernyőn van
    const run = (on) => {
      if (on && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
      else if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
    };

    strip.classList.add('is-live');
    build();
    if ('IntersectionObserver' in window) new IntersectionObserver((entries) => run(entries[entries.length - 1].isIntersecting), { rootMargin: '120px 0px' }).observe(strip);
    else run(true);
    if ('ResizeObserver' in window) new ResizeObserver(later).observe(strip);

    // megáll, amíg az egér a soron vagy a gombokon áll
    [strip, ctrl].filter(Boolean).forEach((el) => {
      el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hold('hover'); });
      el.addEventListener('pointerleave', () => release('hover'));
    });
    // … és amíg billentyűzettel a kártyákon jár a fókusz; az így elért kártya a látható részre kerül
    strip.addEventListener('focusin', (e) => {
      if (!byKeyboard(e.target)) return;
      hold('focus');
      const card = e.target.closest('.species');
      if (!card || 'clone' in card.dataset) return;
      const r = card.getBoundingClientRect();
      const s = strip.getBoundingClientRect();
      if (r.left < s.left || r.right > s.right) { glide = null; x = card.offsetLeft - inset; place(); }
    });
    strip.addEventListener('focusout', (e) => { if (!strip.contains(e.relatedTarget)) release('focus'); });

    // húzás egérrel vagy ujjal; a függőleges görgetés és a kétujjas nagyítás a böngészőé marad (touch-action)
    const drop = () => {
      if (!drag) return;
      const d = drag; drag = null;
      strip.classList.remove('is-dragging');
      if (d.moved && !d.touch) {
        // egérrel húzás után az elengedés ne számítson kattintásnak a kártya hivatkozásán
        const block = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
        strip.addEventListener('click', block, true);
        setTimeout(() => strip.removeEventListener('click', block, true), 0);
      }
      if (d.touch) hold('touch', 3500);
      release('press'); place();
    };
    strip.addEventListener('dragstart', (e) => e.preventDefault());
    strip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      drop(); // ha egy korábbi lenyomás elengedése elveszett volna
      const touch = e.pointerType !== 'mouse';
      drag = { id: e.pointerId, x0: e.clientX, from: x, moved: false, touch, slop: touch ? 12 : 6 };
      glide = null; hold('press');
    });
    window.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.touch && !e.buttons) { drop(); return; } // az egérgomb felengedése elveszett (helyi menü, ablakváltás)
      const dx = e.clientX - drag.x0;
      if (!drag.moved) {
        if (Math.abs(dx) < drag.slop) return;
        drag.moved = true;
        try { strip.setPointerCapture(e.pointerId); } catch { /* a mutató közben megszűnt: a húzás rögzítés nélkül megy tovább */ }
        strip.classList.add('is-dragging');
        const sel = window.getSelection && window.getSelection();
        if (sel) sel.removeAllRanges();
      }
      x = drag.from - dx; place();
    });
    const lift = (e) => { if (drag && e.pointerId === drag.id) drop(); };
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', lift);
    // csak a sor saját rögzítésének elvesztése zárja le a húzást: érintésnél a böngésző előbb a megérintett elemhez köti
    // az ujjat, és amikor a sor átveszi, annak az elemnek az (ide is felbuborékoló) eseménye nem jelenti a húzás végét
    strip.addEventListener('lostpointercapture', (e) => { if (e.target === strip) lift(e); });
    window.addEventListener('blur', drop);
    // érintőpadon a vízszintes görgetés a sort mozgatja
    strip.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault(); glide = null; x += e.deltaX; place(); hold('wheel', 1500);
    }, { passive: false });

    // nyilak: a következő / előző kártya kerül a sor elejére
    const step = (dir) => {
      // a kiindulás a készlet tartományába kerül (a látvány nem változik), így mindkét irányban mindig van hová lépni
      const from = glide ? glide.to : x;
      const d = wrap(from) - from;
      if (d) { x += d; if (glide) { glide.from += d; glide.to += d; } }
      const edge = from + d + inset;
      const lefts = [...track.children].map((c) => c.offsetLeft);
      const to = dir > 0 ? lefts.find((l) => l > edge + 2) : lefts.reverse().find((l) => l < edge - 2);
      if (to === undefined) return;
      glide = { from: x, to: to - inset, t0: performance.now(), dur: 420 };
      hold('step', 4000);
    };
    if (ctrl) {
      ctrl.hidden = false;
      ctrl.querySelector('[data-strip-prev]').addEventListener('click', () => step(-1));
      ctrl.querySelector('[data-strip-next]').addEventListener('click', () => step(1));
      const toggle = ctrl.querySelector('[data-strip-toggle]');
      toggle.addEventListener('click', () => {
        const stop = !holds.has('user');
        if (stop) hold('user'); else release('user');
        toggle.dataset.state = stop ? 'paused' : 'running';
        toggle.setAttribute('aria-label', stop ? toggle.dataset.play : toggle.dataset.pause);
      });
    }

    // hivatkozás egy fafajra (#oak, #beech …): a kártya a sor elejére áll, és a sor néhány másodpercig vár
    const jump = (hash) => {
      let id = '';
      try { id = decodeURIComponent((hash || '').slice(1)); } catch { /* hibás kódolású horgony: nincs teendő */ }
      const el = id && originals.find((o) => o.id === id);
      if (!el) return;
      glide = null; x = el.offsetLeft - inset; place(); hold('jump', 6000);
    };
    jump(location.hash);
    window.addEventListener('hashchange', () => jump(location.hash));
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href*="#"]');
      if (a && a.pathname === location.pathname) jump(a.hash);
    });
  }

  // fűrészáru-kereső: választógombok + szabad szavas keresés a táblázat sorain. Egy csoporton belül több gomb is bejelölhető
  // (bármelyik megfelel), a csoportok egymást szűkítik. Amelyik gomb a többi szűrő mellett egyetlen sort sem adna, az halvány
  // és nem választható; ha egy már bejelölt gomb a többi csoport miatt válik ilyenné (tölgy + akác mellé a műszárított:
  // műszárított akác nincs), az lekapcsol. Így üres keresőmező mellett gombokkal nem lehet üres listába jutni. A beírt
  // keresőszó viszont soha nem vesz le jelölést: ha a szó és a jelölések együtt semmit nem adnak, azt az üzenet mondja meg.
  const cat = document.getElementById('cat-filters');
  if (cat) {
    // ékezet, kis- és nagybetű nem számít, és az írásmód sem: „100x100”, „100 x 100”, „100*100” és „100 × 100”, illetve „27mm”,
    // „27 mm”, „27-es”, „27-esből” és „27er” ugyanaz (gépelés közben a félkész „100 x” is találat marad); a vessző, a pontosvessző
    // és a mondatvégi pont szóköznek számít („tölgy, 52.”), az aposztróf minden formája egyforma („l’air”)
    const norm = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
      .replace(/[’‘`´]/g, "'").replace(/[,;]|\.(?=\s|$)/g, ' ')
      .replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1×').replace(/(\d)\s*[x×*](?=\s|$)/g, '$1×').replace(/(\d)\s+(?=mm\b)/g, '$1')
      .replace(/(\d|\dmm)-[a-z]+/g, '$1').replace(/(\d)(?:es|as|os|er)\b/g, '$1');
    const rows = [...document.querySelectorAll('#cat-table tbody tr')];
    // a keresett szöveg a sor celláiból áll össze, oszloponként is (data-k: az oszlop kulcsa); a telefonos nézet kiegészítését
    // (.c-more) nem olvassuk bele, mert az a többi cella ismétlése a mezők nevével – különben a „hossz” szóra minden olyan sor
    // találat lenne, amelyiknek van megadott hossza
    const cellText = (td) => [...td.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains('c-more'))).map((n) => n.textContent).join('');
    rows.forEach((tr) => {
      tr._cols = {};
      [...tr.cells].forEach((td) => { if (td.dataset.k) tr._cols[td.dataset.k] = norm(cellText(td)); });
      tr._text = Object.values(tr._cols).join(' ');
    });
    const cols = rows.length ? Object.keys(rows[0]._cols) : [];
    const vals = {}; // oszloponként a különböző értékek
    cols.forEach((k) => { vals[k] = [...new Set(rows.map((tr) => tr._cols[k]))]; });
    // kötőszavak, amelyeket a kereső átlép („27 és 32”, „Eiche oder Robinie”)
    const STOP = new Set(['es', 'vagy', 'meg', 'und', 'oder', 'et', 'ou', 'si', 'sau', 'and', 'or']);
    // szó elején áll-e a keresett rész az értékben (előtte nincs betű vagy szám)
    const lead = (v, w) => {
      for (let i = v.indexOf(w); i !== -1; i = v.indexOf(w, i + 1)) if (i === 0 || !/[\p{L}\p{N}]/u.test(v[i - 1])) return true;
      return false;
    };
    // „27-52”: tól–ig – a közte lévő vastagságok is (a keresztmetszetek nem); ha nincs közte semmi, a két szám külön szó
    const span = (m, a, b) => {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const inside = (vals.size || []).filter((v) => /^\d+mm$/.test(v) && parseInt(v, 10) >= lo && parseInt(v, 10) <= hi);
      return inside.length ? inside.join(' ') : `${a} ${b}`;
    };
    const q = document.getElementById('c-q');
    const boxes = [...cat.querySelectorAll('input[type=checkbox]')];
    const keys = [...new Set(boxes.map((b) => b.name))];
    const count = document.getElementById('cat-count');
    const none = document.getElementById('cat-none');
    const reset = document.getElementById('cat-reset');
    const table = document.getElementById('cat-table');
    const more = document.getElementById('cat-more');
    const SHORT = 10; // szűrés nélkül ennyi sor látszik
    let showAll = false;
    // a találatszám a nyelv többesszám-szabálya szerint (franciául „1 article”, románul 20-tól „de”) – a build.mjs ugyanígy ír
    const plural = window.Intl && Intl.PluralRules ? new Intl.PluralRules(doc.lang || 'hu') : null;
    const countText = (n) => (count.dataset[plural ? plural.select(n) : 'other'] || count.dataset.other).replace('{n}', n);
    // a szűrés pillanatnyi állása: megfelel-e egy sor, és él-e még egy gomb (noSearch: a keresőszó figyelmen kívül marad)
    const state = (noSearch) => {
      const words = noSearch ? [] : [...new Set(norm(q.value).replace(/(\d+)(?:mm)?\s*[-–—]\s*(\d+)(?:mm)?(?![\d×])/g, span).split(/\s+/).filter(Boolean))];
      // A beírt szavak ugyanúgy működnek, mint a gombok: ami ugyanarra az oszlopra vonatkozik, abból bármelyik megfelel („27, 32”,
      // „tölgy akác”), a különböző oszlopok szavai egymást szűkítik („tölgy 52”). Egy oszlopon belül az az érték felel meg, amelyik
      // a legtöbb beírt szót tartalmazza: a „szélezetlen deszka” így csak a szélezetlent adja, nem minden deszkát. Amelyik szó több
      // oszlopra is illik (vagy egyikre sem), annak a sor szövegében kell szerepelnie – ilyen a gépelés közbeni, félkész szó is.
      const own = {};
      const free = [];
      words.forEach((w) => {
        if (STOP.has(w)) return;
        const at = cols.filter((k) => vals[k].some((v) => v.includes(w)));
        if (at.length === 1) (own[at[0]] = own[at[0]] || []).push(w);
        else free.push(w);
      });
      const fits = {};
      Object.keys(own).forEach((k) => {
        // egy szóra azok az értékek felelnek meg, amelyekben szó elején áll – ha ilyen nincs, azok, amelyekben bárhol:
        // a „besäumt” így a „Besäumte…” típust adja, és nem az „Unbesäumte…”-t is, az „52” az 52 mm-t, és nem a 152-t is
        const got = vals[k].map(() => []);
        own[k].forEach((w) => {
          const has = vals[k].map((v) => v.includes(w));
          const first = vals[k].map((v, n) => has[n] && lead(v, w));
          (first.some(Boolean) ? first : has).forEach((yes, n) => { if (yes) got[n].push(w); });
        });
        fits[k] = new Set(vals[k].filter((v, n) => got[n].length && !got.some((g) => g.length > got[n].length && got[n].every((w) => g.includes(w)))));
      });
      const found = (tr) => free.every((w) => tr._text.includes(w)) && Object.keys(fits).every((k) => fits[k].has(tr._cols[k]));
      const picked = {};
      keys.forEach((k) => { picked[k] = boxes.filter((b) => b.name === k && b.checked).map((b) => b.value); });
      // megfelel-e a sor a keresésnek és a csoportoknak (a `skip` csoportot nem nézzük: ez kell a gombok elérhetőségéhez)
      const hit = (tr, skip) => found(tr) && keys.every((k) => k === skip || !picked[k].length || picked[k].includes(tr.dataset[k]));
      // él a gomb, ha van sora úgy, hogy a többi csoport és a keresés is engedi
      const live = (b) => rows.some((tr) => tr.dataset[b.name] === b.value && hit(tr, b.name));
      return { words, hit, live };
    };
    // a bejelölt gombok közül lekapcsol, amelyiknek a többi csoport jelölései mellett nincs sora (addig ismételve, amíg akad
    // ilyen). A keresőszót itt nem nézzük: a gépelés nem vehet le jelölést.
    const prune = () => {
      const off = [];
      for (;;) {
        const { live } = state(true);
        const dead = boxes.filter((b) => b.checked && !live(b));
        if (!dead.length) return off;
        dead.forEach((b) => { b.checked = false; off.push(b.nextElementSibling.textContent.trim()); });
      }
    };
    const apply = () => {
      const { words, hit, live } = state();
      const filtering = words.length > 0 || boxes.some((b) => b.checked);
      const cut = !showAll && !filtering;
      let n = 0;
      rows.forEach((tr) => {
        const ok = hit(tr);
        if (ok) n++;
        tr.hidden = !ok;
        // a rövidített lista többi sora csak a képernyőn marad rejtve: nyomtatásban a teljes lista szerepel (site.css)
        tr.classList.toggle('is-cut', ok && cut && n > SHORT);
      });
      // a bejelölt gomb mindig levehető marad. Ami nem választható, az le van tiltva (a Tab átugorja) – kivéve azt, amelyiken
      // éppen a kijelölés áll: azt nem tiltjuk le, hogy a billentyűzettel haladó ne veszítse el a helyét, de ugyanúgy halvány,
      // és nem jelölhető be (aria-disabled); amint a kijelölés továbblép róla, rendesen letiltódik.
      boxes.forEach((b) => {
        const dead = !b.checked && !live(b);
        const held = dead && b === document.activeElement;
        b.disabled = dead && !held;
        if (held) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      });
      const text = countText(n);
      if (count.textContent !== text) count.textContent = text;
      none.hidden = n > 0;
      table.hidden = n === 0;
      reset.hidden = !filtering;
      more.hidden = !cut || n <= SHORT;
      remember('f', { q: q.value, on: boxes.filter((b) => b.checked).map((b) => `${b.name}:${b.value}`), all: showAll });
    };
    more.addEventListener('click', () => {
      showAll = true;
      apply();
      // a gomb eltűnik: a kijelölés az első most megjelent sorra kerül, hogy a billentyűzettel haladó ott folytassa
      const next = rows[SHORT] && rows[SHORT].querySelector('[data-pick]:not([hidden])');
      if (next) next.focus();
    });
    // ha egy jelölés magától került le, a képernyőn látszik – a felolvasóprogramnak külön sor mondja meg (a találatszám mellett)
    const note = document.getElementById('cat-note');
    const refresh = () => { const off = prune(); apply(); note.textContent = off.length ? note.dataset.tpl.replace('{x}', off.join(', ')) : ''; };
    // Újratöltés és visszalépés után a lista ugyanaz, mint amit a látogató otthagyott: a keresőszó, a jelölések és a teljes lista
    // kinyitása az előzmény-bejegyzésből áll vissza (a Chrome újratöltéskor kiüríti az űrlapmezőket, a kinyitást pedig egyik böngésző
    // sem őrzi meg) – különben a lap ugyanazon a helyen már más sorokat mutatna
    const was = past.f && typeof past.f === 'object' ? past.f : null;
    if (was) {
      if (typeof was.q === 'string') q.value = was.q;
      if (Array.isArray(was.on)) boxes.forEach((b) => { b.checked = was.on.includes(`${b.name}:${b.value}`); });
      showAll = was.all === true;
    }
    refresh();
    cat.hidden = false;
    q.addEventListener('input', () => { note.textContent = ''; apply(); });
    cat.addEventListener('change', (e) => { if (e.target.type === 'checkbox') refresh(); });
    // a halvány, de még kijelölt gomb nem jelölhető be; amikor a kijelölés továbblép róla, letiltódik
    cat.addEventListener('click', (e) => { if (e.target.getAttribute('aria-disabled') === 'true') e.preventDefault(); });
    cat.addEventListener('focusout', (e) => { if (e.target.getAttribute('aria-disabled') === 'true') apply(); });
    cat.addEventListener('submit', (e) => e.preventDefault());
    // a böngésző visszalépéskor vagy újratöltéskor visszaállíthatja a bejelöléseket: a lista ehhez igazodik (ha közben a
    // kínálat változott, és a visszaállított jelölések együtt már semmit nem adnának, a sor nélküli jelölés lekapcsol)
    window.addEventListener('pageshow', refresh);
    // törlés után a kijelölés a találatszámra kerül: ott marad, ahol a gomb állt (a lap nem ugrik el, a felolvasóprogram
    // bemondja az új darabszámot); a keresőmezőre azért nem, mert telefonon az felhozná a billentyűzetet
    reset.addEventListener('click', () => { cat.reset(); note.textContent = ''; apply(); count.focus(); });
  }

  // egyedi darab több fotóval: a kis képre kattintva az lesz a nagy kép
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.piece-thumbs button');
    if (!btn) return;
    const box = btn.parentElement;
    const main = box.closest('.piece').querySelector('figure img');
    const small = btn.querySelector('img');
    main.srcset = small.srcset;
    main.src = small.src;
    box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  });

  // Egyedi darab részletes nézete: a kártyára kattintva nagy fotó nyílik, amelyen az egér alatt felnagyít a kép
  // (érintőképernyőn koppintásra nagyít, húzással mozgatható). A cím közben a darabra mutat (#darab-KÓD), így a
  // hivatkozás elküldhető, a böngésző Vissza gombja pedig bezárja a nézetet.
  const PIECE = '#darab-';
  const hashPiece = () => {
    if (!location.hash.startsWith(PIECE)) return '';
    try { return decodeURIComponent(location.hash.slice(PIECE.length)); } catch { return ''; }
  };
  const canView = 'HTMLDialogElement' in window;
  let pview = null;    // a nézet az első megnyitáskor készül el
  let leaving = false; // bezárás után éppen visszalépünk az előzményekben
  const buildView = (sec) => {
    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const dlg = mk('dialog', 'pview');
    dlg.setAttribute('aria-labelledby', 'pview-title');
    const close = mk('button', 'pview-close', '\u00d7');
    close.type = 'button';
    close.setAttribute('aria-label', sec.dataset.close || '');
    const stage = mk('div', 'pview-stage');
    const big = mk('img');
    big.decoding = 'async';
    // amíg az új fotó töltődik, a nagy kép rejtve marad (különben az előző fotó látszana tovább), a helyén a kártya képe áll
    const reveal = () => { stage.style.backgroundImage = ''; big.style.visibility = ''; };
    big.addEventListener('load', reveal);
    big.addEventListener('error', reveal);
    stage.append(big);
    const thumbs = mk('div', 'pview-thumbs');
    const media = mk('div', 'pview-media');
    media.append(stage, mk('p', 'pview-hint', sec.dataset.zoomTap || ''), thumbs);
    const info = mk('div', 'pview-info');
    const inner = mk('div', 'pview-in');
    inner.append(close, media, info);
    dlg.append(inner);
    document.body.append(dlg);

    // nagyítás: a kép a mutató alatti pont körül nő meg, így a mutató mindig azt a részt mutatja, ami alatta van
    const Z = 2.2;
    stage.style.setProperty('--z', Z);
    let ox = 0.5;
    let oy = 0.5;
    const clamp = (v) => Math.min(1, Math.max(0, v));
    const aim = (x, y) => { ox = clamp(x); oy = clamp(y); big.style.transformOrigin = `${ox * 100}% ${oy * 100}%`; };
    const at = (e) => { const r = stage.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    const zoomed = () => stage.classList.contains('is-zoom');
    const zoom = (on) => stage.classList.toggle('is-zoom', on);
    // egér: megnyitás után előbb az egész fotó látszik, a nagyítás az első határozott mozdulatra indul
    let armed = false;
    let rest = null;
    const calm = () => { zoom(false); armed = false; rest = null; };
    stage.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { zoom(false); armed = true; } });
    // érintés: koppintásra nagyít vagy visszaáll, nagyítva az ujjal húzható
    let drag = null;
    stage.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, moved: false };
      if (zoomed()) { try { stage.setPointerCapture(e.pointerId); } catch { /* a mutató már nincs meg */ } }
    });
    stage.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        if (!armed) {
          if (!rest) rest = [e.clientX, e.clientY];
          if (Math.hypot(e.clientX - rest[0], e.clientY - rest[1]) < 12) return;
          armed = true;
        }
        aim(...at(e));
        zoom(true);
        return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
      drag.moved = true;
      if (zoomed()) {
        const r = stage.getBoundingClientRect();
        aim(ox - (e.clientX - drag.px) / (r.width * (Z - 1)), oy - (e.clientY - drag.py) / (r.height * (Z - 1)));
      }
      drag.px = e.clientX; drag.py = e.clientY;
    });
    stage.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse' || !drag || drag.id !== e.pointerId) return;
      const tap = !drag.moved;
      drag = null;
      if (!tap) return;
      if (zoomed()) zoom(false);
      else { aim(...at(e)); zoom(true); }
    });
    stage.addEventListener('pointercancel', () => { drag = null; });

    let shots = [];
    let cur = 0;
    const show = (n) => {
      cur = (n + shots.length) % shots.length;
      const s = shots[cur];
      calm();
      // a részletes nézetbe mindig a legnagyobb változat töltődik be, hogy nagyítva is éles legyen
      const set = s.getAttribute('srcset') || '';
      if (big.getAttribute('src') !== s.src || (big.getAttribute('srcset') || '') !== set) {
        // amíg a nagy változat töltődik, a kártyán már betöltött kép látszik a helyén (nagyítani a kész kép fog)
        stage.style.backgroundImage = s.complete && s.naturalWidth && s.currentSrc ? `url(${JSON.stringify(s.currentSrc)})` : '';
        big.style.visibility = 'hidden';
        big.removeAttribute('srcset');
        if (set) { big.sizes = '(min-width: 900px) 1600px, 200vw'; big.srcset = set; }
        else big.removeAttribute('sizes');
        big.src = s.src;
      }
      thumbs.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-pressed', String(k === cur)));
    };
    const fill = (li) => {
      const title = li.querySelector('h3').textContent;
      const small = [...li.querySelectorAll('.piece-thumbs img')];
      shots = small.length ? small : [li.querySelector('figure img')];
      big.alt = title;
      thumbs.replaceChildren(...(shots.length < 2 ? [] : shots.map((s, k) => {
        const b = mk('button');
        b.type = 'button';
        b.setAttribute('aria-label', `${title} – ${k + 1}. ${sec.dataset.photo || ''}`);
        const im = mk('img');
        im.alt = '';
        if (s.getAttribute('srcset')) { im.sizes = '90px'; im.srcset = s.getAttribute('srcset'); }
        im.src = s.src;
        b.append(im);
        b.addEventListener('click', () => show(k));
        return b;
      })));
      thumbs.hidden = shots.length < 2;
      // azzal a fotóval nyílik, amelyik a kártyán éppen ki van választva
      show(Math.max(0, [...li.querySelectorAll('.piece-thumbs button')].findIndex((b) => b.getAttribute('aria-pressed') === 'true')));
      const h = mk('h2', '', title);
      h.id = 'pview-title';
      // a szöveges rész a kártya sorai – és ugyanaz az „Érdekel” gomb, amelyet a kosár kezelője tart karban
      info.replaceChildren(h, ...[...li.querySelectorAll('.piece-meta, .piece-note, .piece-buy, [data-unique]')].map((n) => n.cloneNode(true)));
      info.dataset.sp = li.dataset.sp || '';
      info.dataset.status = li.dataset.status || '';
    };

    close.addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // kattintás a sötét háttérre
    dlg.addEventListener('keydown', (e) => {
      if (shots.length < 2 || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') show(cur + 1);
      else if (e.key === 'ArrowLeft') show(cur - 1);
    });
    dlg.addEventListener('close', () => {
      calm();
      if (!hashPiece()) return;
      // a cím még a darabra mutat: ha ezen az oldalon nyitották meg, egyet visszalépünk, különben csak levesszük a címről
      if (history.state && history.state.piece) { leaving = true; history.back(); }
      else { history.replaceState(null, '', location.pathname + location.search); later(); }
    });
    return { dlg, fill };
  };
  const openPiece = (li, clicked) => {
    if (!pview) pview = buildView(li.closest('section'));
    pview.fill(li);
    if (pview.dlg.open) return;
    // hivatkozással érkezett: a háttérben a darabhoz visszük az oldalt, hogy bezárás után ott legyen
    if (!clicked) li.scrollIntoView({ block: 'center', behavior: 'instant' });
    pview.dlg.showModal();
  };
  let settled = false; // a darabok listája végleges: a kész oldalon azonnal, élő módban a lekérés után
  const syncPiece = () => {
    if (!canView || leaving) return;
    const code = hashPiece();
    const list = document.querySelector('.pieces:not(.pieces-teaser)');
    const li = code && list && [...list.querySelectorAll('.piece')].find((p) => p.dataset.code === code);
    if (li) openPiece(li, false);
    else if (pview && pview.dlg.open) pview.dlg.close();
    else if (code && list && settled) {
      // a hivatkozott darab már nincs a listán (elkelt vagy levették): a cím innentől a darabok szakaszára mutat, és oda visszük az oldalt
      // (így a szakasz a betöltés végéig a helyén is marad, ugyanúgy, mint bármelyik horgonnyal érkezőnél)
      const sec = list.closest('section');
      history.replaceState(null, '', `${location.pathname}${location.search}${sec.id ? `#${sec.id}` : ''}`);
      later();
      if (!aim()) sec.scrollIntoView({ behavior: 'instant' });
    }
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a.piece-open, a.piece-shot');
    if (!a || !canView || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const li = a.closest('.piece');
    if (!li || !li.dataset.code || li.closest('.pieces-teaser')) return; // a főoldali ízelítő a Termékek oldalra visz
    e.preventDefault();
    const hash = PIECE + encodeURIComponent(li.dataset.code);
    if (location.hash !== hash) { history.pushState({ piece: true }, '', hash); later(); }
    openPiece(li, true);
  });
  window.addEventListener('popstate', () => { leaving = false; syncPiece(); });
  window.addEventListener('hashchange', () => { leaving = false; syncPiece(); });

  // az egyedi darabok „Érdekel” gombjait a kosár kezelője élesíti (lent); a darabok később is érkezhetnek
  let syncUnique = () => {};
  // ugyanígy a darabok fafaj-szűrőjét; újratöltés és visszalépés után az a fafaj marad kiválasztva, amelyiket a látogató otthagyta
  let showSpecies = () => {};
  const backToSpecies = (pf) => {
    const f = typeof past.pf === 'string' && past.pf ? [...pf.querySelectorAll('button')].find((x) => x.dataset.f === past.pf) : null;
    if (f) showSpecies(f);
  };

  // fejléc: kosár-számláló, ha van már tétel a kosárban
  const navList = document.getElementById('nav-list');
  const updateNavList = () => {
    let n = 0;
    try { n = (JSON.parse(localStorage.getItem('oakline-list')) || []).length; } catch { /* nincs tároló */ }
    navList.hidden = !n;
    navList.querySelector('span').textContent = n;
  };
  updateNavList();
  window.addEventListener('pageshow', (e) => { if (e.persisted) updateNavList(); });

  // nyelvajánló: ha a böngésző nyelve másik elérhető nyelv, egyszer felkínáljuk
  const offer = document.getElementById('lang-offer');
  try {
    const offers = JSON.parse(offer.dataset.offers);
    const want = (navigator.languages || [navigator.language]).map((l) => l.slice(0, 2).toLowerCase())[0];
    if (offers[want] && !sessionStorage.getItem('oakline-lang')) {
      offer.querySelector('.lang-offer-code').textContent = want.toUpperCase();
      offer.querySelector('p').textContent = offers[want].t;
      const go = offer.querySelector('a');
      go.textContent = offers[want].g; go.href = offers[want].h; go.lang = want;
      const close = offer.querySelector('button');
      close.setAttribute('aria-label', offers[want].c);
      offer.lang = want;
      offer.hidden = false;
      // kis késleltetéssel úszik be, hogy ne az oldal betöltésével egyszerre villanjon fel
      setTimeout(() => offer.classList.add('is-in'), 700);
      const dismiss = () => {
        sessionStorage.setItem('oakline-lang', '1');
        offer.classList.remove('is-in');
        setTimeout(() => { offer.hidden = true; }, 450);
      };
      close.addEventListener('click', dismiss);
      go.addEventListener('click', () => sessionStorage.setItem('oakline-lang', '1'));
      document.querySelectorAll('.langs a').forEach((a) => a.addEventListener('click', () => sessionStorage.setItem('oakline-lang', '1')));
    }
  } catch { /* a sáv nélkül is működik az oldal */ }

  // kosár: a böngészőben tárolt lista (gyakori vagy egyedi méretű tételek, egyedi darabok)
  let list = null;
  const dataEl = document.getElementById('ml-data');
  if (dataEl) {
    const D = JSON.parse(dataEl.textContent);
    const KEY = 'oakline-list';
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
    const save = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* privát mód */ } updateNavList(); };
    // a vevő saját megjegyzése a tételhez: egy sor, vezérlőjelek nélkül (a rendelés szövegébe is bekerül)
    const memoOf = (v) => (typeof v === 'string' ? [...v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim()].slice(0, 80).join('').trim() : '');
    // A tételek szöveges leírása egy nyelv szótárával. A képernyőn az oldal nyelvén áll (D); a cégnek menő levélben
    // az oldal alapnyelvén (D.owner – csak idegen nyelvű űrlapos oldalon van).
    const wording = (W, lang) => {
      const num = (n, d = 2) => new Intl.NumberFormat(lang, { maximumFractionDigits: d }).format(n);
      // változó szélességnél a szélesség helyén a jelölés áll: „52 mm × változó szélesség × 3000 mm”
      const dims = (i) => (i.wvar
        ? [i.t ? `${i.t} mm` : '', W.s.varWidthTag, i.l ? `${i.l} mm` : ''].filter(Boolean).join(' × ')
        : `${[i.t, i.w, i.l].filter(Boolean).join(' × ')} mm`);
      const describeTimber = (i) => [
        W.species[i.species], W.types[i.type],
        i.mode === 'custom' ? dims(i) : `${i.size} mm`,
        i.mode === 'custom' ? null : W.dryings[i.drying],
        i.planed ? W.s.planedTag : null,
      ].filter(Boolean).join(', ');
      const describe = (i) => (i.mode === 'unique'
        ? `${W.s.uniqueLabel} ${i.id}: ${[W.species[i.species], W.kinds[i.kind], i.size].filter(Boolean).join(', ')}`
        : describeTimber(i));
      const units = { m3: W.s.unitM3, m2: 'm²', pcs: W.s.unitPcs };
      const qty = (i) => `${num(i.qty)} ${units[i.unit]}`;
      // ugyanez részekre bontva a Kosár oldal tételsorához: a cím, alatta a jellemzők, külön sorban a kért megmunkálás
      const facts = (i) => (i.mode === 'unique'
        ? { title: `${W.s.uniqueLabel} ${i.id}`, meta: [W.species[i.species], W.kinds[i.kind], i.size], extra: '' }
        : { title: W.species[i.species], meta: [W.types[i.type], i.mode === 'custom' ? dims(i) : `${i.size} mm`, i.mode === 'custom' ? null : W.dryings[i.drying]], extra: i.planed ? W.s.planedTag : '' });
      const line = (i) => `${describe(i)} – ${qty(i)}${i.mode === 'custom' ? ` (${W.s.customBadge})` : ''}${memoOf(i.memo) ? ` – ${W.s.memoLabel}: ${memoOf(i.memo)}` : ''}`;
      return { num, describe, units, qty, line, facts };
    };
    const { num, describe, units, qty, line, facts } = wording(D, doc.lang);
    const ownerLine = D.owner ? wording(D.owner, D.owner.lang).line : line;
    // köbméter: m³ közvetlenül; m² × vastagság; darab × egyedi méret. Ami nem számolható, null.
    const volume = (i) => {
      if (i.unit === 'm3') return i.qty;
      const thick = i.mode === 'custom' ? i.t : (/^\d+$/.test(i.size) ? Number(i.size) : 0);
      if (i.unit === 'm2') return thick ? i.qty * thick / 1000 : null;
      return i.mode === 'custom' && i.t && i.w && i.l ? (i.t * i.w * i.l / 1e9) * i.qty : null;
    };
    list = {
      lines: () => load().map(line),
      ownerLines: () => load().map(ownerLine), // ugyanaz az oldal alapnyelvén: a cégnek menő levélbe
      clear: () => { save([]); render(); },
    };

    // A kosár doboza: a Termékek oldalon az összeállító alatt áll tömör táblázatként; a Kosár oldalon képes tételsorok
    // állnak benne átírható mennyiséggel, az összesítés pedig a rendelés űrlapja fölé kerül.
    const box = document.getElementById('mylist');
    const b = document.getElementById('builder');
    const side = document.getElementById('cart-side');
    const next = document.getElementById('cart-next');
    const rich = box && box.querySelector('.cart-items');
    const status = b && b.querySelector('.form-status');
    const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const totals = (items) => {
      const m3 = items.reduce((s, i) => s + (volume(i) ?? 0), 0);
      const rest = (u) => items.reduce((s, i) => s + (volume(i) === null && i.unit === u ? i.qty : 0), 0);
      const sum = [m3 ? `${num(m3)} m³` : '', ...['m2', 'pcs'].map((u) => (rest(u) ? `${num(rest(u))} ${units[u]}` : ''))].filter(Boolean).join(' + ');
      const truck = D.truck && m3 ? D.s.truckHint.replace('{n}', num(m3 / D.truck, 1)) : '';
      if (rich) {
        document.querySelector('.mylist-total').textContent = sum;
        document.getElementById('cart-count').textContent = String(items.length);
        document.getElementById('cart-truck').textContent = truck;
      } else box.querySelector('.mylist-total').textContent = items.length ? `${D.s.total}: ${sum}${truck ? ` – ${truck}` : ''}` : '';
    };
    // törlés után a fókusz a helyére lépő tétel gombjára kerül, hogy billentyűzettel se vesszen el
    const removeAt = (idx) => {
      const l = load(); l.splice(idx, 1); save(l); render();
      const btns = box.querySelectorAll('.cat-pick');
      const to = btns[Math.min(idx, btns.length - 1)] || box.querySelector('.mylist-empty-cta a');
      if (to) to.focus();
    };
    const removeBtn = (idx, title) => {
      const rm = mk('button', 'cat-pick', D.s.remove);
      rm.type = 'button';
      if (title) rm.setAttribute('aria-label', `${D.s.remove}: ${title}`);
      rm.addEventListener('click', () => removeAt(idx));
      return rm;
    };
    const tableRow = (i, idx) => {
      const tr = document.createElement('tr');
      const name = mk('td', '', describe(i));
      if (i.mode === 'custom') name.append(mk('span', 'custom-badge', D.s.customBadge));
      if (memoOf(i.memo)) name.append(mk('span', 'item-memo', memoOf(i.memo)));
      const act = mk('td', 'cat-act');
      act.append(removeBtn(idx));
      tr.append(name, mk('td', '', qty(i)), act);
      return tr;
    };
    // mennyiség a kosárban: tizedesvesszővel és ponttal is beírható; darabnál egész szám. Ami nem értelmes szám, 0.
    // Két tizedesig tartjuk, mert a rendelés szövege és az összesítés is ennyit ír ki – a mezőben ugyanaz álljon, ami elmegy.
    const sep = num(1.5).charAt(1) || ',';
    const shown = (n) => String(Math.round(n * 100) / 100).replace('.', sep);
    const parseQty = (v, unit) => {
      let t = String(v).replace(/\s/g, '');
      // ha pont és vessző is van benne, az utolsó a tizedesjel, a másik ezres tagolás: „1.234,5” = 1234,5
      const c = t.lastIndexOf(','), d = t.lastIndexOf('.');
      t = c >= 0 && d >= 0 ? (c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')) : t.replace(',', '.');
      const n = Number(t);
      if (!Number.isFinite(n) || n <= 0) return 0;
      return unit === 'pcs' ? Math.max(1, Math.round(n)) : Math.round(n * 100) / 100;
    };
    // a tétel képe: egyedi darabnál a saját fotója (ha a kosárba tételkor megvolt), különben a fafaj képe
    const thumbOf = (i) => (i.mode === 'unique' && typeof i.img === 'string' && /^https?:\/\//.test(i.img) ? i.img : '') || (D.img && D.img[i.species]) || '';
    const cartRow = (i, idx) => {
      const f = facts(i);
      const li = mk('li', 'cart-item');
      const fig = mk('figure', 'cart-thumb');
      const src = thumbOf(i);
      if (src) {
        const im = mk('img');
        im.alt = ''; im.loading = 'lazy'; im.decoding = 'async'; im.width = 224; im.height = 224;
        const fallback = D.img && D.img[i.species];
        if (fallback && fallback !== src) im.addEventListener('error', () => { im.src = fallback; }, { once: true });
        im.src = src;
        fig.append(im);
      }
      const main = mk('div', 'cart-item-main');
      // az elválasztó pont és a „mm” elé nem törhető szóköz kerül: sor ne kezdődjön ponttal, a szám ne váljon el a mértékegységtől
      main.append(mk('p', 'cart-item-title', f.title), mk('p', 'cart-item-meta', f.meta.filter(Boolean).join('\u00a0· ').replace(/(\d) mm/g, '$1\u00a0mm')));
      if (f.extra) main.append(mk('p', 'cart-item-extra', f.extra));
      if (i.mode === 'custom') main.append(mk('p', 'custom-badge', D.s.customBadge));
      if (memoOf(i.memo)) main.append(mk('p', 'item-memo', `${D.s.memoLabel}: ${memoOf(i.memo)}`));
      const cell = mk('div', 'cart-item-side');
      const q = mk('div', 'cart-item-qty');
      const vol = mk('small', 'cart-item-vol');
      // m²-ben vagy darabra kért tételnél a köbméter is látszik, ha kiszámolható
      const showVol = (it) => { const v = it.unit === 'm3' ? null : volume(it); vol.textContent = v ? `≈ ${num(v)} m³` : ''; };
      if (i.mode === 'unique') q.append(mk('span', 'cart-item-fixed', qty(i)));
      else {
        const inp = mk('input');
        inp.type = 'text'; inp.inputMode = 'decimal'; inp.autocomplete = 'off';
        inp.setAttribute('aria-label', `${D.s.quantity}: ${f.title} (${units[i.unit]})`);
        inp.value = shown(i.qty);
        inp.addEventListener('change', () => {
          const l = load();
          const v = l[idx] ? parseQty(inp.value, l[idx].unit) : 0;
          if (!v) { inp.value = shown(l[idx] ? l[idx].qty : i.qty); return; } // értelmetlen érték: marad az előző
          l[idx].qty = v; save(l);
          inp.value = shown(v);
          showVol(l[idx]); totals(l);
        });
        q.append(inp, mk('span', 'cart-item-unit', units[i.unit]));
      }
      showVol(i);
      cell.append(q, vol, removeBtn(idx, f.title));
      li.append(fig, main, cell);
      return li;
    };
    const render = () => {
      if (!box) return;
      const items = load();
      if (status && status.classList.contains('is-ok')) status.textContent = ''; // a kosár változott: a korábbi „kosárba került” már nem érvényes
      if (rich) rich.replaceChildren(...items.map(cartRow));
      else box.querySelector('tbody').replaceChildren(...items.map(tableRow));
      totals(items);
      box.querySelectorAll('.mylist-empty').forEach((n) => { n.hidden = items.length > 0; });
      (rich || box.querySelector('.mylist-table')).hidden = !items.length;
      box.querySelector('.mylist-foot').hidden = !items.length;
      if (side) side.hidden = !items.length; // üres kosárral nincs mit megrendelni
      if (next) next.hidden = !items.length;
      if (rich) box.closest('.cart').classList.toggle('is-empty', !items.length); // üres kosárnál a „nézze át a tételeket” bevezető nem látszik
      syncUnique();
    };
    if (box) {
      document.getElementById('mylist-clear').addEventListener('click', () => { save([]); render(); });
      document.getElementById('mylist-print').addEventListener('click', () => { doc.classList.add('print-list'); window.print(); });
      window.addEventListener('afterprint', () => doc.classList.remove('print-list'));
    }

    if (b) {
      const stdBox = b.querySelector('.b-std');
      const customBox = b.querySelector('.b-custom');
      const stdRadio = b.querySelector('[name=mode][value=std]');

      const fillSizes = () => {
        const sizes = D.items.filter((i) => i.species === b.species.value && i.type === b.type.value);
        b.size.replaceChildren(...sizes.map((i) => new Option(`${i.size} mm – ${D.dryings[i.drying]}`, `${i.size}|${i.drying}`)));
        stdRadio.disabled = !sizes.length;
        if (!sizes.length) b.mode.value = 'custom';
        // gerendánál nincs vastagság, a m² nem értelmezhető
        const m2 = b.unit.querySelector('[value=m2]');
        m2.disabled = b.type.value === 'beam';
        if (m2.disabled && b.unit.value === 'm2') b.unit.value = 'm3';
        // gerendának keresztmetszete van, változó szélességben nem kérhető
        b.wvar.disabled = b.type.value === 'beam';
        if (b.wvar.disabled) b.wvar.checked = false;
        toggle();
      };
      const wvarHint = document.getElementById('b-wvar-hint');
      const toggle = () => {
        const custom = b.mode.value === 'custom';
        stdBox.hidden = custom;
        customBox.hidden = !custom;
        // változó szélesség: a szélesség mezője kiesik, a deszkák vegyes szélességben adják ki a kért mennyiséget
        b.w.disabled = b.wvar.checked;
        if (b.wvar.checked) b.w.value = '';
        wvarHint.hidden = !b.wvar.checked;
      };

      b.species.addEventListener('change', fillSizes);
      b.type.addEventListener('change', fillSizes);
      b.querySelectorAll('[name=mode]').forEach((r) => r.addEventListener('change', toggle));
      b.wvar.addEventListener('change', () => {
        // vegyes szélességű deszkát területre szokás kérni: a mértékegység m²-re vált (utána átállítható) –
        // de csak ha még nincs beírt mennyiség, hogy egy már megadott szám mértékegysége ne változzon meg észrevétlenül
        if (b.wvar.checked && !b.qty.value && !b.unit.querySelector('[value=m2]').disabled) b.unit.value = 'm2';
        toggle();
      });
      // a „kosárba került” visszajelzés a következő módosításig marad kint
      b.addEventListener('input', () => { if (status.classList.contains('is-ok')) status.textContent = ''; });
      b.addEventListener('submit', (e) => {
        e.preventDefault();
        const custom = b.mode.value === 'custom';
        const n = (el) => Math.max(0, Number(el.value) || 0);
        const item = { species: b.species.value, type: b.type.value, mode: custom ? 'custom' : 'std', qty: n(b.qty), unit: b.unit.value };
        if (custom) {
          Object.assign(item, { t: n(b.t), w: b.wvar.checked ? 0 : n(b.w), l: n(b.l) });
          if (b.wvar.checked) item.wvar = true;
        } else { const [size, drying] = b.size.value.split('|'); Object.assign(item, { size, drying }); }
        if (b.planed.checked) item.planed = true;
        if (memoOf(b.memo.value)) item.memo = memoOf(b.memo.value);
        if (!item.qty || (custom ? !item.t : !item.size)) {
          status.textContent = D.s.invalid; status.className = 'form-status is-error';
          (custom && !item.t ? b.t : b.qty).focus();
          return;
        }
        save([...load(), item]);
        // a gyalulás és a megjegyzés egy tételre szól: a következő tétel tiszta lappal indul
        b.qty.value = ''; b.memo.value = ''; b.planed.checked = false;
        render();
        status.textContent = D.s.added; status.className = 'form-status is-ok';
      });
      // „Gyakori méretek” link a terméknél: a fafaj előre kiválasztva
      // (a futó fafaj-sor másolt kártyáin is működnie kell, ezért a figyelés a dokumentumon ül)
      document.addEventListener('click', (e) => {
        const a = e.target.closest && e.target.closest('a[data-species]');
        if (!a) return;
        b.species.value = a.dataset.species; b.mode.value = 'std'; fillSizes();
      });
      // egyedi darabok: egy kattintással a kosárba; ami már benne van, azt jelezzük
      syncUnique = () => {
        const ids = new Set(load().filter((i) => i.mode === 'unique').map((i) => i.id));
        document.querySelectorAll('[data-unique]').forEach((btn) => {
          const on = ids.has(btn.dataset.unique);
          btn.classList.toggle('is-on', on);
          // ami a kosárban van, azt ugyanezzel a gombbal ki is lehet venni
          if (on) btn.replaceChildren(btn.dataset.added, Object.assign(document.createElement('span'), { className: 'piece-undo', textContent: btn.dataset.remove }));
          else btn.textContent = btn.dataset.add;
          btn.hidden = false;
        });
      };
      document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-unique]');
        if (!btn) return;
        const id = btn.dataset.unique;
        const items = load();
        const li = btn.closest('[data-sp]'); // a kártya, vagy a részletes nézet szöveges része
        if (!li) return;
        if (items.some((i) => i.mode === 'unique' && i.id === id)) save(items.filter((i) => !(i.mode === 'unique' && i.id === id)));
        else {
          // a darab fotója is megy a tétellel (a kis változat), hogy a Kosár oldalon a saját képe álljon mellette
          const card = [...document.querySelectorAll('.piece')].find((p) => p.dataset.code === id);
          const shot = card && card.querySelector('.piece-shot img');
          let pic = '';
          try { if (shot) pic = new URL((shot.getAttribute('srcset') || '').split(',')[0].trim().split(/\s+/)[0] || shot.getAttribute('src'), location.href).href; } catch { /* kép nélkül is kosárba kerül */ }
          save([...items, { mode: 'unique', id, species: li.dataset.sp, kind: btn.dataset.kind, size: btn.dataset.size, qty: 1, unit: 'pcs', ...(pic ? { img: pic } : {}) }]);
        }
        render();
      });
      const pf = document.getElementById('piece-filter');
      if (pf) {
        pf.hidden = !pf.children.length; // élő listánál a szűrő a darabokkal együtt érkezik
        showSpecies = (f) => {
          pf.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === f)));
          document.querySelectorAll('.piece').forEach((p) => { p.hidden = !!f.dataset.f && p.dataset.sp !== f.dataset.f; p.classList.add('is-in'); });
          remember('pf', f.dataset.f || '');
        };
        pf.addEventListener('click', (e) => { const f = e.target.closest('button'); if (f) showSpecies(f); });
        backToSpecies(pf); // a kész oldalba épített lista szűrői már megvannak
      }
      // a „Kiválasztom” gombok szkript nélkül nem működnének, ezért rejtve készülnek – itt kerülnek elő
      document.querySelectorAll('[data-pick]').forEach((btn) => { btn.hidden = false; });
      document.querySelectorAll('[data-pick]').forEach((btn) => btn.addEventListener('click', () => {
        const d = btn.closest('tr').dataset;
        b.species.value = d.species; b.type.value = d.type;
        b.mode.value = 'std';
        fillSizes();
        b.size.value = `${d.size}|${d.drying}`;
        status.textContent = '';
        // széles képernyőn az összeállító a táblázat mellett áll: csak akkor görgetünk, ha nem látszik egészben
        const r = b.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight) b.scrollIntoView({ block: 'nearest' });
        b.qty.focus({ preventScroll: true });
      }));
      b.hidden = false;
      fillSizes();
    }
    if (box) {
      box.hidden = false; render();
      // a kosár máshol is változhat (másik lap, vagy visszalépés egy korábban megnyitott oldalra): a lista mindig a tárolt állapotot mutassa,
      // különben a „Törlés” más tételt venne le, mint amelyik mellett áll, és más menne el rendelésként, mint ami látszik.
      // Keskenyebb képernyőn a kosár a méretlista fölött áll: aki már alatta jár, annál a lista hosszának változása nem mozdíthatja el,
      // amit éppen néz (a böngésző saját kiegyenlítése ki van kapcsolva) – a doboz aljának elmozdulásával visszagörgetünk.
      const redraw = () => {
        const before = box.getBoundingClientRect().bottom;
        render();
        const moved = box.getBoundingClientRect().bottom - before;
        if (before < 200 && Math.abs(moved) > 1) window.scrollBy({ top: moved, behavior: 'instant' });
        later();
      };
      window.addEventListener('pageshow', (e) => { if (e.persisted) redraw(); });
      window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { updateNavList(); redraw(); } });
    }
  }

  // a kész oldalba épített darabok már megvannak: ha a cím egy darabra mutat (#darab-KÓD), megnyitjuk
  settled = !document.getElementById('pieces-live');
  syncPiece();

  // Egyedi darabok élőben: ha a kezelő be van kapcsolva, a darabokat a böngésző kéri le – ami ott mentve van, itt azonnal látszik.
  // Minden érték szövegként kerül az oldalra (textContent), a lekért adatból HTML nem lesz.
  const liveBox = document.getElementById('pieces-live');
  if (liveBox) {
    const P = JSON.parse(document.getElementById('pieces-data').textContent);
    const section = liveBox.closest('section');
    const limit = Number(section.dataset.limit) || 0;
    const state = document.getElementById('pieces-state');
    const pf = document.getElementById('piece-filter');
    const lang = doc.lang;
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    // a lekért szövegből kiszűrjük a sortörést és a vezérlőjeleket: ezek az értékek az ajánlatkérő levélbe is bekerülnek
    const str = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim() : '');
    const url = (path) => `${P.api}/storage/v1/object/public/${P.bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
    // csak rendes útvonalú fotót fogadunk el (szöveg, „..” és üres rész nélkül) – egy elrontott adat ne vigye el az egész listát
    const okPath = (p) => typeof p === 'string' && p.length < 200 && p.split('/').every((part) => part && part !== '.' && part !== '..');
    const okPhoto = (ph) => ph && typeof ph === 'object' && (okPath(ph.s) || okPath(ph.l));
    const picture = (ph, alt, sizes) => {
      const im = el('img');
      im.alt = alt; im.loading = 'lazy'; im.decoding = 'async';
      const small = okPath(ph.s) ? ph.s : ph.l;
      const big = okPath(ph.l) ? ph.l : ph.s;
      const sw = Number(ph.sw);
      const lw = Number(ph.lw);
      if (small !== big && sw > 0 && lw > 0) { im.sizes = sizes; im.srcset = `${url(small)} ${Math.round(sw)}w, ${url(big)} ${Math.round(lw)}w`; }
      im.src = url(big);
      return im;
    };
    // mekkora helyre kerül a kártya fotója: egy darabnál széles kártya, kettőnél két hasáb, különben három.
    // Telefonon szándékosan kisebbet mondunk, hogy a kártyára a kis változat töltődjön le – a nagy a részletes nézetben jön.
    const sizesFor = (n) => `${n > 2 ? '(min-width: 1000px) 33vw, ' : n === 2 ? '(min-width: 900px) 50vw, ' : '(min-width: 900px) 58vw, '}(min-width: 640px) 50vw, 45vw`;
    let shotSizes = sizesFor(3);
    const rank = { available: 0, reserved: 1, sold: 2 };
    const has = (obj, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
    // az ár szabad szöveg: a hosszú, tagolatlan számot ezres csoportokra bontjuk, a számon belüli és a pénznem előtti szóköz
    // pedig nem törő lesz, hogy az ár ne törjön ketté; a betűhöz (kötőjellel is) vagy pluszjelhez tapadó számsort – cikkszám,
    // telefonszám – nem tagoljuk (ugyanez a szabály a build.mjs-ben: priceText – a kettő egyezzen)
    const priceText = (s) => s
      .replace(/\d{5,}/g, (m, at, all) => (/[\p{L}+]/u.test(all[at - 1] || '') || (/[-/]/.test(all[at - 1] || '') && /\p{L}/u.test(all[at - 2] || ''))
        ? m : m.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')))
      .replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0')
      .replace(/(\d|,-|,–|\.-|\.–) (?=(?:Ft|HUF|forint|EUR|euró|euro|RON|lei|lej|€)(?!\p{L}))/giu, '$1\u00a0');
    const card = (i, k) => {
      const title = str(i.name && i.name[lang]) || `${P.species[i.species]}\u00a0– ${P.kinds[i.kind]}`;
      const note = str(i.note && i.note[lang]);
      const li = el('li', 'piece reveal');
      li.style.setProperty('--d', `${(k % 3) * 0.1}s`);
      li.dataset.sp = i.species; li.dataset.status = i.status; li.dataset.code = str(i.code);
      const link = (P.open || PIECE) + encodeURIComponent(str(i.code));
      // fotó-rész: a kép maga is a részletes nézetet nyitja (billentyűzettel a cím hivatkozása szolgál erre)
      const media = el('div', 'piece-media');
      const shot = el('a', 'piece-shot');
      shot.href = link; shot.tabIndex = -1; shot.setAttribute('aria-hidden', 'true');
      const fig = el('figure');
      fig.append(picture(i.photos[0], title, shotSizes));
      shot.append(fig);
      media.append(shot);
      li.append(media);
      const body = el('div', 'piece-body');
      li.append(body);
      if (!limit && i.photos.length > 1) {
        const thumbs = el('div', 'piece-thumbs');
        i.photos.forEach((ph, n) => {
          const btn = el('button');
          btn.type = 'button';
          btn.setAttribute('aria-label', `${title} – ${n + 1}. ${P.s.photo}`);
          btn.setAttribute('aria-pressed', String(n === 0));
          btn.append(picture(ph, '', '80px'));
          thumbs.append(btn);
        });
        media.append(thumbs);
      }
      const open = el('a', 'piece-open', title);
      open.href = link;
      const h3 = el('h3');
      h3.append(open);
      body.append(h3);
      body.append(el('p', 'piece-meta', [str(i.size), has(P.dryings, i.drying) ? P.dryings[i.drying] : '', str(i.code)].filter(Boolean).join(' · ')));
      if (note) body.append(el('p', 'piece-note', note));
      // állapot és ár egy sorban: balra az állapot, jobbra az ár (ha nincs megadva: „Ár ajánlatkérésre”)
      const buy = el('p', 'piece-buy');
      buy.append(el('span', 'piece-status', P.status[i.status]));
      if (i.status !== 'sold') buy.append(el('span', `piece-price${str(i.price) ? '' : ' is-ask'}`, priceText(str(i.price)) || P.s.priceOnRequest));
      body.append(buy);
      if (!limit && i.status === 'available') {
        const btn = el('button', 'btn btn-dark', P.s.add);
        btn.type = 'button'; btn.hidden = true;
        Object.assign(btn.dataset, { unique: str(i.code), kind: i.kind, size: str(i.size), add: P.s.add, added: P.s.added, remove: P.s.remove });
        body.append(btn);
      }
      return li;
    };
    // A szakasz legutóbbi magasságát a böngészőlap munkamenete őrzi (oldalanként, az ablak szélességével együtt), és a darabok
    // megérkezéséig előre lefoglaljuk. Így a lap már betöltéskor akkora, mint amekkora volt: újratöltésnél és visszalépésnél a böngésző
    // pontosan oda tud visszaállni, ahol a látogató járt (a lap legalján is), és a megérkező darabok semmit nem tolnak el. Más
    // ablakszélességnél a mentett magasság nem érvényes; a fafajra szűrt lista magasságát nem jegyezzük meg (betöltéskor a teljes lista jön).
    const HKEY = `oakline-ph:${location.pathname}`;
    const store = () => {
      if (pf && pf.querySelector('[aria-pressed="true"]:not([data-f=""])')) return;
      try { sessionStorage.setItem(HKEY, JSON.stringify({ ph: section.hidden ? 0 : section.offsetHeight, w: doc.clientWidth })); } catch { /* nincs tároló: legközelebb nincs lefoglalt hely */ }
    };
    let kept = 0;
    try {
      const was = JSON.parse(sessionStorage.getItem(HKEY));
      if (was && was.w === doc.clientWidth && was.ph > 0) kept = was.ph;
    } catch { /* nincs tároló, vagy nem a miénk az érték */ }
    if (kept) section.style.minHeight = `${kept}px`;
    // A darabok megjelenése megnöveli a szakaszt. Aki a címben álló horgonyra tart (megérkezéskor, vagy mert a darabok megérkezése előtt
    // lapon belüli hivatkozásra kattintott – pl. a fűrészáru csempéjére), annál a hivatkozott rész a helyére kerül; újratöltés és visszalépés
    // után a visszaállított hely marad. Aki már a szakasz alatt jár, annál az oldal nem mozdulhat el alóla: a következő szakasz elmozdulásával
    // visszagörgetünk. Ha újratöltés vagy visszalépés után a böngésző csak a betöltés végén állította vissza a helyet, és a szakasznak nem
    // volt lefoglalt helye, nem igazítunk: a visszaállított hely a darabokkal együtt mért lapra vonatkozik.
    const settle = (change) => {
      if (!pending.has('pieces')) { change(); return; } // egyszer már megtörtént: a lapot többé nem mozdítjuk
      const next = section.nextElementSibling;
      const before = next ? next.getBoundingClientRect().top : Infinity;
      change();
      section.style.minHeight = '';
      if (!keep() && (stirred || !restored || kept)) {
        const moved = next ? next.getBoundingClientRect().top - before : 0;
        if (before < 200 && Math.abs(moved) > 1) window.scrollBy({ top: moved, behavior: 'instant' });
      }
      store();
      done('pieces'); // innentől a lapon belüli ugrás már lehet sima
    };
    // ablakméret-váltás után (más szélességnél más a szakasz magassága) a megjegyzett érték is frissül
    if ('ResizeObserver' in window) new ResizeObserver(() => { if (!pending.has('pieces')) store(); }).observe(section);
    const finish = (text) => {
      settle(() => {
        if (limit) { section.hidden = true; return; } // a főoldali ízelítő üresen nem marad kint
        state.textContent = text;
        state.hidden = false;
      });
      settled = true;
      syncPiece(); // ha a cím egy darabra mutatott, de nincs mit megnyitni, a szakaszhoz visszük az oldalt
    };
    state.hidden = false;
    const ctrl = 'AbortController' in window ? new AbortController() : null;
    const timer = setTimeout(() => ctrl && ctrl.abort(), 12000);
    const headers = { apikey: P.key };
    if (/^eyJ/.test(P.key)) headers.Authorization = `Bearer ${P.key}`; // régi típusú nyilvános kulcs
    fetch(`${P.api}/rest/v1/pieces?select=code,species,kind,size,drying,status,price,featured,note,name,photos,created_at&status=neq.hidden&order=created_at.desc&limit=300`, { headers, signal: ctrl ? ctrl.signal : undefined })
      .then((res) => { if (!res.ok) throw new Error(res.status); return res.json(); })
      .then((rows) => {
        clearTimeout(timer);
        let items = (Array.isArray(rows) ? rows : []).filter((i) => i && typeof i === 'object' && has(P.species, i.species) && has(P.kinds, i.kind) && has(rank, i.status) && str(i.code));
        items.forEach((i) => { i.photos = (Array.isArray(i.photos) ? i.photos : []).filter(okPhoto).slice(0, 6); });
        items = items.filter((i) => i.photos.length);
        items.sort((a, b) => rank[a.status] - rank[b.status] || Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || String(b.created_at).localeCompare(String(a.created_at)));
        if (limit) items = items.filter((i) => i.status === 'available').slice(0, limit);
        // ha egy darab adata hibás, csak az az egy marad ki, a többi megjelenik
        shotSizes = sizesFor(items.length);
        const built = items.flatMap((i, k) => { try { return [{ i, li: card(i, k) }]; } catch { return []; } });
        if (!built.length) { finish(P.s.none); return; }
        const cards = built.map((b) => b.li);
        const species = [...new Set(built.map((b) => b.i.species))];
        // minden, ami a szakasz magasságát változtatja, egy lépésben kerül ki – a görgetés igazítása utána jön
        settle(() => {
          liveBox.replaceChildren(...cards);
          state.hidden = true;
          if (pf && species.length > 1) {
            const fbtn = (key, label, on) => { const b = el('button', '', label); b.type = 'button'; b.dataset.f = key; b.setAttribute('aria-pressed', String(on)); return b; };
            pf.replaceChildren(fbtn('', P.s.all, true), ...species.map((sp) => fbtn(sp, P.species[sp], false)));
            pf.hidden = false;
            backToSpecies(pf);
          }
          syncUnique();
        });
        cards.forEach(watch);
        settled = true;
        syncPiece();
      })
      .catch(() => { clearTimeout(timer); finish(P.s.unavailable); });
  }

  // űrlap: ajánlatkérés (Kapcsolat oldal, a kosár nélkül) vagy rendelés (Kosár oldal). A küldés ugyanaz; a rendelés a kosár tartalmával megy,
  // fizetés nincs – a cég árral és szállítási határidővel igazolja vissza.
  const form = document.getElementById('inquiry') || document.getElementById('order');
  if (!form) return;
  const isOrder = form.id === 'order';
  // A kosár csak a Kosár oldalról megy el, rendelésként. A Kapcsolat oldalon, ha van benne tétel, egy sor jelzi ezt a kosárra mutató hivatkozással.
  const summary = document.getElementById('list-summary');
  const lines = () => (isOrder && list ? list.lines() : []); // a Kosár oldalon a lista küldés előtt még változhat
  const showCartHint = () => {
    if (!summary || isOrder) return;
    let n = 0;
    try { n = (JSON.parse(localStorage.getItem('oakline-list')) || []).length; } catch { /* nincs tároló */ }
    if (n) summary.querySelector('p').textContent = summary.dataset.tpl.replace('{n}', n);
    summary.hidden = !n;
  };
  showCartHint();
  window.addEventListener('pageshow', (e) => { if (e.persisted) showCartHint(); });
  const status = form.querySelector('.form-status');
  const say = (msg, cls) => { status.textContent = msg; status.className = `form-status field-wide ${cls || ''}`; };

  // az „Ajánlatot kérek” gombok a címben viszik a terméket (?p=oak) és a tételnagyságot (?v=truck)
  const params = new URLSearchParams(location.search);
  if (!isOrder) {
    for (const [param, field] of [['p', form.product], ['v', form.volume]]) {
      const opt = [...field.options].find((o) => o.dataset.key && o.dataset.key === params.get(param));
      if (opt) field.value = opt.value;
    }
    if (params.get('m')) form.message.value = params.get('m').slice(0, 300); // a keresőből választott tétel
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form.website.value) return; // robotcsapda
    const listLines = lines();
    if (isOrder && !listLines.length) { say(form.dataset.need, 'is-error'); return; }
    let firstBad = null;
    form.querySelectorAll('[required]').forEach((el) => {
      if (el.type !== 'checkbox') el.value = el.value.trim(); // a csak szóközből álló kitöltés nem kitöltés
      const bad = !el.checkValidity();
      el.classList.toggle('is-invalid', bad);
      el.setAttribute('aria-invalid', String(bad));
      if (bad && !firstBad) firstBad = el;
    });
    if (firstBad) { say(form.dataset.invalid, 'is-error'); firstBad.focus(); return; }

    const data = Object.fromEntries(new FormData(form));
    delete data.website; delete data.consent;
    const label = (name) => form.querySelector(`label[for="f-${name}"]`).textContent.replace('*', '').trim();
    let body = Object.entries(data).filter(([, v]) => v).map(([k, v]) => `${label(k)}: ${v}`).join('\n');
    if (listLines.length) {
      body += `\n\n${form.dataset.listhead}:\n${listLines.map((l) => `- ${l}`).join('\n')}`;
    }
    const subject = `${form.dataset.subject} – ${data.company}`;

    if (form.dataset.endpoint) {
      const btn = form.querySelector('[type=submit]');
      const txt = btn.textContent;
      btn.disabled = true; btn.textContent = form.dataset.sending;
      try {
        // A cégnek menő levél az oldal alapnyelvén készül, bármilyen nyelvű oldalról küldik: a mezők neve, a választható
        // értékek és a tételek leírása is. A vevő nyelvét külön sor jelzi; a válasz a vevő címére megy (az „email” mezőből).
        const own = JSON.parse(form.dataset.own || '{}');
        const mail = { subject: `${own.subject || form.dataset.subject} – ${data.company}`, email: data.email };
        for (const [k, v] of Object.entries(data)) {
          if (!v || k === 'email') continue;
          const el = form.elements[k];
          const key = el.tagName === 'SELECT' && el.selectedOptions[0] ? el.selectedOptions[0].dataset.key : '';
          mail[(own.fields && own.fields[k]) || label(k)] = el.type === 'checkbox' ? (own.yes || v) : ((own.values && own.values[key]) || v);
        }
        if (listLines.length) mail[own.list || 'list'] = list.ownerLines().map((l) => `- ${l}`).join('\n');
        mail[own.lang || 'lang'] = doc.lang;
        const res = await fetch(form.dataset.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(mail) });
        if (!res.ok) throw new Error(res.status);
        form.reset();
        if (isOrder) {
          // a kosár kiürül (vele az űrlap is eltűnik), a visszajelzés a lista fölött marad
          say('');
          list.clear();
          const done = document.getElementById('cart-done');
          done.hidden = false; done.focus();
        } else {
          say(form.dataset.success, 'is-ok');
        }
      } catch { say(form.dataset.error, 'is-error'); }
      btn.disabled = false; btn.textContent = txt;
    } else {
      location.href = `mailto:${form.dataset.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      say(form.dataset.mailto, 'is-ok');
    }
  });
})();
