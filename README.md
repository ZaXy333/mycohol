# 🥃 Mycohol

**Mycohol** is a cross-platform Progressive Web App (PWA) for rating, tracking, and ranking whisky, beer, wine, and other drinks with friends. Built to run **100% free** on modern web stacks — installable permanently on iOS, Android, Windows, and macOS without an App Store subscription.

---

## ✨ Features

- **Dual Rating Modes:**
  - **Simple Mode (0–10):** Quick, weighted rating system aligned with traditional tasting spreadsheets (`Taste 70%`, `Power/Finish 12.5%`, `Aroma 12.5%`, `Design 5%`). Only taste is required — omitted fields dynamically rebalance weights. Also supports an overall-only mode, an automatic `1–6` tier, and a **Value for Money** score.
  - **Pro Mode (0–100):** Industry-inspired breakdown (*Nose / Taste / Finish / Balance* for whisky, 0–25 each) with a 100-point quality interpretation, separate bottle design rating, and optional reference scores (such as Whiskybase).
- **Interactive Flavor Wheel Selector:** Color-coded aroma & taste note picker covering 8 main categories (*Fruity, Dessert, Woody, Earthy, Smoky, Chemical, Chemesthesis, Organic*) tailored for whisky tasting notes.
- **Group Tastings & Rankings:** Create private groups via invite code, host tasting sessions, compare member scores side by side, and browse **Global / Group / Personal** leaderboards (*TOP 10 / DOWN 10*).
- **User Profiles & Activity Heatmap:** Custom avatars, bios, personal rating history, and a GitHub-style 365-day tasting activity heatmap.
- **Excel Export (TSV / CSV):** One-click **Copy row for Excel** button generates a tab-separated row ready for `Ctrl+V` straight into your personal spreadsheet (with Polish decimal comma support).
- **Extensible Drink Catalog:** Start with whisky, beer, and wine, and easily add new categories and user-submitted bottles.

---

## 🛠️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React + TypeScript + Vite |
| **Styling** | Clean, modular CSS (dark mode, amber/gold accents, no inline styles) |
| **PWA** | `vite-plugin-pwa` (installable on iOS, Android & Desktop) |
| **Backend & DB** | Supabase (PostgreSQL with Row Level Security) |
| **Auth** | Supabase Auth (Email/Password + optional Google OAuth) |
| **Storage** | Supabase Storage (client-side WebP compression) |
| **Hosting** | Vercel / Netlify / Cloudflare Pages (Free Tier) |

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

All ratings are normalized to a `0–100` scale in the database so leaderboards stay consistent across modes.

### Simple Mode (Full weights)

```text
points_10       = (design * 0.05) + (taste * 0.70) + (power * 0.125) + (smell * 0.125)
normalized      = points_10 * 10
value_for_money = round((points_10^2 / price) * 9, 2)
```

- **Tier (1–6):** `< 3 → 1`, `< 5 → 2`, `< 7 → 3`, `< 8 → 4`, `< 9.5 → 5`, `≤ 10 → 6`

### Pro Mode (Whisky 100-pt interpretation)

- **< 51:** Below scale
- **51–59:** Better mixed with something
- **60–66:** Satisfactory for beginners
- **67–75:** Worth exploring
- **76–89:** Very good
- **90–95:** Wonderful
- **96+:** Outstanding

---

## 🗺️ Roadmap

- [x] Core project specification & Supabase PostgreSQL schema (with RLS)
- [x] Scoring engine (`scoring.ts`), Excel TSV export, and `RatingForm` UI
- [x] Interactive whisky `FlavorWheelSelector`
- [x] Supabase client integration & Email/Password Auth (`AuthScreen`)
- [x] PWA manifest, icons & service worker (`vite-plugin-pwa`)
- [ ] Drinks catalog & saving ratings to Supabase
- [ ] Groups, tasting sessions & invite codes
- [ ] Profile page with GitHub-style activity heatmap
- [ ] Import script for legacy beer ranking spreadsheet (111+ entries)
- [ ] Optional Google OAuth & WebP photo uploads

---

## 📝 License

Private / personal project for friends & tasting nights.
