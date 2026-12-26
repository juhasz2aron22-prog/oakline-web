# Az egyedi darabok kezelője – beállítás

A kezelő az oldal egy rejtett, jelszavas része (`…/kezelo/`). Belépés után telefonról vagy gépről lehet egyedi
darabot felvenni, fotót feltölteni, állapotot váltani, törölni. Amit ott elmentesz, az az oldalon azonnal látszik –
nem kell hozzá újraépíteni vagy feltölteni az oldalt.

Mivel az oldal kész fájlokból áll, a belépést, az adatokat és a fotókat egy külön háttérszolgáltatás tárolja
(Supabase). Ezt egyszer kell beállítani, kb. 15 perc. A fiókot és a jelszavakat csak te hozod létre – ezeket
senkinek (nekem se) ne add meg.

## Előbb ki szeretnéd próbálni?

Fiók nélkül is megnézheted, hogy működik:

```powershell
node tools/kezelo-proba.mjs
```

Ez a saját gépeden elindít egy próba-változatot: `http://localhost:8129/kezelo/`. A próba-belépés adatait a
`.proba/belepes.txt` fájlba írja. Itt minden adat csak a memóriában van, leállításkor elvész.

## A beállítás lépései

### 1. Projekt létrehozása

1. Nyisd meg a `supabase.com` oldalt, és hozz létre fiókot (az ingyenes csomag elég).
2. **New project** – név: pl. `oakline`.
3. **Region:** válaszd ezt: **Central EU (Frankfurt)**. Konkrét várost válassz, ne az általános „Europe”
   lehetőséget – az Unión kívülre is kerülhet, és később nem módosítható.
4. Az adatbázis-jelszót generáltasd, és tedd el a jelszókezelődbe. A kezelő használatához nem kell.

### 2. A beállítófájl futtatása

1. A bal oldali menüben: **SQL Editor** → **New query**.
2. Másold be a `supabase/egyedi-darabok.sql` fájl teljes tartalmát, majd **Run**.
3. A szerkesztő futtatás előtt figyelmeztethet, hogy a lekérdezés „destructive operation”-t tartalmaz.
   Ez rendben van: a fájl a saját, korábbi szabályait cseréli újra (`drop policy if exists`), adatot nem töröl.
   Hagyd jóvá.
4. Ha „Success” az eredmény, kész: létrejött az adattábla, a képtároló és a jogosultságok.

A fájl többször is lefuttatható, a meglévő adatokat nem bántja.

A fájl egy helyi próba-adatbázison (valódi Postgres-motoron, a szolgáltató környezetének utánzatával)
hibátlanul lefutott, a jogosultságai és a megkötései ellenőrizve vannak. Magánál a szolgáltatónál még nem
futott: ha ott mégis hibaüzenetet kapsz, másold ki a szövegét, és küldd el.

### 3. A nyilvános regisztráció kikapcsolása

**Authentication** → **Sign In / Providers** → kapcsold ki: **Allow new users to sign up** → mentés.

(Ha bekapcsolva maradna, akkor sem tudna más módosítani: írni csak az tud, akit az 5. lépésben felveszel.
Ettől még kapcsold ki.)

### 4. A saját felhasználód létrehozása

**Authentication** → **Users** → **Add user** → **Create new user**:

- e-mail cím: amivel be szeretnél lépni,
- jelszó: erős, a jelszókezelődből,
- **Auto Confirm User**: legyen bepipálva.

### 5. A felhasználó felvétele szerkesztőnek

**SQL Editor** → **New query**, másold be ezt, az e-mail címet írd át a sajátodra, majd **Run**:

```sql
insert into public.editors (user_id)
select id from auth.users where lower(email) = lower('IDE-A-BELEPESHEZ-HASZNALT-EMAIL')
on conflict do nothing;
select count(*) as szerkesztok from public.editors;
```

Csak a nagybetűs részt cseréld ki, **az aposztrófok maradjanak** a cím két oldalán – így: `lower('te@pelda.hu')`.
Ha lemaradnak, ezt a hibát kapod: `column "…" does not exist`.

Az eredményben a `szerkesztok` alatt legalább **1**-nek kell állnia. Ha 0, az e-mail cím nem egyezik
a 4. lépésben létrehozott felhasználóéval.

Ha később más is töltsön fel, a 4. és 5. lépést kell megismételni az ő címével.

### 6. A két nyilvános adat beírása az oldalba

A projekt beállításainál (**Project Settings** → **API Keys**, illetve a felső **Connect** gomb) két adat kell:

- **Project URL** – ilyen alakú: `https://xxxxxxxx.supabase.co`
- **Publishable key** – `sb_publishable_…` kezdetű

