# Mycohol — Specyfikacja Projektu

## 1. Założenia i Tech Stack (100% Free Tier)
* **Nazwa aplikacji:** Mycohol
* **Typ aplikacji:** PWA (Progressive Web App) — instalowalna na stałe na iOS, Android i PC (Windows/macOS) bez App Store i bez 7-dniowego wygasania.
* **Frontend:** React + TypeScript + Vite + czyste pliki CSS (bez inline styles).
* **Backend / Baza / Auth / Storage:** Supabase (PostgreSQL, osobny darmowy projekt).
  * Auth: E-mail + hasło + opcjonalnie Google OAuth.
  * Storage: Kompresja zdjęć w przeglądarce do WebP przed uploadem (opcjonalnie na końcu MVP).
* **Hosting:** Vercel / Netlify / Cloudflare Pages (darmowy tier).
* **Cel:** 5–10 użytkowników, używanie raz na kilka dni.

## 2. System Oceniania (Tryb Prosty + Tryb Pro)
Każda ocena zapisywana jest w bazie ze znormalizowanym wynikiem `normalized_score` (0–100), aby rankingi działały spójnie niezależnie od trybu i typu trunku.

### Tryb Prosty (skala 0–10, zgodna z arkuszem `Full` w Excelu)
* Wymagany jest wyłącznie **Smak** (jeśli użytkownik pominie inne pola, wagi przeliczają się proporcjonalnie). Możliwy też przełącznik „Tylko ocena ogólna”.
* **Główne wagi (z arkusza `Full`):**
  * `smak`: **70%** (`0.70`)
  * `moc` (finisz/moc): **12.5%** (`0.125`)
  * `zapach`: **12.5%** (`0.125`)
  * `design`: **5%** (`0.05`)
* **Dodatkowe wyliczenia:**
  * `normalized_score` = `points_10 * 10` (skala 0–100).
  * `tier_rating` (skala 1–6): `<3 -> 1`, `<5 -> 2`, `<7 -> 3`, `<8 -> 4`, `<9.5 -> 5`, `<=10 -> 6`.
  * `value_for_money` (Jakość do ceny, jeśli podano cenę > 0): `round((points_10^2 / price) * 9, 2)`.

### Tryb Pro (skala 0–100, standardy branżowe)
* **Whisky:** Zapach (0–25), Smak (0–25), Finisz (0–25), Balans/Charakter (0–25) + osobna ocena butelki `bottle_design` (0–10, nie wchodzi do noty) + opcjonalna poglądowa ocena `whiskybase_score`.
  * **Interpretacja skali 100-punktowej (funkcja wykładnicza):**
    * `< 51`: Poniżej skali
    * `51–59`: Lepiej z czymś wymieszać
    * `60–66`: Zadowalające dla początkujących
    * `67–75`: Warte poznania
    * `76–89`: Bardzo dobre
    * `90–95`: Wspaniałe
    * `96+`: Wybitne
  * **Koło aromatyczno-smakowe (tagi `details.notes`):**
    * *Owocowe:* wiśnie, gruszki, jabłka, agrest, brzoskwinia, poziomki, czarne jagody, jeżyny, ananas, banan, mango, melon, cytryna, grejpfrut, pomarańcza, skórka pomarańczy, rodzynki, śliwki, figi, kompot.
    * *Deserowe:* ciastko maślane, keks, sernik, tort kremowy, mleczna czekolada, gorzka czekolada, kakao, wanilia, budyń, marcepan, miód, karmel.
    * *Drzewne:* dąb, cedr, żywica, mokry papier, tytoń, kokos, migdały, orzechy włoskie.
    * *Ziemiste:* mokre kamienie, ziemia, piwniczność, wodorosty, ostrygi, sól.
    * *Dymne:* dym z ogniska, wędzarnia, smoła, spalone zapałki.
    * *Chemiczne:* siarka, rozpuszczalnik, etanol, jodyna, szpital, mydliny, guma.
    * *Chemestezja:* palenie, pikantność, ściąganie, chłód.
    * *Organiczne:* garbowana skóra, masło, wosk, goździki, herbata, mięta, skoszona trawa, drożdżowy, siano, zbożowy, warzywny, kwiatowy, olej, kawa.
* **Piwo:** Aromat (0–24), Wygląd/Piana (0–6), Smak (0–40), Odczucie w ustach (0–10), Ogólne wrażenie (0–20).
* **Wino:** Kolor/Wygląd (0–5), Aromat/Bukiet (0–25), Smak/Struktura (0–45), Finisz/Potencjał (0–25).
* **Rozszerzalność:** Możliwość łatwego dodawania kolejnych kategorii alkoholi bez zmiany struktury bazy (JSONB w polu `details`).

