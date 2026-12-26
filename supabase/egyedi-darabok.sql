-- OAKLINE – egyedi darabok: adattábla, jogosultságok és képtároló.
-- Egyszer kell lefuttatni a Supabase projekt SQL szerkesztőjében (SQL Editor → New query → Run).
-- Többször is lefuttatható: ami már megvan, azt nem rontja el.
-- A lépések leírása: KEZELO-BEALLITAS.md

-- ---------------------------------------------------------------------------
-- 1. Szerkesztők: csak az írhat, akinek a felhasználója itt szerepel.
--    (Így akkor sem tud senki más módosítani, ha a regisztráció véletlenül nyitva marad.)
-- ---------------------------------------------------------------------------
create table if not exists public.editors (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.editors enable row level security;
-- szabály szándékosan nincs rajta: az API-n keresztül senki sem olvashatja vagy írhatja

create or replace function public.is_editor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.editors e where e.user_id = (select auth.uid()));
$$;
-- csak bejelentkezett felhasználó kérdezheti meg (és csak a saját magáról kap választ)
revoke all on function public.is_editor() from public, anon;
grant execute on function public.is_editor() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Darabok
-- ---------------------------------------------------------------------------
create table if not exists public.pieces (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,29}$'),
  species    text not null check (species in ('oak', 'walnut', 'acacia', 'other')),
  kind       text not null check (kind in ('slab', 'plank', 'pair')),
  size       text not null check (char_length(size) between 1 and 80),
  drying     text check (drying in ('air', 'kiln')),
  status     text not null default 'available' check (status in ('available', 'reserved', 'sold', 'hidden')),
  price      text not null default '' check (char_length(price) <= 80),
  featured   boolean not null default false,
  note       jsonb not null default '{}'::jsonb check (jsonb_typeof(note) = 'object'),
  name       jsonb not null default '{}'::jsonb check (jsonb_typeof(name) = 'object'),
  photos     jsonb not null default '[]'::jsonb check (jsonb_typeof(photos) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.pieces enable row level security;
-- az azonosító kis- és nagybetűtől függetlenül egyedi (T-014 és t-014 nem lehet egyszerre)
create unique index if not exists pieces_code_lower on public.pieces (lower(code));

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists pieces_touch on public.pieces;
create trigger pieces_touch before update on public.pieces
  for each row execute function public.touch_updated_at();

-- A fotólista és a szövegek alakja. A kezelő mindig ilyet ír; ez a védelem arra való, hogy egy kézzel
-- (pl. a táblaszerkesztőben) elrontott érték se tudja megakasztani a nyilvános oldalt:
--  - fotó: legfeljebb 6, mindegyik { s, sw, l, lw }, az útvonal <darab azonosítója>/<10 jel>-<szélesség>.jpg
--  - megjegyzés és saját név: nyelvenként (hu, fr, de, ro) egy szöveg, legfeljebb 600, illetve 80 jel
--  - a méretben és az árban nincs sortörés vagy más vezérlőjel
create or replace function public.piece_photos_ok(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) > 6 then false
    else not exists (
      select 1
      from jsonb_array_elements(p) as e(x)
      where case
        when jsonb_typeof(x) <> 'object' then true
        else (x - array['s', 'sw', 'l', 'lw']) <> '{}'::jsonb
          or jsonb_typeof(x -> 'sw') is distinct from 'number'
          or jsonb_typeof(x -> 'lw') is distinct from 'number'
          or coalesce(x ->> 's', '') !~ '^[0-9a-f-]{36}/[0-9a-f]{10}-[0-9]{1,4}[.]jpg$'
          or coalesce(x ->> 'l', '') !~ '^[0-9a-f-]{36}/[0-9a-f]{10}-[0-9]{1,4}[.]jpg$'
      end
    )
  end;
$$;

create or replace function public.piece_texts_ok(t jsonb, lim integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(t) <> 'object' then false
    else (t - array['hu', 'fr', 'de', 'ro']) = '{}'::jsonb
      and not exists (
        select 1
        from jsonb_each(t) as e(k, v)
        where jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > lim
      )
  end;
$$;

-- a megkötést annak a nevében ellenőrzi az adatbázis, aki ír: a szerkesztőnek ezért futtatnia kell tudni a két függvényt
grant execute on function public.piece_photos_ok(jsonb), public.piece_texts_ok(jsonb, integer) to authenticated;

alter table public.pieces drop constraint if exists pieces_shape;
alter table public.pieces add constraint pieces_shape check (
  public.piece_photos_ok(photos)
  and public.piece_texts_ok(note, 600)
  and public.piece_texts_ok(name, 80)
  and size !~ '[[:cntrl:]]'
  and price !~ '[[:cntrl:]]'
);

-- Jogok: előbb mindent visszaveszünk (régebbi projektekben az alapbeállítás túl sokat ad), aztán csak a szükségeset adjuk meg.
-- A szerkesztők tábláját az API-n keresztül senki sem éri el.
revoke all on public.editors, public.pieces from anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select on public.pieces to anon;
grant select, insert, update, delete on public.pieces to authenticated;

-- a látogató csak a nem rejtett darabokat látja; a szerkesztő mindent lát és módosíthat
drop policy if exists "pieces_public_read"   on public.pieces;
drop policy if exists "pieces_editor_read"   on public.pieces;
drop policy if exists "pieces_editor_insert" on public.pieces;
drop policy if exists "pieces_editor_update" on public.pieces;
drop policy if exists "pieces_editor_delete" on public.pieces;

create policy "pieces_public_read" on public.pieces
  for select to anon, authenticated
  using (status <> 'hidden');

create policy "pieces_editor_read" on public.pieces
  for select to authenticated
  using ((select public.is_editor()));

create policy "pieces_editor_insert" on public.pieces
  for insert to authenticated
  with check ((select public.is_editor()));

create policy "pieces_editor_update" on public.pieces
  for update to authenticated
  using ((select public.is_editor()))
  with check ((select public.is_editor()));

create policy "pieces_editor_delete" on public.pieces
  for delete to authenticated
  using ((select public.is_editor()));

-- ---------------------------------------------------------------------------
-- 3. Képtároló: nyilvánosan olvasható, de csak szerkesztő tölthet fel vagy törölhet.
--    Csak JPEG kép mehet bele, fájlonként legfeljebb 3 MB (a kezelő ennél jóval kisebbre méretez).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pieces', 'pieces', true, 3145728, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "pieces_photos_editor_read"   on storage.objects;
drop policy if exists "pieces_photos_editor_insert" on storage.objects;
drop policy if exists "pieces_photos_editor_update" on storage.objects;
drop policy if exists "pieces_photos_editor_delete" on storage.objects;

create policy "pieces_photos_editor_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'pieces' and (select public.is_editor()));

create policy "pieces_photos_editor_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'pieces' and (select public.is_editor()));

create policy "pieces_photos_editor_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'pieces' and (select public.is_editor()))
  with check (bucket_id = 'pieces' and (select public.is_editor()));

create policy "pieces_photos_editor_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'pieces' and (select public.is_editor()));

-- az API azonnal vegye észre az új táblát és függvényeket
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- 4. Szerkesztő felvétele – EZT KÜLÖN, a felhasználó létrehozása UTÁN futtasd,
--    és az e-mail címet csak itt, a szerkesztőben írd át (ebbe a fájlba ne mentsd bele):
--
--    insert into public.editors (user_id)
--    select id from auth.users where lower(email) = lower('IDE-A-BELEPESHEZ-HASZNALT-EMAIL')
--    on conflict do nothing;
--    select count(*) as szerkesztok from public.editors;
--
--    Az aposztrófok maradjanak a cím két oldalán: lower('te@pelda.hu').
--    Az eredményben legalább 1-nek kell állnia. Ha 0, az e-mail cím nem egyezik a létrehozott felhasználóéval.
-- ---------------------------------------------------------------------------
