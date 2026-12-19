# 🥃 Mycohol

**Mycohol** is a cross-platform Progressive Web App (PWA) for rating, tracking, and ranking whisky, beer, wine, and other drinks with friends — plus managing your home bar and discovering cocktails you can make right now. Built to run **100% free** on modern web stacks and installable permanently on iOS, Android, Windows, and macOS without an App Store subscription.

---

## ✨ Features

- **Responsive 5-Tab Navigation:** Top bar on desktop and fixed bottom bar on mobile with **Baza · Ranking · Barek · Grupy · Profil**.
- **Drink Catalog & Multi-Select Filtering (`Baza`):**
  - Add and browse whisky, beer, wine, and other drinks stored in Supabase (`drinks`).
  - Multi-select filters across every dimension: **Category**, **Style / Whisky Type**, **Whisky Region** (*Islay, Speyside, Highlands, Lowlands, Campbeltown, Islands, Kentucky, Tennessee*), **Origin (Country)**, and **Whisky Age** (*10+, 12+, 15+, 18+, NAS*).
  - Live search by name/brand, multi-criteria sorting (newest, name, brand, price, ABV%), and one-click **+ Barek / W barku** toggle.
- **Dual Rating Modes (Simple + Multi-Category Pro):**
  - **Simple Mode (0–10):** Quick weighted system (`Taste 70%`, `Power/Finish 12.5%`, `Aroma 12.5%`, `Design 5%`) with proportional weight rebalancing, overall-only toggle, automatic `1–6` tier, and **Value for Money** score.
  - **Pro Mode (0–100):** Automatically adapts to drink category — **Whisky** (4×25), **Beer / BJCP** (24+6+40+10+20), **Wine / WSET** (5+25+45+25), plus a universal fallback for other spirits — with category-specific 100-point interpretations.
  - Extra tasting metadata saved in `ratings.details`: **Serving style** (`serving_style`), **Would buy again** (`would_buy_again`), tasting notes, and full edit/delete support with custom confirmation modals.
- **Flavor Profile Radar Chart (`recharts`):** Live 8-axis radar chart (*Fruity, Dessert, Woody, Earthy, Smoky, Chemical, Chemesthesis, Organic*) paired with expandable whisky flavor note tags, plus lightweight category-tailored flavor tags for beer, wine, and other drinks.
- **Home Bar & Cocktail Matcher (`Barek`):**
  - **Moje butelki:** Track bottles in `user_bar` by status (*Mam w barku*, *Wypite*, *Chcę spróbować / Wishlist*) with quick rating access.
  - **Składniki:** Manage owned ingredients (`user_ingredients`) grouped into *Alkohole, Soki, Mixery, Syropy, Dodatki*, with subtype-accurate auto-matching from bottles currently in your bar.
  - **Co mogę zrobić?:** Priority-aware cocktail matching that separates **Ready (100% or missing only garnish/extras)**, **Almost ready (1–2 juices/mixers/syrups missing, base alcohol owned)**, and **Missing base alcohol**, complete with full recipe modals (proportions, glass type, preparation).
- **Leaderboards & Excel Export (`Ranking`):**
  - Switch between **Global**, **Group**, and **My ratings**, filter by category, sort by average score, value for money, price, or date, and toggle **Full list / TOP 10 / DOWN 10**.
  - One-click **Export CSV** (UTF-8 BOM, `;` delimiter, Polish decimal comma) and **Copy row for Excel** (TSV) on every rating.
- **Groups, Tasting Sessions & Friends (`Grupy | Znajomi`):**
  - Create private groups with 6-character invite codes & `?join=CODE` invite links, create/edit/delete group tasting sessions, and compare member scores side by side.
  - Search users by `username`, send/accept/reject friend requests (`friendships`), view friend stats and recent ratings — with private email addresses never shown publicly.
- **User Profiles & Activity Heatmap (`Profil`):** Editable `username` and `bio`, personal stats, a GitHub-style tasting activity heatmap (`12 / 26 / 52 weeks`), and full rating history with edit, delete, and Excel copy.

---