## 3. Główne Funkcje (MVP)
1. **Autoryzacja i Profil Użytkownika:**
   * Nick, awatar, krótki opis, lista ocenionych trunków.
   * **Heatmap aktywności (styl GitHub):** siatka 365 dni z liczbą ocen dodanych danego dnia.
2. **Baza Trunków + Import z Excela:**
   * Kategoria (`beer`, `whisky`, `wine`, + łatwe dodawanie nowych).
   * Pola: typ/styl, podanie (butelka/puszka/lane/inne), kraj, marka/destylarnia/browar, nazwa, cena (PLN), ABV%, opcjonalnie zdjęcie.
   * Możliwość zaimportowania dotychczasowych 111 piw z Excela (`piworanking`).
3. **Eksport do Excela (na pamiątkę):**
   * Przy każdej ocenie przycisk **„Kopiuj wiersz do Excela”** (kopiuje TSV rozdzielane tabulatorami w kolejności kolumn z arkusza `Full`: `Data | Nr | Typ | Podanie | Kraj | Marka | Nazwa | Cena | Procent | Design | Smak | Moc | Zapach`).
   * Opcja eksportu całej bazy ocen do `.csv` / `.xlsx`.
4. **Grupy i Sesje Degustacyjne:**
   * Tworzenie grup i dołączanie przez link/kod zaproszenia.
   * Post z degustacji w grupie: wybrana butelka, data, notatka, lista ocen wszystkich członków grupy.
5. **Rankingi i Widoki:**
   * Przełącznik: *Globalny / Grupowy / Mój prywatny*.
   * Sortowanie po: `punkty`, `jakość do ceny` (`value_for_money`), `cena`, `data`.
   * Widok **TOP 10 / DOWN 10**.

## 4. Schemat Bazy Danych (Supabase PostgreSQL + RLS)

```sql
-- Profile użytkowników (rozszerzenie auth.users)
create table profiles (
  id uuid references auth.users on delete cascade primary key,
  username text unique not null,
  avatar_url text,
  bio text,
  created_at timestamptz default now()
);

-- Katalog trunków (rozszerzalny o nowe kategorie)
create table drinks (
  id uuid default gen_random_uuid() primary key,
  category text not null, -- 'beer', 'whisky', 'wine', etc.
  style text,             -- np. 'Jasny Lager', 'IPA', 'Single Malt'
  serving text,           -- 'Butelka', 'Puszka', 'Lane', 'Inne'
  country text,
  brand text,
  name text not null,
  price numeric(10,2),
  abv numeric(5,2),       -- np. 5.00 lub 40.00
  image_url text,
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);

-- Grupy degustacyjne
create table groups (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  invite_code text unique not null,
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);

create table group_members (
  group_id uuid references groups(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  joined_at timestamptz default now(),
  primary key (group_id, user_id)
);

-- Wspólne sesje / posty w grupie
create table tasting_sessions (
  id uuid default gen_random_uuid() primary key,
  group_id uuid references groups(id) on delete cascade,
  drink_id uuid references drinks(id) on delete cascade,
  title text,
  notes text,
  tasted_at date default current_date,
  created_by uuid references profiles(id),
  created_at timestamptz default now()
);

-- Oceny użytkowników
create table ratings (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references profiles(id) on delete cascade not null,
  drink_id uuid references drinks(id) on delete cascade not null,
  session_id uuid references tasting_sessions(id) on delete set null,
  mode text not null check (mode in ('simple', 'pro')),
  normalized_score numeric(5,2) not null, -- 0.00 - 100.00
  details jsonb not null default '{}'::jsonb,
  comment text,
  created_at timestamptz default now()
);

-- Włączenie RLS (Row Level Security)
alter table profiles enable row level security;
alter table drinks enable row level security;
alter table groups enable row level security;
alter table group_members enable row level security;
alter table tasting_sessions enable row level security;
alter table ratings enable row level security;

-- Proste polityki na start: każdy może czytać, zalogowani mogą dodawać/edytować swoje
create policy "Public read profiles" on profiles for select using (true);
create policy "Users manage own profile" on profiles for all using (auth.uid() = id);

create policy "Public read drinks" on drinks for select using (true);
create policy "Auth insert drinks" on drinks for insert with check (auth.role() = 'authenticated');

create policy "Public read groups" on groups for select using (true);
create policy "Auth insert groups" on groups for insert with check (auth.role() = 'authenticated');

create policy "Public read group_members" on group_members for select using (true);
create policy "Auth manage own membership" on group_members for all using (auth.uid() = user_id);

create policy "Public read sessions" on tasting_sessions for select using (true);
create policy "Auth insert sessions" on tasting_sessions for insert with check (auth.role() = 'authenticated');

create policy "Public read ratings" on ratings for select using (true);
create policy "Users manage own ratings" on ratings for all using (auth.uid() = user_id);