(() => {
  const doc = document.documentElement;
  doc.classList.add('js');

  // fejléc: a hero fölött átlátszó, görgetés után tömör
  const header = document.querySelector('.site-header');
  const onScroll = () => header.classList.toggle('is-solid', window.scrollY > 40);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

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

  // megjelenés görgetésre (a hajtás feletti tartalom azonnal látszik)
  const reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
    }), { rootMargin: '0px 0px -8% 0px' });
    reveals.forEach((el) => io.observe(el));
    setTimeout(() => reveals.forEach((el) => { if (el.getBoundingClientRect().top < innerHeight) el.classList.add('is-in'); }), 600);
  } else reveals.forEach((el) => el.classList.add('is-in'));

  // fűrészáru-kereső: szabad szavas keresés + szűrők a táblázat sorain
  const cat = document.getElementById('cat-filters');
  if (cat) {
    const norm = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    const rows = [...document.querySelectorAll('#cat-table tbody tr')];
    rows.forEach((tr) => { tr._text = norm(tr.textContent); });
    const q = document.getElementById('c-q');
    const selects = [...cat.querySelectorAll('select')];
    const count = document.getElementById('cat-count');
    const none = document.getElementById('cat-none');
    const reset = document.getElementById('cat-reset');
    const table = document.getElementById('cat-table');
    const more = document.getElementById('cat-more');
    const SHORT = 10; // szűrés nélkül ennyi sor látszik
    let showAll = false;
    const apply = () => {
      const words = norm(q.value).split(/\s+/).filter(Boolean);
      const filtering = !!q.value || selects.some((s) => s.value);
      const cut = !showAll && !filtering;
      let n = 0;
      rows.forEach((tr) => {
        const ok = selects.every((s) => !s.value || tr.dataset[s.dataset.filter] === s.value) && words.every((w) => tr._text.includes(w));
        if (ok) n++;
        tr.hidden = !ok || (cut && n > SHORT);
      });
      count.textContent = count.dataset.tpl.replace('{n}', n);
      none.hidden = n > 0;
      table.hidden = n === 0;
      reset.hidden = !filtering;
      more.hidden = !cut || n <= SHORT;
    };
    more.addEventListener('click', () => { showAll = true; apply(); });
    apply();
    cat.hidden = false;
    cat.addEventListener('input', apply);
    cat.addEventListener('submit', (e) => e.preventDefault());
    reset.addEventListener('click', () => { cat.reset(); apply(); q.focus(); });
  }

  // egyedi darab több fotóval: a kis képre kattintva az lesz a nagy kép
  document.querySelectorAll('.piece-thumbs').forEach((box) => box.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const main = box.closest('.piece').querySelector('figure img');
    const small = btn.querySelector('img');
    main.src = small.src;
    main.srcset = small.srcset;
    box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  }));

  const openTarget = () => {
    const target = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (target && target.classList.contains('species')) target.querySelector('details').open = true;
  };
  openTarget();
  window.addEventListener('hashchange', openTarget);

  // fejléc: méretlista-számláló, ha van már tétel a listán
  const navList = document.getElementById('nav-list');
  const updateNavList = () => {
    let n = 0;
    try { n = (JSON.parse(localStorage.getItem('oakline-list')) || []).length; } catch { /* nincs tároló */ }
    navList.hidden = !n;
    navList.querySelector('span').textContent = n;
  };
  updateNavList();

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

  // méretlista: a böngészőben tárolt ajánlatkérő lista (megadott vagy egyedi méretű tételek)
  let list = null;
  const dataEl = document.getElementById('ml-data');
  if (dataEl) {
    const D = JSON.parse(dataEl.textContent);
    const KEY = 'oakline-list';
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
    const save = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* privát mód */ } updateNavList(); };
    const num = (n, d = 2) => new Intl.NumberFormat(doc.lang, { maximumFractionDigits: d }).format(n);
    const describe = (i) => (i.mode === 'unique'
      ? `${D.s.uniqueLabel} ${i.id}: ${[D.species[i.species], D.kinds[i.kind], i.size].filter(Boolean).join(', ')}`
      : describeTimber(i));
    const describeTimber = (i) => [
      D.species[i.species], D.types[i.type],
      i.mode === 'custom' ? `${[i.t, i.w, i.l].filter(Boolean).join(' × ')} mm` : `${i.size} mm`,
      i.mode === 'custom' ? null : D.dryings[i.drying],
    ].filter(Boolean).join(', ');
    const units = { m3: D.s.unitM3, m2: 'm²', pcs: D.s.unitPcs };
    const qty = (i) => `${num(i.qty)} ${units[i.unit]}`;
    // köbméter: m³ közvetlenül; m² × vastagság; darab × egyedi méret. Ami nem számolható, null.
    const volume = (i) => {
      if (i.unit === 'm3') return i.qty;
      const thick = i.mode === 'custom' ? i.t : (/^\d+$/.test(i.size) ? Number(i.size) : 0);
      if (i.unit === 'm2') return thick ? i.qty * thick / 1000 : null;
      return i.mode === 'custom' && i.t && i.w && i.l ? (i.t * i.w * i.l / 1e9) * i.qty : null;
    };
    list = {
      lines: () => load().map((i) => `${describe(i)} – ${qty(i)}${i.mode === 'custom' ? ` (${D.s.customBadge})` : ''}`),
      clear: () => save([]),
    };

    const b = document.getElementById('builder');
    if (b) {
      const box = document.getElementById('mylist');
      const tbody = box.querySelector('tbody');
      const status = b.querySelector('.form-status');
      const stdBox = b.querySelector('.b-std');
      const customBox = b.querySelector('.b-custom');
      const stdRadio = b.querySelector('[name=mode][value=std]');
      let syncUnique = () => {};

      const fillSizes = () => {
        const sizes = D.items.filter((i) => i.species === b.species.value && i.type === b.type.value);
        b.size.replaceChildren(...sizes.map((i) => new Option(`${i.size} mm – ${D.dryings[i.drying]}`, `${i.size}|${i.drying}`)));
        stdRadio.disabled = !sizes.length;
        if (!sizes.length) b.mode.value = 'custom';
        // gerendánál nincs vastagság, a m² nem értelmezhető
        const m2 = b.unit.querySelector('[value=m2]');
        m2.disabled = b.type.value === 'beam';
        if (m2.disabled && b.unit.value === 'm2') b.unit.value = 'm3';
        toggle();
      };
      const toggle = () => {
        const custom = b.mode.value === 'custom';
        stdBox.hidden = custom;
        customBox.hidden = !custom;
      };
      const render = () => {
        const items = load();
        tbody.replaceChildren(...items.map((i, idx) => {
          const tr = document.createElement('tr');
          const name = document.createElement('td');
          name.textContent = describe(i);
          if (i.mode === 'custom') {
            const badge = document.createElement('span');
            badge.className = 'custom-badge';
            badge.textContent = D.s.customBadge;
            name.append(badge);
          }
          const q = document.createElement('td');
          q.textContent = qty(i);
          const act = document.createElement('td');
          act.className = 'cat-act';
          const rm = document.createElement('button');
          rm.type = 'button'; rm.className = 'cat-pick'; rm.textContent = D.s.remove;
          rm.addEventListener('click', () => { const l = load(); l.splice(idx, 1); save(l); render(); });
          act.append(rm);
          tr.append(name, q, act);
          return tr;
        }));
        const m3 = items.reduce((s, i) => s + (volume(i) ?? 0), 0);
        const rest = (u) => items.reduce((s, i) => s + (volume(i) === null && i.unit === u ? i.qty : 0), 0);
        const parts = [m3 ? `${num(m3)} m³` : '', ...['m2', 'pcs'].map((u) => (rest(u) ? `${num(rest(u))} ${units[u]}` : ''))].filter(Boolean).join(' + ');
        const truck = D.truck && m3 ? ` – ${D.s.truckHint.replace('{n}', num(m3 / D.truck, 1))}` : '';
        box.querySelector('.mylist-total').textContent = items.length ? `${D.s.total}: ${parts}${truck}` : '';
        box.querySelector('.mylist-empty').hidden = items.length > 0;
        box.querySelector('.mylist-table').hidden = !items.length;
        box.querySelector('.mylist-foot').hidden = !items.length;
        syncUnique();
      };

      b.species.addEventListener('change', fillSizes);
      b.type.addEventListener('change', fillSizes);
      b.querySelectorAll('[name=mode]').forEach((r) => r.addEventListener('change', toggle));
      b.addEventListener('submit', (e) => {
        e.preventDefault();
        const custom = b.mode.value === 'custom';
        const n = (el) => Math.max(0, Number(el.value) || 0);
        const item = { species: b.species.value, type: b.type.value, mode: custom ? 'custom' : 'std', qty: n(b.qty), unit: b.unit.value };
        if (custom) Object.assign(item, { t: n(b.t), w: n(b.w), l: n(b.l) });
        else { const [size, drying] = b.size.value.split('|'); Object.assign(item, { size, drying }); }
        if (!item.qty || (custom ? !item.t : !item.size)) {
          status.textContent = D.s.invalid; status.className = 'form-status is-error';
          (custom && !item.t ? b.t : b.qty).focus();
          return;
        }
        status.textContent = '';
        save([...load(), item]);
        b.qty.value = '';
        render();
      });
      document.getElementById('mylist-clear').addEventListener('click', () => { save([]); render(); });
      document.getElementById('mylist-print').addEventListener('click', () => { doc.classList.add('print-list'); window.print(); });
      window.addEventListener('afterprint', () => doc.classList.remove('print-list'));
      // „Megadott méretek” link a terméknél: a fafaj előre kiválasztva
      document.querySelectorAll('a[data-species]').forEach((a) => a.addEventListener('click', () => {
        b.species.value = a.dataset.species; b.mode.value = 'std'; fillSizes();
      }));
      // egyedi darabok: egy kattintással a listára; ami már rajta van, azt jelezzük
      const uniqueBtns = [...document.querySelectorAll('[data-unique]')];
      syncUnique = () => {
        const ids = new Set(load().filter((i) => i.mode === 'unique').map((i) => i.id));
        uniqueBtns.forEach((btn) => {
          const on = ids.has(btn.dataset.unique);
          btn.disabled = on;
          btn.textContent = on ? btn.dataset.added : btn.dataset.add;
          btn.hidden = false;
        });
      };
      uniqueBtns.forEach((btn) => btn.addEventListener('click', () => {
        const li = btn.closest('.piece');
        save([...load(), { mode: 'unique', id: btn.dataset.unique, species: li.dataset.sp, kind: btn.dataset.kind, size: btn.dataset.size, qty: 1, unit: 'pcs' }]);
        render();
      }));
      const pf = document.getElementById('piece-filter');
      if (pf) {
        pf.hidden = false;
        pf.addEventListener('click', (e) => {
          const f = e.target.closest('button');
          if (!f) return;
          pf.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === f)));
          document.querySelectorAll('.piece').forEach((p) => { p.hidden = !!f.dataset.f && p.dataset.sp !== f.dataset.f; p.classList.add('is-in'); });
        });
      }
      document.querySelectorAll('[data-pick]').forEach((btn) => btn.addEventListener('click', () => {
        const d = btn.closest('tr').dataset;
        b.species.value = d.species; b.type.value = d.type;
        b.mode.value = 'std';
        fillSizes();
        b.size.value = `${d.size}|${d.drying}`;
        status.textContent = '';
        b.scrollIntoView({ block: 'center' });
        b.qty.focus({ preventScroll: true });
      }));
      b.hidden = false; box.hidden = false;
      fillSizes(); render();
    }
  }

  // űrlap
  const form = document.getElementById('inquiry');
  if (!form) return;
  const summary = document.getElementById('list-summary');
  const listLines = list ? list.lines() : [];
  if (summary && listLines.length) {
    summary.querySelector('ul').replaceChildren(...listLines.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
    summary.hidden = false;
  }
  const status = form.querySelector('.form-status');
  const say = (msg, cls) => { status.textContent = msg; status.className = `form-status field-wide ${cls || ''}`; };

  // az „Ajánlatot kérek” gombok a címben viszik a terméket (?p=oak) és a tételnagyságot (?v=truck)
  const params = new URLSearchParams(location.search);
  for (const [param, field] of [['p', form.product], ['v', form.volume]]) {
    const opt = [...field.options].find((o) => o.dataset.key && o.dataset.key === params.get(param));
    if (opt) field.value = opt.value;
  }
  if (params.get('m')) form.message.value = params.get('m').slice(0, 300); // a keresőből választott tétel

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form.website.value) return; // robotcsapda
    let firstBad = null;
    form.querySelectorAll('[required]').forEach((el) => {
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
      body += `\n\n${summary.querySelector('h2').textContent}:\n${listLines.map((l) => `- ${l}`).join('\n')}`;
      data.list = listLines;
    }
    const subject = `${form.dataset.subject} – ${data.company}`;

    if (form.dataset.endpoint) {
      const btn = form.querySelector('[type=submit]');
      const txt = btn.textContent;
      btn.disabled = true; btn.textContent = form.dataset.sending;
      try {
        const res = await fetch(form.dataset.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ ...data, subject, lang: doc.lang }) });
        if (!res.ok) throw new Error(res.status);
        form.reset(); say(form.dataset.success, 'is-ok');
        if (list) { list.clear(); summary.hidden = true; }
      } catch { say(form.dataset.error, 'is-error'); }
      btn.disabled = false; btn.textContent = txt;
    } else {
      location.href = `mailto:${form.dataset.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      say(form.dataset.mailto, 'is-ok');
    }
  });
})();