## 🛠️ Tech Stack & Structure

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19 + TypeScript + Vite |
| **Charts & Icons** | `recharts` (`RadarChart`) + `lucide-react` |
| **Styling** | Modular CSS in `src/styles/` (dark amber theme, zero inline styles) |
| **PWA** | `vite-plugin-pwa` (installable on iOS, Android & Desktop) |
| **Backend & DB** | Supabase (PostgreSQL with Row Level Security) |
| **Auth** | Supabase Auth (Email/Password) |
| **Hosting** | Vercel / Netlify / Cloudflare Pages (Free Tier) |

```text
src/
├── components/   # React UI components (.tsx only)
├── styles/       # Modular component & global stylesheets (.css only)
├── lib/          # Supabase client & data access (drinks, ratings, profile, groups, bar, cocktails, friends)
└── utils/        # Scoring engine, Excel TSV export & whisky classifier
```

---

## 🚀 Getting Started

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Create a `.env.local` file in the project root:
   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
   ```

3. **Run locally:**
   ```bash
   npm run dev
   ```

4. **Available scripts:**
   - `npm run dev` — start the Vite dev server
   - `npm run build` — type-check (`tsc -b`) and build production bundle + PWA assets
   - `npm run preview` — preview the production build locally
   - `npm run lint` — run `oxlint`

---

## 📊 Scoring System Overview

All ratings are normalized to a `0–100` scale in the database so leaderboards stay consistent across modes and drink categories.

### Simple Mode (Full weights)

```text
points_10       = (design * 0.05) + (taste * 0.70) + (power * 0.125) + (smell * 0.125)
normalized      = points_10 * 10
value_for_money = round((points_10^2 / price) * 9, 2)
```

- **Tier (1–6):** `< 3 → 1`, `< 5 → 2`, `< 7 → 3`, `< 8 → 4`, `< 9.5 → 5`, `≤ 10 → 6`

### Pro Mode (0–100)

- **Whisky:** Nose (0–25) + Taste (0–25) + Finish (0–25) + Balance (0–25)
  - `< 51` Below scale · `51–59` Better mixed · `60–66` Satisfactory for beginners · `67–75` Worth exploring · `76–89` Very good · `90–95` Wonderful · `96+` Outstanding
- **Beer (BJCP-inspired):** Aroma (0–24) + Appearance (0–6) + Flavor (0–40) + Mouthfeel (0–10) + Overall (0–20)
  - `< 50` Weak · `50–59` Average · `60–69` Good · `70–79` Very good · `80–89` Great · `90+` Outstanding
- **Wine (WSET-inspired):** Appearance (0–5) + Nose (0–25) + Palate (0–45) + Finish (0–25)
  - `< 70` Below average · `70–79` Acceptable · `80–84` Good · `85–89` Very good · `90–94` Outstanding · `95+` Classic
- **Other categories (fallback):** Aroma (0–25) + Taste (0–35) + Finish (0–20) + Balance/Overall (0–20)

---

## 🗺️ Roadmap

- [x] Core project specification & Supabase PostgreSQL schema (with RLS)
- [x] Scoring engine (`scoring.ts`), multi-category Pro modes (Whisky, Beer BJCP, Wine WSET) & Excel TSV/CSV export
- [x] Flavor profile radar chart (`recharts`) & category-specific flavor notes
- [x] Supabase Auth (Email/Password) & PWA manifest/service worker (`vite-plugin-pwa`)
- [x] Drink catalog with multi-select filters (style, whisky type/region/age, country), search & sorting
- [x] Home Bar (`user_bar`), Ingredients inventory (`user_ingredients`) & priority-aware Cocktail Matcher
- [x] Groups, tasting sessions (create/edit/delete), invite codes & Global/Group/Personal leaderboards
- [x] Friends system (`friendships`) with username search, requests & friend rating profiles
- [x] User profile page with GitHub-style activity heatmap & full rating edit/delete
- [ ] Import script for legacy beer ranking spreadsheet (111+ entries)
- [ ] Optional Google OAuth & client-side WebP photo uploads

---

## 📝 License

Private / personal project for friends & tasting nights.
