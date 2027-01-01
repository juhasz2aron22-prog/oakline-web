# OAKLINE weboldal

Statikus, többnyelvű (HU / FR / DE / RO) céges oldal saját generátorral.

- Szövegek: `locales/<nyelv>.json`
  (sima szóközzel és sima kötőjellel írhatók: a sortörés szabályait a generátor teszi hozzá – gondolatjel és törtvonal
  nem kerül sor elejére, az „e-mail” szó nem törik ketté, franciául a `: ; ? !` előtt nem törik a sor)
- Termékek: `data/products.json` · gyakori méretek: `data/catalog.json`
  (a termékek `supply` mezője: `stock` = állandó kínálat, gyakori méretekkel, az összeállítóban választható – fotó kötelező;
  `order` = megrendelésre beszerzett fafaj, csak érdeklődni lehet rá; `ask` = az „egyéb fafaj” lehetőség. A Termékek oldalon
  mind egy futó sorban áll. A megnevezett fafajok kártyája egyforma felépítésű: tiszta kép, a sarkában a kínálat jele
  („Állandó kínálat” vagy „Megrendelésre”), alatta a név és a latin név (`botanical`, elmaradhat), leírás, szín,
  felhasználás – a `desc`, `colour`, `uses` szöveg mind a négy nyelven kötelező.
  Az „egyéb fafaj” kártyája más: egyetlen magas, képes hivatkozás a sor végén. Akinek még nincs fotója (`image`), annál a
  fa színárnyalata áll a kép helyén egyszínű mezőként, „Jellemző színárnyalat” felirattal (`tone`, pl. `"#d9bc9f"`).
  Fotó pótlása: a kép WebP-ben az `src/assets/img/` mappába
  `<név>-640.webp`, `<név>-1200.webp`, `<név>-1800.webp` néven (a szám a kép szélessége képpontban; a 640-es kötelező, a
  másik kettő az éles képhez ajánlott), az `image` mezőbe csak a `<név>` kerül (méret és kiterjesztés nélkül), a kép
  leírása (`imgAlt`) pedig a négy nyelvi fájlba – a `tone` ezután már nem kell. A `pieces: true` fafajok választhatók
  egyedi darabnál – ez a négy (oak, walnut, acacia, other) az adatbázisban is rögzített, a build ellenőrzi.
  A főoldal „Fafajok” része a `products.json`-ból áll össze: az állandó kínálat fafajai képes csempén, a megrendelésre
  beszerzettek neve alattuk egy sorban – ezt nem kell külön átírni.
  Ha a fafajok listája változik, a mondatokba írt felsorolást viszont át kell írni mind a négy nyelven: `meta.description`,
  `hero.sub`, `products.stockText`, `about.p1`.)
- A gyakori méretek szűrője (Termékek oldal) a `data/catalog.json` soraiból áll össze: minden fafaj, típus, méret és
  szárítás egy-egy választógomb, új sor felvételekor nincs vele külön teendő. A `×` jelet tartalmazó méret
  (keresztmetszet, pl. `100 × 100`) a sima vastagságok alatt külön sorba kerül; a gombokon csak a szám áll, a
  mértékegység (mm) a csoport felirata mellett. Ami a többi választás mellett nem kapható, az halvány; ha egy már
  bejelölt gombnak nem marad sora, magától lekapcsol – gombokkal így nem lehet üres listába jutni (a felolvasóprogramnak
  ilyenkor külön sor mondja meg, mi kapcsolt le: `catalog.dropped`).
  A kereső a beírt szavakat oszloponként érti (`site.js`: `state`): ami ugyanarra az oszlopra vonatkozik, abból bármelyik
  megfelel („27, 32”), a különböző oszlopok szavai egymást szűkítik („tölgy 52”). Érti a hétköznapi írásmódot is:
  „52-es”, „100*100”, „27-40” (tól–ig), vessző, mondatvégi pont, kötőszó („27 és 32”).
  A táblázat oszlopai szűrés közben nem mozdulnak: minden fejlécben rejtve ott áll az oszlop összes értéke (`c-sizer`).
  A táblázat nem a képernyő, hanem a saját helye szélessége szerint vált kártyás nézetre (`@container bench`, a
  betűmérethez mérve) – így nagyobb alapbetűnél sem csúszik az összeállító doboza alá; nyomtatásban mindig táblázat.
- A találatszám szövege (`catalog.results`) nyelvenként három alakban áll: `one` (1), `few` és `other` – a böngésző a nyelv
  szabálya szerint választ közülük (franciául „1 article”, románul 20-tól „de”: „26 de articole”). Magyarul és németül
  mindhárom ugyanaz; új nyelvnél mindhármat ki kell tölteni.
- Egyedi darabok: kétféleképp vihetők fel (lásd lent) – a bejelentkezős kezelővel az oldalon (`/kezelo/`),
  vagy mappából (`darabok/`, darabonként egy mappa fotókkal és kitöltött `adatok.txt`-vel)