Ezeket írd be a `data/site.json` fájl `pieces` részébe:

```json
"pieces": {
  "supabaseUrl": "https://xxxxxxxx.supabase.co",
  "supabaseKey": "sb_publishable_…",
  "bucket": "pieces"
}
```

Ez a két adat nyilvános – az oldal forrásában bárki láthatja, ez így van rendjén.
**A „secret” kulcs soha ne kerüljön ide** (az építés hibával megáll, ha mégis az kerülne bele).

### 7. Az oldal feltöltése

Indítsd el a `feltoltes.cmd` fájlt. Ettől kezdve az oldal a kezelőből veszi az egyedi darabokat.

### 8. Kész

Nyisd meg: `<az oldal címe>/kezelo/` – lépj be, és vedd fel az első darabot az **Új darab** gombbal.
Telefonon érdemes a böngésző menüjéből a kezdőképernyőre tenni.

**A próbacímen** (amíg az oldal nem a saját domainjén fut) a belépés csak addig él, amíg a lap nyitva van:
újratöltés után újra be kell lépni. Ez szándékos – azon a gépnéven más oldalak is futhatnak, és a böngészőben
eltárolt belépést azok is elérnék. A végleges, saját címen a belépés megmarad.

## Hogyan működik a kezelő

- **Fotók:** telefonon a fényképezőt vagy a galériát kínálja fel. A képeket feltöltés előtt a böngésző
  lekicsinyíti, ezért gyors, és a fotó rejtett adatai (a készítés helye, a telefon típusa) nem kerülnek fel.
  Egy darabhoz legfeljebb hat fotó tartozhat, az első a főkép.
- **Állapot:** elérhető, foglalt, elkelt vagy rejtett. A listában egy mozdulattal váltható. A rejtett darab
  az oldalon nem látszik – így előre is felvihető, fotó nélkül is.
- **Sorrend az oldalon:** elöl az elérhetők, utánuk a foglaltak, végül az elkeltek; ezen belül a kiemeltek,
  majd a legújabbak. A főoldalon az első három elérhető darab látszik.
- **Más nyelvek:** a megjegyzés és a saját megnevezés franciául, németül és románul is megadható. Ami nincs
  kitöltve, az azon a nyelven nem jelenik meg; a méret, az állapot és az ár mindenhol látszik.
- **Mappás feltöltés:** amíg a kezelő be van kapcsolva, a `darabok/` mappa tartalma nem kerül az oldalra.
  Ha a `pieces` két adatát kitörlöd a `site.json`-ból, az oldal visszaáll a mappás megoldásra.

## Amit érdemes tudni

- **Ingyenes csomag:** 500 MB adat, 1 GB képtároló (ez több ezer fotó), havi 5 GB adatforgalom.
- **Szünetelés:** az ingyenes projekt egy hét tétlenség után leáll. A látogatók lekérései forgalomnak
  számítanak, de csendes időszakban előfordulhat. Ilyenkor az oldalon a darabok helyén ez áll: „Az egyedi
  darabok listája most nem érhető el”, az oldal többi része rendben működik. A szolgáltató felületén a
  **Restore project** gombbal indítható újra.
- **Ébren tartás:** hogy ez ne forduljon elő, a tárolóban egy időzített feladat naponta egyszer lekéri a
  darabok listáját (`.github/workflows/ebren-tartas.yml`, a GitHubon az **Actions** lapon látszik). Ha a
  lekérés egyszer nem sikerül, a GitHub e-mailben szól. Egy dologra kell figyelni: ha a tárolóban 60 napig
  semmi nem változik, a GitHub kikapcsolja az időzített feladatokat – erről is e-mailt küld, és az Actions
  lapon egy kattintással visszakapcsolható.
- **Jelszócsere, új munkatárs:** a szolgáltató felületén, az **Authentication → Users** résznél.
- **Adatkezelési tájékoztató:** a látogató böngészője a darabok listáját és fotóit a háttérszolgáltató
  szerveréről kéri le, így az ő IP-címe oda is eljut. Ezt a tájékoztatóban a tárhelyszolgáltató mellett
  fel kell tüntetni (a `data/site.json` „legal” részének kitöltésekor).
- **Mi véd?** A kezelő oldala bárki számára megnyitható, de belépés nélkül semmit sem lehet vele csinálni:
  hogy ki mit olvashat és írhat, azt a szolgáltató oldalán a beállítófájl szabályai döntik el
  (`supabase/egyedi-darabok.sql`). Írni csak a szerkesztőnek felvett felhasználó tud.
