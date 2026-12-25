# OAKLINE weboldal

Statikus, többnyelvű (HU / FR / DE / RO) céges oldal saját generátorral.

- Szövegek: `locales/<nyelv>.json`
- Termékek: `data/products.json` · megadott méretek: `data/catalog.json`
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