- Cégadatok, címek, űrlap-végpont: `data/site.json`
- Dizájn és működés: `src/assets/`
- Megérkezés horgonnyal (pl. `/termekek/#kereso`): a hivatkozott részt a szkript tartja a helyén, amíg a látogató maga
  nem görget (`site.js` eleje: `aim`, `keep` – a lap magasságának minden változása után, még a kirajzolás előtt újra a
  helyére igazít). A böngésző saját kiegyenlítése ezért minden nyilvános oldalon ki van kapcsolva
  (`html{overflow-anchor:none}` – a kezelőben megmarad: `kezelo.css`), a sima görgetés pedig csak a látogató saját
  ugrásainál él (`html.is-smooth`, a szkript adja, ha az oldal már végleges; ekkor az igazítás végleg leáll).
  Újratöltéskor és visszalépéskor az oldal oda és úgy áll vissza, ahol és ahogy a látogató otthagyta. Ezt az
  előzmény-bejegyzés őrzi (`history.state`): a lap helyét (`y`, és a tartalomhoz kötve: melyik rész kezdődött a képernyő
  felső harmadában vagy följebb, és a lap ahhoz képest hol állt – `a`, `o`; így akkor is ugyanaz a tartalom áll vissza,
  ha közben fölötte más lett a lap magassága, például rövidebb a kosár), a méretlista szűrőjét (`f`) és a darabok
  fafaj-szűrőjét (`pf`). A böngésző saját visszaállítása erre nem elég pontos (a lap alja közelében száz-kétszáz
  képponttal feljebb állt meg), a szűrőt pedig újratöltéskor kiüríti. A feljegyzés görgetés és szűrés közben, ritkítva
  íródik (`later`: legfeljebb 400 ezredmásodpercenként); az oldal elhagyásakor csak a még le nem írt változás kerül be,
  újramérés nélkül. Az élő darablista szakaszának magasságát a munkamenet-tároló őrzi (oldalanként és
  szélességenként), és a darabok megérkezéséig előre lefoglaljuk (`settle`).
  Ablakméret-váltáskor, elforgatáskor ugyanaz a szövegblokk marad ugyanott a fejléc alatt (`look`, a `resize` kezelője).
  Ha betöltés után magasságot váltó új rész kerül az oldalra: a változást a szkriptnek kell kiegyenlítenie (ahogy a
  `settle` teszi), és sima görgetés közben ne fusson azonnali, programozott görgetés, mert a kettő összeadódik.
  A képek helye mindenütt előre le van foglalva (szélesség és magasság, vagy képarány a stíluslapban) – új képdoboznál
  erre figyelni kell, különben a kép megérkezésekor megugrik alatta a lap.
- Betűk: amíg a saját betűk (Manrope, Inter) megérkeznek, a gépen lévő Arial (Linuxon Liberation Sans, Androidon Roboto)
  áll a helyükön, a saját betűk szélességére és sormagasságára igazítva (`site.css` eleje: `Inter Fallback`,
  `Manrope Fallback`) – így a betűk megérkezésekor a sorok nem törnek át, a lap nem mozdul. Az igazítás mért érték;
  betűcsere esetén újra kell mérni. Ugyanezért a szövegszélességek em-ben állnak, nem ch-ben: a ch a pótbetű nullás
  számjegyéhez igazodna (1ch = 0,6309em az Internél, 0,642em a Manropénál – új szélességnél így kell átszámolni).

```
npm install
npm run build        # éles építés a dist/ mappába
```

Próba-építés egy próbacímre (a keresők elől rejtve):

```
PREVIEW_URL=https://pelda.github.io/oakline-web npm run build
```

## Egyedi darabok kezelője (bejelentkezős, telefonról is)

Az oldal `/kezelo/` címén belépés után lehet darabot felvenni, fotót feltölteni, állapotot váltani; amit ott
elmentesz, az a nyilvános oldalon azonnal látszik, újraépítés nélkül. A háttér (belépés, adattábla, képtároló)
egy Supabase projekt; a jogosultságokat a `supabase/egyedi-darabok.sql` állítja be.

- Bekapcsolás lépésről lépésre: `KEZELO-BEALLITAS.md`
- Kapcsoló: `data/site.json` → `pieces.supabaseUrl` és `pieces.supabaseKey` (csak a nyilvános, „publishable” kulcs!).
  Amíg üres, a kezelő oldala csak annyit ír ki, hogy nincs bekapcsolva, és az oldal a mappás megoldást használja.
- Kipróbálás fiók nélkül, a saját gépen: `node tools/kezelo-proba.mjs` → `http://localhost:8129/kezelo/`
  (a háttér utánzata; az adat a memóriában él, a próba-belépés a `.proba/belepes.txt` fájlban van)
