// OAKLINE – az egyedi darabok bejelentkezős kezelője (az oldalon: /kezelo/).
// A belépést, az adattáblát és a képtárolót a háttérszolgáltatás adja; hogy ki mit olvashat és írhat, azt a kiszolgáló
// dönti el (supabase/egyedi-darabok.sql) – ez a fájl csak a kezelőfelület, önmagában semmit sem véd.
// A fotókat feltöltés előtt a böngésző kicsinyíti le: így telefonról is gyors, és a kép rejtett adatai
// (készítés helye, a gép típusa) nem kerülnek fel.
(() => {
  const $ = (id) => document.getElementById(id);
  const cfg = JSON.parse($('adm-data').textContent);
  const LANGS = ['hu', 'fr', 'de', 'ro'];
  const STATUSES = ['available', 'reserved', 'sold', 'hidden'];
  const MAX = 6;            // legfeljebb ennyi fotó tartozhat egy darabhoz
  const WIDTHS = [640, 1600]; // a kis és a nagy változat szélessége (a nagy a részletes nézet nagyítójához kell)
  const CODE = /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/;
  const NUM = /^\d+(?:[.,]\d+)?$/;

  const views = { wait: $('v-wait'), off: $('v-off'), login: $('v-login'), list: $('v-list'), form: $('v-form') };
  const outBtn = $('adm-out');
  const who = $('adm-who');
  const show = (name) => {
    Object.entries(views).forEach(([k, box]) => { box.hidden = k !== name; });
    const inside = name === 'list' || name === 'form';
    outBtn.hidden = !inside;
    who.hidden = !inside;
    window.scrollTo(0, 0);
  };
  const say = (box, msg, cls = '') => { box.textContent = msg; box.className = `form-status ${cls}`.trim(); };
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

  // idegen oldalba ágyazva nem indul el: így nem lehet a bejelentkezett szerkesztőt rejtett kattintásra rávenni
  if (window.top !== window.self) {
    $('off-text').textContent = 'A kezelő más oldalba ágyazva nem használható. Nyisd meg közvetlenül a saját címén.';
    show('off');
    return;
  }
  if (!cfg.api || !cfg.key) { show('off'); return; }

  // ---- kapcsolat a háttérrel ----
  class ApiError extends Error {
    constructor(status, body) {
      super((body && (body.message || body.msg || body.error_description || body.error)) || String(status));
      // a képtároló a valódi állapotkódot sokszor a válasz törzsében adja (pl. 400-as válaszban "statusCode": "403")
      const inner = Number(body && body.statusCode);
      this.status = inner >= 400 && inner < 600 ? inner : status;
      this.code = String((body && (body.error_code || body.code)) || '');
    }
  }
  const SKEY = 'oakline-kezelo';
  // Megosztott címen (pl. próbacím, ahol ugyanazon a gépnéven más oldalak is futnak) a belépést csak a memóriában tartjuk:
  // a böngésző tárolóját az ottani többi oldal is olvashatná. Saját domainen a belépés megmarad a lap bezárása után is.
  const memoryOnly = Boolean(cfg.shared);
  if (memoryOnly) { try { localStorage.removeItem(SKEY); } catch { /* nincs tároló */ } }
  const stored = () => {
    if (memoryOnly) return null;
    try {
      const s = JSON.parse(localStorage.getItem(SKEY));
      return s && typeof s.access_token === 'string' && typeof s.refresh_token === 'string' ? s : null;
    } catch { return null; }
  };
  let session = stored();
  const keep = (s) => {
    session = s;
    if (!memoryOnly) {
      try { if (s) localStorage.setItem(SKEY, JSON.stringify(s)); else localStorage.removeItem(SKEY); } catch { /* privát mód: a belépés a lap bezárásáig él */ }
    }
    who.textContent = s ? s.email : '';
  };
  // a lejárat a saját óránk szerint számolódik (most + érvényesség), így egy rosszul járó telefonóra sem zavarja meg
  const pack = (d, email) => ({
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + (Number(d.expires_in) > 0 ? Number(d.expires_in) : 3600),
    email: (d.user && d.user.email) || email || '',
  });
  // minden kérésnek van időkorlátja, hogy egy beragadt kapcsolat ne fagyassza be az űrlapot
  const timed = (ms) => {
    if (!('AbortController' in window)) return undefined;
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), ms);
    return ctrl.signal;
  };
  // A nyilvános kulcs az "apikey" fejlécben megy; a régi típusú (eyJ… kezdetű) kulcs a hitelesítő fejlécben is elvárt.
  const legacyKey = /^eyJ/.test(cfg.key);
  const baseHeaders = (token) => {
    const h = { apikey: cfg.key };
    if (token) h.Authorization = `Bearer ${token}`;
    else if (legacyKey) h.Authorization = `Bearer ${cfg.key}`;
    return h;
  };
  const parse = async (res) => {
    const text = await res.text();
    if (!text) return null;
    try { return JSON.parse(text); } catch { return { message: text.slice(0, 200) }; }
  };

  // A belépőjegy megújítása: egyszerre csak egy kérés mehet, mert a megújító jegy egyszer használható.
  let refreshing = null;
  const refresh = () => {
    if (!refreshing) refreshing = (async () => {
      try {
        // ha közben egy másik lap már megújította, azt vesszük át
        const other = stored();
        if (other && session && other.refresh_token !== session.refresh_token) {
          session = other; // a frissebb jeggyel megyünk tovább akkor is, ha az is lejárt – a régit már nem szabad használni
          if (other.expires_at - 60 > Date.now() / 1000) return;
        }
        if (!session) throw new ApiError(401, null);
        const res = await fetch(`${cfg.api}/auth/v1/token?grant_type=refresh_token`, {
          method: 'POST',
          headers: { ...baseHeaders(''), 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: session.refresh_token }),
          signal: timed(30000),
        });
        const data = await parse(res);
        if (!res.ok) {
          if (res.status >= 400 && res.status < 500 && res.status !== 429) { keep(null); throw new ApiError(401, data); }
          throw new ApiError(res.status, data);
        }
        keep(pack(data, session.email));
      } finally { refreshing = null; }
    })();
    return refreshing;
  };
  const freshToken = async () => {
    if (!session) throw new ApiError(401, null);
    if (session.expires_at - 60 < Date.now() / 1000) await refresh();
    return session.access_token;
  };
  // Kérés a háttérhez a bejelentkezett szerkesztő nevében. raw: a törzs úgy megy, ahogy van (kép).
  const call = async (path, { method = 'GET', body, headers = {}, raw = false } = {}) => {
    const run = async () => {
      const h = { ...baseHeaders(await freshToken()), ...headers };
      let payload = body;
      if (body !== undefined && !raw) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
      const res = await fetch(cfg.api + path, { method, headers: h, body: payload, signal: timed(raw ? 120000 : 45000) });
      return { res, data: await parse(res) };
    };
    let out = await run();
    // lejárt jegy: egyszer megújítjuk, és megismételjük a kérést
    const why = `${(out.data && (out.data.message || out.data.msg)) || ''}`;
    const expired = out.res.status === 401 || (!out.res.ok && /jwt|token/i.test(why) && /expired|invalid/i.test(why));
    if (expired) { await refresh(); out = await run(); }
    if (!out.res.ok) throw new ApiError(out.res.status, out.data);
    return out.data;
  };

  const explain = (err) => {
    if (!(err instanceof ApiError)) return 'Nincs kapcsolat a kiszolgálóval. Nézd meg az internetet, és próbáld újra.';
    if (err.status === 401) return 'A belépés lejárt. Jelentkezz be újra.';
    if (err.code === 'gone') return 'A kiszolgáló nem találta ezt a darabot: lehet, hogy közben törölték, vagy ez a felhasználó már nem szerkesztő. Töltsd újra az oldalt.';
    if (err.code === '23505') return 'Ilyen azonosítóval már van darab. Adj meg másik azonosítót.';
    if (err.status === 409) return 'Ez már létezik a kiszolgálón. Próbáld újra a mentést.';
    if (err.code === '23514' || err.code === '22P02') return 'Valamelyik mező értékét a kiszolgáló nem fogadta el. Nézd át az adatokat.';
    if (err.code === '42501' || err.status === 403) return 'Ehhez nincs jogosultságod: ez a felhasználó nincs felvéve szerkesztőnek.';
    if (err.status === 413) return 'A kép túl nagy a feltöltéshez.';
    if (err.status === 415) return 'Ezt a fájlt a tároló nem fogadja el – csak fénykép tölthető fel.';
    if (err.status === 429) return 'Túl sok kérés ment rövid idő alatt. Várj egy percet, és próbáld újra.';
    if (err.status >= 500) return 'A kiszolgáló most nem válaszol rendesen. Próbáld meg kicsit később.';
    return `Nem sikerült a művelet (hibakód: ${err.code || err.status}). Próbáld újra.`;
  };

  const pub = (path) => `${cfg.api}/storage/v1/object/public/${cfg.bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
  const objectPath = (path) => `/storage/v1/object/${cfg.bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
  // Csak olyan fotóval dolgozunk, aminek rendes az útvonala: egy kézzel elrontott adat ne akassza meg az egész kezelőt.
  const okPath = (p) => typeof p === 'string' && p.length < 200 && p.split('/').every((part) => part && part !== '.' && part !== '..');
  const cleanPhotos = (list) => (Array.isArray(list) ? list : [])
    .filter((x) => x && typeof x === 'object' && (okPath(x.s) || okPath(x.l)))
    .map((x) => ({ s: okPath(x.s) ? x.s : x.l, sw: Number(x.sw) || 0, l: okPath(x.l) ? x.l : x.s, lw: Number(x.lw) || 0 }));
  const tidy = (p) => ({ ...p, photos: cleanPhotos(p.photos) });
  // A feltöltés űrlapadatként megy (a hivatalos böngészős ügyfél is így küldi): a kép típusát a fájl maga hordozza,
  // a cacheControl másodpercben adja meg, meddig tárolhatja a böngésző (a fájlnév minden mentésnél új, ezért lehet egy év).
  const upload = (path, blob) => {
    const fd = new FormData();
    fd.append('cacheControl', '31536000');
    fd.append('', blob, 'foto.jpg');
    return call(objectPath(path), { method: 'POST', body: fd, raw: true, headers: { 'x-upsert': 'false' } });
  };
  const removeFiles = (paths) => (paths.length
    ? call(`/storage/v1/object/${cfg.bucket}`, { method: 'DELETE', body: { prefixes: [...new Set(paths)] } })
    : Promise.resolve());

  // ---- belépés ----
  const loginForm = $('login');
  const loginStatus = $('login-status');
  let resumeForm = false; // ha szerkesztés közben járt le a belépés, belépés után oda térünk vissza

  const fail = (box, err) => {
    if (err instanceof ApiError && err.status === 401) {
      resumeForm = !views.form.hidden;
      keep(null);
      show('login');
      say(loginStatus, `A belépés lejárt. Jelentkezz be újra${resumeForm ? ' – amit beírtál, megmarad' : ''}.`, 'is-error');
      return;
    }
    say(box, explain(err), 'is-error');
  };

  const signOut = async () => {
    const token = session && session.access_token;
    keep(null);
    if (token) {
      try { await fetch(`${cfg.api}/auth/v1/logout?scope=local`, { method: 'POST', headers: baseHeaders(token) }); } catch { /* a helyi kilépés ettől még megtörtént */ }
    }
  };

  const enter = async () => {
    const editor = await call('/rest/v1/rpc/is_editor', { method: 'POST', body: {} });
    if (editor !== true) {
      await signOut();
      show('login');
      say(loginStatus, 'Sikerült belépni, de ez a felhasználó nincs felvéve szerkesztőnek. A beállítási útmutató 5. lépése pótolja.', 'is-error');
      return;
    }
    await loadList();
    // a lista újratöltődött: a nyitva maradt űrlap a friss sorhoz tartozzon, ne a régi másolatához
    if (editing) editing = pieces.find((p) => p.id === editing.id) || editing;
    if (resumeForm) { resumeForm = false; show('form'); } else show('list');
  };

  // ha egy másik lapon kiléptél, itt se maradjon belépve a kezelő
  window.addEventListener('storage', (e) => {
    if (memoryOnly || e.key !== SKEY || e.newValue || !session) return;
    session = null;
    who.textContent = '';
    resumeForm = !views.form.hidden;
    show('login');
    say(loginStatus, `Egy másik lapon kiléptél. Jelentkezz be újra${resumeForm ? ' – amit beírtál, megmarad' : ''}.`);
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = loginForm.querySelector('[type=submit]');
    const email = loginForm.email.value.trim();
    const password = loginForm.password.value;
    if (!email || !password) { say(loginStatus, 'Írd be az e-mail címet és a jelszót.', 'is-error'); return; }
    btn.disabled = true;
    say(loginStatus, 'Belépés…');
    try {
      const res = await fetch(`${cfg.api}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { ...baseHeaders(''), 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
        signal: timed(30000),
      });
      const data = await parse(res);
      if (!res.ok) {
        const code = String((data && (data.error_code || data.code)) || '');
        const text = String((data && (data.msg || data.message || data.error_description)) || '');
        const msg = res.status === 429 ? 'Túl sok próbálkozás. Várj néhány percet, és próbáld újra.'
          : /api ?key/i.test(text) ? 'A kezelő beállítása hibás: a kiszolgáló nem fogadja el a nyilvános kulcsot. Nézd át a data/site.json „pieces” részét (útmutató 6. lépése).'
          : code === 'email_not_confirmed' || /not confirmed/i.test(text) ? 'Ez az e-mail cím még nincs megerősítve. A felhasználó létrehozásakor be kell jelölni az „Auto Confirm User” négyzetet (útmutató 4. lépése).'
          : res.status === 400 || res.status === 401 || res.status === 403 || res.status === 422 ? 'Hibás e-mail cím vagy jelszó.'
          : 'A belépés most nem sikerült. Próbáld meg kicsit később.';
        say(loginStatus, msg, 'is-error');
      } else {
        keep(pack(data, email));
        loginForm.password.value = '';
        say(loginStatus, '');
        await enter();
      }
    } catch (err) {
      if (err instanceof ApiError && session) fail(loginStatus, err);
      else say(loginStatus, explain(err), 'is-error');
    }
    btn.disabled = false;
  });

  outBtn.addEventListener('click', async () => {
    if (!views.form.hidden && dirty && !confirm('Vannak nem mentett módosítások. Biztosan kilépsz?')) return;
    outBtn.disabled = true;
    await discardUploads(); // még belépve, különben a félbemaradt feltöltések nem törölhetők
    outBtn.disabled = false;
    await signOut();
    say(loginStatus, '');
    show('login');
  });

  // ---- lista ----
  let pieces = [];
  const rows = $('adm-rows');
  const listStatus = $('list-status');
  const summary = $('adm-summary');
  const search = $('adm-q');
  const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const titleOf = (p) => (p.name && p.name.hu) || `${cfg.species[p.species] || p.species} – ${cfg.kinds[p.kind] || p.kind}`;

  const renderSummary = () => {
    const count = (s) => pieces.filter((p) => p.status === s).length;
    summary.textContent = pieces.length
      ? `${pieces.length} darab: ${STATUSES.filter(count).map((s) => `${count(s)} ${cfg.statusShort[s]}`).join(', ')}.`
      : '';
  };

  const row = (p) => {
    const li = el('li', { className: 'adm-row' });
    li.dataset.status = p.status;
    const thumb = el('div', { className: 'adm-thumb' });
    const first = p.photos && p.photos[0];
    if (first) thumb.append(el('img', { src: pub(first.s || first.l), alt: '', loading: 'lazy', decoding: 'async' }));
    else thumb.append(el('span', { textContent: 'nincs fotó' }));
    const text = el('div', { className: 'adm-row-text' },
      el('strong', { textContent: titleOf(p) }),
      el('span', { textContent: [p.code, p.size, p.price].filter(Boolean).join(' · ') }));
    const sel = el('select', {}, ...STATUSES.map((s) => el('option', { value: s, textContent: cfg.status[s] })));
    sel.value = p.status;
    sel.setAttribute('aria-label', `${p.code} állapota`);
    sel.addEventListener('change', async () => {
      const prev = p.status;
      if (sel.value !== 'hidden' && !(p.photos && p.photos.length)) {
        sel.value = prev;
        say(listStatus, `${p.code}: fotó nélkül a darab csak rejtett lehet. Előbb tölts fel hozzá fotót.`, 'is-error');
        return;
      }
      sel.disabled = true;
      try {
        const res = await call(`/rest/v1/pieces?id=eq.${encodeURIComponent(p.id)}`, { method: 'PATCH', body: { status: sel.value }, headers: { Prefer: 'return=representation' } });
        if (!res || !res.length) throw new ApiError(404, { code: 'gone' });
        Object.assign(p, tidy(res[0]));
        li.dataset.status = p.status;
        renderSummary();
        say(listStatus, `${p.code}: ${cfg.status[p.status].toLowerCase()}.`, 'is-ok');
      } catch (err) { sel.value = prev; fail(listStatus, err); }
      sel.disabled = false;
    });
    const edit = el('button', { type: 'button', className: 'btn adm-btn-line', textContent: 'Szerkesztés' });
    edit.setAttribute('aria-label', `${p.code} szerkesztése`);
    edit.addEventListener('click', () => openForm(p));
    li.append(thumb, text, el('div', { className: 'adm-row-act' }, sel, edit));
    return li;
  };

  const renderList = () => {
    const words = fold(search.value).split(/\s+/).filter(Boolean);
    const shown = pieces.filter((p) => {
      const text = fold([p.code, titleOf(p), p.size, cfg.status[p.status]].join(' '));
      return words.every((w) => text.includes(w));
    });
    rows.replaceChildren(...shown.map(row));
    renderSummary();
    $('adm-empty').hidden = pieces.length > 0;
    $('adm-nohit').hidden = !pieces.length || shown.length > 0;
    $('adm-search').hidden = pieces.length < 6 && !search.value;
  };
  search.addEventListener('input', renderList);

  const loadList = async () => {
    const got = await call('/rest/v1/pieces?select=*&order=created_at.desc');
    pieces = (Array.isArray(got) ? got : []).filter((p) => p && typeof p === 'object' && p.id && typeof p.code === 'string').map(tidy);
    renderList();
  };

  $('adm-new').addEventListener('click', () => openForm(null));

  // ---- űrlap ----
  const f = $('piece');
  const formStatus = $('form-status');
  const file = $('p-file');
  const photoBox = $('p-photos');
  const saveBtn = $('p-save');
  const sizeParts = $('size-parts');
  const sizeFree = $('size-free');
  const sizeSwitch = $('size-switch');
  let editing = null;   // a szerkesztett darab; új darabnál null
  let photos = [];      // { s, sw, l, lw } a már tárolt, { sBlob, lBlob, sw, lw } a most hozzáadott fotó; url: az előnézet címe
  let removed = [];     // mentéskor a tárolóból törlendő fájlok
  let uploaded = [];    // ebben a szerkesztésben feltöltött, de még el nem mentett fájlok
  let dirty = false;
  let codeTouched = false;
  let busy = false;

  const setBusy = (on) => {
    busy = on;
    saveBtn.disabled = on;
    file.disabled = on || photos.length >= MAX;
    $('p-delete').disabled = on;
    $('p-cancel').disabled = on;
  };

  // „60x900x2400” → „60 × 900 × 2400 mm”; ami szöveggel vagy mértékegységgel jön, ahhoz nem nyúlunk
  // a tartomány kötőjele nagykötőjel lesz (600-750 → 600–750); ha nincs mértékegység, milliméter
  const normSize = (v) => {
    const s = v.trim().replace(/\s+/g, ' ')
      .replace(/(\d)\s*[x×*]\s*(?=\d)/gi, '$1 × ')
      .replace(/(\d)\s*-\s*(?=\d)/g, '$1–')
      .replace(/(\d)(mm|cm|m)\b/gi, '$1 $2');
    return !s || /(^|[^a-záéíóöőúüű])(mm|cm|m)\b/i.test(s) ? s : `${s} mm`;
  };
  const freeSize = () => sizeSwitch.dataset.free === '1';
  const setSizeMode = (free) => {
    sizeParts.hidden = free;
    sizeFree.hidden = !free;
    sizeSwitch.dataset.free = free ? '1' : '';
    sizeSwitch.textContent = free ? 'Három számmal adom meg' : 'Más formában írom be (pl. változó szélesség)';
  };
  const splitSize = (v) => /^(\d+(?:[.,]\d+)?) × (\d+(?:[.,]\d+)?) × (\d+(?:[.,]\d+)?) mm$/.exec(v || '');
  const setSize = (v) => {
    const m = splitSize(v);
    f.size_t.value = m ? m[1] : '';
    f.size_w.value = m ? m[2] : '';
    f.size_l.value = m ? m[3] : '';
    f.size_text.value = m ? '' : (v || '');
    setSizeMode(Boolean(v) && !m);
  };
  const partsSize = () => {
    const p = [f.size_t.value, f.size_w.value, f.size_l.value].map((x) => x.trim());
    return p.every((x) => NUM.test(x)) ? `${p.join(' × ')} mm` : '';
  };
  const getSize = () => (freeSize() ? normSize(f.size_text.value) : partsSize());
  sizeSwitch.addEventListener('click', () => {
    if (freeSize()) { const m = splitSize(normSize(f.size_text.value)); if (m) setSize(m[0]); else setSizeMode(false); }
    else { f.size_text.value = partsSize() || [f.size_t.value, f.size_w.value, f.size_l.value].filter((x) => x.trim()).join(' × '); setSizeMode(true); }
    (freeSize() ? f.size_text : f.size_t).focus();
  });

  // Új darabnál azonosítót ajánlunk: az azonos fafajú legutóbbi darab számát eggyel növeljük (T-014 → T-015).
  const suggestCode = () => {
    if (editing || codeTouched) return;
    const last = pieces.find((p) => p.species === f.species.value);
    const m = last && /^(.*?)(\d+)$/.exec(last.code);
    if (!m) { f.code.value = ''; return; }
    let n = Number(m[2]);
    let code;
    do { n += 1; code = m[1] + String(n).padStart(m[2].length, '0'); } while (pieces.some((p) => p.code.toLowerCase() === code.toLowerCase()));
    f.code.value = code.slice(0, 30);
  };
  f.code.addEventListener('input', () => { codeTouched = true; });
  f.species.addEventListener('change', suggestCode);
  f.addEventListener('input', () => { dirty = true; });
  f.addEventListener('change', () => { dirty = true; });

  const renderPhotos = () => {
    photoBox.replaceChildren(...photos.map((ph, i) => {
      const li = el('li', { className: 'adm-photo' }, el('img', { src: ph.url, alt: `${i + 1}. fotó` }));
      if (i === 0) li.append(el('span', { className: 'adm-photo-main', textContent: 'Főkép' }));
      const btn = (text, label, fn, off) => {
        const b = el('button', { type: 'button', textContent: text, disabled: Boolean(off) });
        b.setAttribute('aria-label', `${i + 1}. fotó ${label}`);
        b.addEventListener('click', fn);
        return b;
      };
      li.append(el('div', { className: 'adm-photo-bar' },
        btn('←', 'előrébb', () => movePhoto(i, -1), i === 0),
        btn('→', 'hátrébb', () => movePhoto(i, 1), i === photos.length - 1),
        btn('Levesz', 'levétele', () => dropPhoto(i))));
      return li;
    }));
    $('p-photo-hint').textContent = photos.length
      ? `${photos.length} / ${MAX} fotó. Az első a főkép, a nyilakkal átrendezheted.`
      : 'Telefonon a fényképezőt is megnyithatod. Legfeljebb hat fotó tartozhat egy darabhoz.';
    file.disabled = busy || photos.length >= MAX;
    $('p-file-label').classList.toggle('is-off', photos.length >= MAX);
  };
  const movePhoto = (i, step) => {
    const [ph] = photos.splice(i, 1);
    photos.splice(i + step, 0, ph);
    dirty = true;
    renderPhotos();
  };
  const dropPhoto = (i) => {
    const [ph] = photos.splice(i, 1);
    if (ph.s) removed.push(ph.s, ph.l);
    if (ph.local) URL.revokeObjectURL(ph.url);
    dirty = true;
    renderPhotos();
  };

  // kép megnyitása a fájlból, a telefon által beírt elforgatást figyelembe véve
  const decode = async (blob) => {
    if ('createImageBitmap' in window) {
      try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* jön a másik út */ }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
      im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('kép')); };
      im.src = url;
    });
  };
  const sheet = (w, h, src) => {
    const c = el('canvas', { width: w, height: h });
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('kép'); // a telefon nem ad több rajzfelületet
    ctx.fillStyle = '#fff'; // átlátszó hátterű képnél fehér alap
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
    return c;
  };
  // a rajzfelület memóriáját azonnal visszaadjuk: telefonon (főleg iPhone-on) kevés jut belőle, hat nagy fotónál elfogyna
  const release = (c) => { if (c && c.getContext) { c.width = 0; c.height = 0; } };
  // Kicsinyítés w szélesre; nagy képnél lépcsőzetes felezéssel, hogy éles maradjon. A köztes lépések felületét rögtön elengedjük.
  const scaleTo = (src, w0, h0, w) => {
    const h = Math.max(1, Math.round(h0 * w / w0));
    let cur = src;
    let cw = w0;
    let ch = h0;
    try {
      while (cw / 2 > w) {
        cw = Math.round(cw / 2);
        ch = Math.max(1, Math.round(ch / 2));
        const next = sheet(cw, ch, cur);
        if (cur !== src) release(cur);
        cur = next;
      }
      return sheet(w, h, cur);
    } finally { if (cur !== src) release(cur); }
  };
  const toJpeg = (c) => new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('kép'))), 'image/jpeg', 0.82));
  // Egy fotóból két változat készül: a nagy (legfeljebb 1600 képpont, nagyítani nem nagyítunk), és abból a kicsi (640).
  const prepare = async (one) => {
    const src = await decode(one);
    let big = null;
    let small = null;
    try {
      const w0 = src.naturalWidth || src.width;
      const h0 = src.naturalHeight || src.height;
      if (!w0 || !h0) throw new Error('kép');
      const lw = Math.min(WIDTHS[1], w0);
      big = scaleTo(src, w0, h0, lw);
      const lBlob = await toJpeg(big);
      let sBlob = lBlob;
      let sw = lw;
      if (lw > WIDTHS[0]) {
        small = scaleTo(big, big.width, big.height, WIDTHS[0]);
        sBlob = await toJpeg(small);
        sw = WIDTHS[0];
      }
      return { sBlob, sw, lBlob, lw, url: URL.createObjectURL(sBlob), local: true };
    } finally {
      release(big);
      release(small);
      if (src.close) src.close();
    }
  };

  file.addEventListener('change', async () => {
    const picked = [...file.files];
    file.value = '';
    if (!picked.length || busy) return;
    const room = MAX - photos.length;
    const take = picked.slice(0, room);
    const bad = [];
    setBusy(true);
    for (const [i, one] of take.entries()) {
      say(formStatus, `Képek előkészítése: ${i + 1} / ${take.length}…`);
      try { photos.push(await prepare(one)); dirty = true; renderPhotos(); } catch { bad.push(one.name); }
    }
    setBusy(false);
    renderPhotos();
    const notes = [];
    if (bad.length) notes.push(`Ezt nem sikerült képként megnyitni: ${bad.join(', ')}. Lehet, hogy sérült, vagy olyan formátumú, amit ez a böngésző nem ismer – ilyenkor JPG-ként elmentve szokott menni.`);
    if (picked.length > room) notes.push(`Egy darabhoz legfeljebb ${MAX} fotó tartozhat, a többi kimaradt.`);
    say(formStatus, notes.join(' '), notes.length ? 'is-error' : '');
  });

  const openForm = (p) => {
    editing = p;
    f.reset();
    say(formStatus, '');
    photos.forEach((ph) => { if (ph.local) URL.revokeObjectURL(ph.url); });
    photos = cleanPhotos(p && p.photos).map((x) => ({ ...x, url: pub(x.s) }));
    removed = [];
    uploaded = [];
    pendingId = '';
    $('form-title').textContent = p ? `${p.code} szerkesztése` : 'Új darab';
    $('p-delete-box').hidden = !p;
    if (p) {
      f.code.value = p.code;
      f.species.value = p.species;
      f.kind.value = p.kind;
      f.drying.value = p.drying || '';
      f.status.value = p.status;
      f.price.value = p.price || '';
      f.featured.checked = Boolean(p.featured);
      LANGS.forEach((l) => { f[`name_${l}`].value = (p.name && p.name[l]) || ''; f[`note_${l}`].value = (p.note && p.note[l]) || ''; });
    }
    setSize(p ? p.size : '');
    $('p-more').open = Boolean(p) && LANGS.slice(1).some((l) => (p.name && p.name[l]) || (p.note && p.note[l]));
    codeTouched = Boolean(p);
    suggestCode();
    dirty = false;
    renderPhotos();
    show('form');
    history.pushState({ form: true }, '');
  };

  // A szerkesztés alatt feltöltött, de el nem mentett fájlok visszatörlése (ha nem sikerül, legfeljebb fölösleges fájl marad).
  // Előbb megnézzük, mire hivatkozik a kiszolgálón lévő darab: ha egy mentés célba ért, csak a válasza veszett el,
  // a darab már ezekre a fájlokra mutat – azokat nem szabad törölni. Ha ez az ellenőrzés nem sikerül, semmit sem törlünk.
  const discardUploads = async () => {
    const gone = uploaded;
    const id = editing ? editing.id : pendingId;
    uploaded = [];
    pendingId = '';
    if (!gone.length || !session) return;
    try {
      let used = new Set();
      if (id) {
        const there = await call(`/rest/v1/pieces?select=photos&id=eq.${encodeURIComponent(id)}`);
        used = new Set(cleanPhotos(there && there[0] && there[0].photos).flatMap((x) => [x.s, x.l]));
      }
      await removeFiles(gone.filter((path) => !used.has(path)));
      // ha a mentés mégis célba ért, a lista a kiszolgáló szerinti állapotot mutassa
      if (gone.some((path) => used.has(path))) await loadList();
    } catch { /* marad a fölösleges fájl */ }
  };
  const closeForm = () => {
    photos.forEach((ph) => { if (ph.local) URL.revokeObjectURL(ph.url); });
    photos = [];
    dirty = false;
    editing = null;
    show('list');
    if (history.state && history.state.form) history.back();
  };
  $('p-cancel').addEventListener('click', () => {
    if (dirty && !confirm('Elveted a nem mentett módosításokat?')) return;
    discardUploads();
    closeForm();
  });
  // a telefon vissza gombja a listára visz, nem ki az oldalról
  window.addEventListener('popstate', () => {
    if (views.form.hidden) {
      // újbóli belépés közben a félbehagyott űrlap vár: a vissza gomb ne vigye el alóla a helyét
      if (resumeForm) history.pushState({ form: true }, '');
      return;
    }
    if (busy || (dirty && !confirm('Elveted a nem mentett módosításokat?'))) { history.pushState({ form: true }, ''); return; }
    discardUploads();
    closeForm();
  });
  window.addEventListener('beforeunload', (e) => { if ((!views.form.hidden || resumeForm) && dirty) { e.preventDefault(); e.returnValue = ''; } });

  const collect = () => {
    const bad = (field, msg) => { say(formStatus, msg, 'is-error'); field.focus(); return null; };
    const code = f.code.value.trim();
    if (!CODE.test(code)) return bad(f.code, 'Az azonosító betűből, számból és kötőjelből állhat (pl. T-014), szóköz és ékezet nélkül, legfeljebb 30 jel.');
    const size = getSize();
    if (!size) return bad(freeSize() ? f.size_text : f.size_t, freeSize() ? 'Add meg a méretet.' : 'Add meg mindhárom méretet számmal, milliméterben.');
    if (size.length > 80) return bad(f.size_text, 'A méret szövege túl hosszú (legfeljebb 80 jel).');
    if (!photos.length && f.status.value !== 'hidden') return bad($('p-file-label'), 'Tölts fel legalább egy fotót. Fotó nélkül a darab csak „Rejtett” állapotban menthető.');
    const texts = (prefix) => Object.fromEntries(LANGS.map((l) => [l, f[`${prefix}_${l}`].value.trim().replace(/\s*\n\s*/g, ' ')]).filter(([, v]) => v));
    return {
      code, size,
      species: f.species.value,
      kind: f.kind.value,
      drying: f.drying.value || null,
      status: f.status.value,
      price: f.price.value.trim(),
      featured: f.featured.checked,
      name: texts('name'),
      note: texts('note'),
    };
  };
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16)));
  const stamp = () => [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join('');

  let pendingId = '';
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const data = collect();
    if (!data) return;
    setBusy(true);
    if (!editing && !pendingId) pendingId = newId();
    const id = editing ? editing.id : pendingId;
    try {
      const fresh = photos.filter((ph) => !ph.s);
      for (const [i, ph] of fresh.entries()) {
        say(formStatus, `Fotók feltöltése: ${i + 1} / ${fresh.length}…`);
        const stem = `${id}/${stamp()}`;
        const big = `${stem}-${ph.lw}.jpg`;
        await upload(big, ph.lBlob);
        uploaded.push(big);
        let small = big;
        if (ph.sBlob !== ph.lBlob) {
          small = `${stem}-${ph.sw}.jpg`;
          await upload(small, ph.sBlob);
          uploaded.push(small);
        }
        ph.s = small;
        ph.l = big;
      }
      say(formStatus, 'Mentés…');
      const body = { ...data, photos: photos.map(({ s, sw, l, lw }) => ({ s, sw, l, lw })) };
      let res;
      if (editing) res = await call(`/rest/v1/pieces?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body, headers: { Prefer: 'return=representation' } });
      else {
        try { res = await call('/rest/v1/pieces', { method: 'POST', body: { id, ...body }, headers: { Prefer: 'return=representation' } }); } catch (err) {
          // ha egy korábbi próbálkozás mentése valójában sikerült, csak a válasz veszett el, a darab már megvan: frissítjük
          if (!(err instanceof ApiError) || err.code !== '23505') throw err;
          const there = await call(`/rest/v1/pieces?select=id&id=eq.${encodeURIComponent(id)}`);
          if (!there || !there.length) throw err;
          res = await call(`/rest/v1/pieces?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body, headers: { Prefer: 'return=representation' } });
        }
      }
      if (!res || !res.length) throw new ApiError(404, { code: 'gone' });
      const saved = tidy(res[0]);
      // ami feltöltve maradt, de a mentett darab nem hivatkozik rá (levett vagy félbemaradt feltöltés), azt töröljük;
      // ha ez nem sikerül, csak fölösleges fájl marad a tárolóban
      const used = new Set(saved.photos.flatMap((ph) => [ph.s, ph.l]));
      removeFiles([...removed, ...uploaded].filter((path) => !used.has(path))).catch(() => {});
      uploaded = [];
      pendingId = '';
      removed = [];
      if (editing) Object.assign(editing, saved); else pieces.unshift(saved);
      renderList();
      closeForm();
      say(listStatus, `${saved.code} elmentve.${saved.status === 'hidden' ? ' Rejtett, az oldalon nem látszik.' : ' Az oldalon már látszik.'}`, 'is-ok');
    } catch (err) {
      fail(formStatus, err);
      if (err instanceof ApiError && err.code === '23505') f.code.focus();
    }
    setBusy(false);
  });

  $('p-delete').addEventListener('click', async () => {
    if (!editing || busy) return;
    if (!confirm(`Biztosan törlöd a(z) ${editing.code} darabot a fotóival együtt? Ezt nem lehet visszavonni.`)) return;
    setBusy(true);
    say(formStatus, 'Törlés…');
    try {
      const res = await call(`/rest/v1/pieces?id=eq.${encodeURIComponent(editing.id)}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
      if (!res || !res.length) throw new ApiError(404, { code: 'gone' });
      // a törölt sor saját fotólistája alapján takarítunk (ez a biztosan friss állapot), plusz ami ebben a szerkesztésben ment fel
      const files = [...cleanPhotos(res[0].photos).flatMap((x) => [x.s, x.l]), ...cleanPhotos(editing.photos).flatMap((x) => [x.s, x.l]), ...uploaded];
      uploaded = [];
      pendingId = '';
      removeFiles(files).catch(() => {});
      const code = editing.code;
      const goneId = editing.id;
      pieces = pieces.filter((p) => p.id !== goneId);
      renderList();
      closeForm();
      say(listStatus, `${code} törölve.`, 'is-ok');
    } catch (err) { fail(formStatus, err); }
    setBusy(false);
  });

  // ---- indulás ----
  (async () => {
    if (!session) { show('login'); return; }
    who.textContent = session.email;
    try { await enter(); } catch (err) {
      show('login');
      if (!(err instanceof ApiError)) say(loginStatus, explain(err), 'is-error');
      else if (err.status !== 401) say(loginStatus, explain(err), 'is-error');
      else keep(null);
    }
  })();
})();
