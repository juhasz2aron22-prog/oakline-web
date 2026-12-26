# OAKLINE weboldal

Statikus, többnyelvű (HU / FR / DE / RO) céges oldal saját generátorral.

- Szövegek: `locales/<nyelv>.json`
- Termékek: `data/products.json` · megadott méretek: `data/catalog.json`
- Egyedi darabok: `darabok/` – darabonként egy mappa fotókkal és kitöltött `adatok.txt`-vel (lásd lent)
- Cégadatok, címek, űrlap-végpont: `data/site.json`
- Dizájn és működés: `src/assets/`

```
npm install
npm run build        # éles építés a dist/ mappába
```

Próba-építés egy próbacímre (a keresők elől rejtve):

```
PREVIEW_URL=https://pelda.github.io/oakline-web npm run build
```

## Egyedi darabok feltöltése

Darabonként egy mappa a `darabok/` alatt: a mappa neve a darab azonosítója (pl. `D-03`),
benne a fotók és a kitöltött `adatok.txt` (minta: `darabok/_SABLON/`). A részletes,
nem műszaki leírás: `darabok/OLVASS-EL.txt`.

```
feltoltes.cmd          # dupla kattintás: ellenőriz, képet méretez, épít, rákérdez, feltölt
npm run feltolt        # ugyanez parancssorból
npm run darabok        # csak ellenőrzés és helyi építés, feltöltés nélkül
```

- A beolvasó: `tools/darabok.mjs`; a feltöltő: `feltolt.mjs`.
- A fotókat az `ffmpeg` méretezi át (640 és 1200 képpont széles WebP, adatok nélkül) az
  `src/assets/img/unique/` mappába. Az eredeti képek nem kerülnek a tárolóba (`.gitignore`).
- A sima `npm run build` nem igényel `ffmpeg`-et: az adatlapokból és a már átméretezett képekből dolgozik.
- Amíg a `darabok/` mappában nincs kitöltött darab, a `data/unique.json` mintadarabjai látszanak.
- A feltöltés célja a `data/site.json` → `publish` részében van (most a próbaoldal). A végleges
  tárhelyhez a `feltolt.mjs` „közzététel” részét kell hozzáigazítani.