- A beállítófájl próbája valódi Postgres-motoron: `tools/sql-proba.mjs` (a fájl elején áll, hogyan indul).
  Ha a `supabase/egyedi-darabok.sql` változik, ezt újra le kell futtatni.
- Kód: `src/assets/js/kezelo.js`, `src/assets/css/kezelo.css`, a felület a `build.mjs` végén készül;
  a nyilvános oldal betöltője a `src/assets/js/site.js` „Egyedi darabok élőben” része.

## Egyedi darabok feltöltése mappából

Darabonként egy mappa a `darabok/` alatt: a mappa neve a darab azonosítója (pl. `D-03`),
benne a fotók és a kitöltött `adatok.txt` (minta: `darabok/_SABLON/`). A részletes,
nem műszaki leírás: `darabok/OLVASS-EL.txt`.

```
feltoltes.cmd          # dupla kattintás: ellenőriz, képet méretez, épít, rákérdez, feltölt
npm run feltolt        # ugyanez parancssorból
npm run darabok        # csak ellenőrzés és helyi építés, feltöltés nélkül
```

- A beolvasó: `tools/darabok.mjs`; a feltöltő: `feltolt.mjs`.
- Az adatlap `Mező: érték` sorokból áll, a `#` kezdetű sort a program nem olvassa. Több sorban csak a
  Megjegyzés és a Megnevezés folytatódhat. Amit a beolvasó nem tud hová tenni (ismeretlen sor, hiányzó
  kettőspont, elírt mezőnév, kétszer megadott mező eltérő értékkel), az hiba, és megállítja a feltöltést –
  semmi nem marad ki szó nélkül. A rejtett (`Állapot: rejtett`) darab lehet félkész, az csak figyelmeztetés.
- A fotókat az `ffmpeg` méretezi át (640 és 1200 képpont széles WebP, adatok nélkül) az
  `src/assets/img/unique/` mappába, `<azonosító>-<sorszám>-<szélesség>.webp` néven.
- A `darabok/.allapot.json` jegyzi, melyik darabnak készített képet a feltöltő. Levett vagy rejtett darabnál
  csak az ott szereplő darabok képeit törli: ami kézzel került az `unique/` mappába, ahhoz nem nyúl.
  Rejtett darab képei csak akkor törlődnek, ha az eredeti fotók a mappájában vannak (különben nem lehetne
  őket újra elkészíteni) – ha nincsenek, a képek a közvetlen címükön elérhetők maradnak, és a feltöltő szól.
- A sima `npm run build` nem igényel `ffmpeg`-et: az adatlapokból és a már átméretezett képekből dolgozik.
- Amíg a `darabok/` mappában nincs kitöltött darab, a `data/unique.json` mintadarabjai látszanak.
- Sorrend: elérhető → foglalt → elkelt; azonos állapoton belül a kiemeltek elöl, utána azonosító szerint.
- A feltöltés célja a `data/site.json` → `publish` részében van (most a próbaoldal). A közzététel a `.pages/`
  munkamappán át megy (a tároló `gh-pages` ága). Ha a projekt mappáját átnevezték, áthelyezték vagy
  lemásolták, a feltöltő a `.pages/` mappát magától újra létrehozza. A végleges tárhelyhez a `feltolt.mjs`
  „közzététel” részét kell hozzáigazítani.
- Biztonsági mentés: feltöltés után a `darabok/` adatlapjai és az átméretezett képek külön mentésbe (commit)
  kerülnek, és felmennek a tárolóba. Ha a felküldés elmarad (például nincs internet), a következő feltöltés
  pótolja. Figyelem: a mentés felküldésekor az aktuális ág minden, még fel nem küldött commitja felmegy vele
  (ha nincs felküldésre váró mentés, a feltöltő az ágról semmit nem küld fel). Ha a tárolóban újabb változat
  van, mint a gépen, a feltöltő szól, és semmit nem ír felül.
- **Mi kerül a tárolóba, és mi nem.** A tároló nyilvános. A `darabok/` mappából kizárólag a
  `darabok/OLVASS-EL.txt` és a `darabok/<mappa>/adatok.txt` fájlok kerülnek bele (`.gitignore`) – az adatlapok
  a teljes szövegükkel: a rejtett darabokéi és a `#` kezdetű sorok is. Bizalmas adat (beszerzési ár, eladó
  neve) ezért ne kerüljön adatlapra. Az eredeti fotók és a mappában lévő minden más fájl a gépen marad.
- Próba másik mappából: `OAKLINE_DARABOK=<mappa> node feltolt.mjs --helyben`. Ilyenkor a feltöltő `--helyben`
  nélkül sem tesz közzé, és mentést sem készít. Az átméretezett képek ekkor is az `src/assets/img/unique/`
  mappába kerülnek: próba után ürítsd ki a próbamappát, és futtasd le még egyszer – a feltöltő a próbamappa
  állapotfájlja alapján letörli a próbadarabok képeit (másét nem).
