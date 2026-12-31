# Solstice — Bilingual Architectural Monograph Template

A white-label, bilingual (**English LTR** / **Persian RTL**) contemporary architectural website template built with **Astro 7**, **Tailwind CSS v4**, **GSAP + ScrollTrigger**, **Lenis**, and **Sveltia CMS**.

Designed with a luminous **Dawn / Dusk** dual-palette system (sunlit ivory, coastal powder-sky, velvet plum, and twilight navy), signature arched framing motifs, pinned bidirectional horizontal storytelling, interactive SVG floor plans, URL-synced portfolio filtering, and zero runtime bloat.

---

## Quick Start

```bash
npm install
npm run dev       # Local development server
npm run check     # Astro & TypeScript diagnostics
npm run build     # Production static build to dist/
npm run preview   # Preview production build
```

---

## Branch Review with sidebranch

[sidebranch](https://sidebranch.dev/) previews other branches in isolated git worktrees on their own dev servers, then compares them side by side or as blend/onion diffs without touching your current working tree. Project settings live in `.sidebranch.json`.

### Setup

1. Install the [sidebranch browser extension](https://chromewebstore.google.com/detail/sidebranch/ljgndbomggclpkejggdhocihphhhdhig) in Chrome or Edge (or serve the widget yourself in dev-only markup with `<script src="http://localhost:49400/widget.js" defer></script>`).
2. Start the daemon from the repository root:

   ```bash
   pnpm dlx sidebranch start
   ```

3. Open the compare view at <http://localhost:49400/shell>, or open your own dev server on `localhost` and use the bottom-right pill to pick a branch for pane A or B.

The first time a pane loads a branch, sidebranch runs `pnpm install` inside that pane's worktree; later switches reuse it until the lockfile changes.

### Configuration notes

`.sidebranch.json` is written around how sidebranch spawns child processes:

- Astro ignores `PORT`, so `dev` runs `astro.mjs` directly with `--port {port} --host 127.0.0.1`, giving each pane its own port.
- sidebranch spawns commands without a shell, so on Windows `pnpm` / `pnpm.cmd` cannot be launched directly. `install` uses Node's `spawnSync` with `shell: true` to run `pnpm install`, which works on Windows, macOS, and Linux.
- Keep `"ready": { "path": "/" }` unless the app needs another route to report readiness.

### Commands

```bash
pnpm dlx sidebranch start     # daemon + compare view at http://127.0.0.1:49400
pnpm dlx sidebranch doctor    # check config, environment, and daemon status
pnpm dlx sidebranch stop      # stop daemon and pane dev servers
pnpm dlx sidebranch clean     # remove pane worktrees (stored in ~/.sidebranch)
```

Panes live outside the repo under `~/.sidebranch/`. Git cannot check out a branch in a pane while it is already checked out in your main working tree, so keep your current branch on your normal dev server and use the panes for the branches you want to compare it with.

---

## White-Label Rebranding Guide

### 1. Rebrand via Sveltia CMS (`/admin/`)

All brand metadata, Dawn/Dusk color tokens, preloader timing, page editorial copy, UI labels, projects, and floor plan metadata live in typed files under `src/content/`.

- Open `/admin/` in production or via Sveltia's **Local Repository** workflow.
- Update **Site Settings** (`src/content/settings/site.json`) for your practice name, Tehran/regional address, phone, WhatsApp URL, license, coordinates, socials, and SEO defaults.
- Update **Theme & Motion** (`src/content/settings/theme.json`) to tune Dawn and Dusk palette tokens, preloader duration, or arch motif flags.
- Edit **Pages**, **Projects** (`en/` + `fa/`), and **Floor Plans** directly in the CMS.

### 2. Local Git Workflow (No Proxy Required)

Sveltia CMS supports **direct local repository editing** in Chromium browsers (Chrome, Edge) using the File System Access API—no local proxy server or `local_backend` flag is needed.

1. Run `npm run build && npm run preview` (or serve `dist/`).
2. Navigate to `/admin/`.
3. Choose **Work with Local Repository** and select your local `solstice/` folder.
4. Sveltia reads and writes directly to `src/content/` and `src/assets/images/`. Review changes with `git diff` and commit normally.

### 3. Configure the GitHub Backend

For hosted team editing, replace the placeholder repository in `public/admin/config.yml`:

```yaml
backend:
  name: github
  repo: YOUR_ORG/YOUR_REPO
  branch: main

site_url: https://your-studio-domain.com
display_url: https://your-studio-domain.com
```

Update `site` in `astro.config.mjs` to match your production domain so sitemaps and canonical URLs stay accurate.

---

## Custom Persian Font Swap

Solstice bundles free, self-hosted Fontsource variable and editorial fonts out of the box:

- **English**: `Instrument Serif` (display, with `Bodoni Moda Variable` fallback), `Archivo Variable` (body), `Pinyon Script` (accent)
- **Persian (RTL)**: `Parastoo Variable` (display), `Estedad Variable` (body), `Amiri` (literary accent)

To swap in licensed commercial Persian families (**Peyda**, **Dana**, or **IRANSansX**):

1. Place your `.woff2` files in `public/fonts/` (or import an internal npm package).
2. Declare `@font-face` rules in `src/styles/global.css`.
3. Update the `:root[dir="rtl"]` variables (or set `customFonts` in `src/content/settings/theme.json`):

```css
:root[dir="rtl"] {
  --f-display: "Peyda", "Parastoo Variable", serif;
  --f-body: "IRANSansX", "Estedad Variable", sans-serif;
  --f-accent: "Dana", "Amiri", serif;
}
```

> **Typography note:** Keep `letter-spacing: 0` across all RTL Persian rules (`:root[dir="rtl"]`) so cursive character joining is never broken.

---

## Vendor-Agnostic Inquiry Providers

Contact and project dossier forms submit through `src/lib/form.ts` with session-backed UTM attribution (`src/lib/utm.ts` under `sessionStorage` key `solstice_utm`).

Configure the provider in `src/content/settings/site.json` (`contact`):

| Provider | Setting | Notes |
| --- | --- | --- |
| Demo Mode | `"demoMode": true` | Validates locally and displays demo confirmation with no external requests. |
| Generic JSON | `"formProvider": "generic"` | Sends a `POST` JSON payload with `submittedAt` + UTM fields to `formEndpoint`. |
| Formspree | `"formProvider": "formspree"` | Sends JSON with `_replyto` and `_subject` to your Formspree URL. |
| Web3Forms | `"formProvider": "web3forms"` | Uses `accessKey` and posts to `https://api.web3forms.com/submit`. |
| Custom Webhook | `"formProvider": "webhook"` | Posts structured JSON to Zapier, Make, n8n, or your studio CRM endpoint. |

---

## Replacing Placeholder Photography & Floor Plans

- **Photography:** Replace the images in `src/assets/images/` with your licensed architectural studio photography (matching the filenames referenced in `src/content/` or updating them via Sveltia CMS). Astro automatically generates responsive AVIF and WebP variants via Sharp at build time.
- **Floor Plans:** Replace the vector blueprints in `public/plans/*.svg` (`viewBox="0 0 1200 800"` recommended) and adjust room schedules and percentage hotspot coordinates in `src/content/floor-plans/{en,fa}/*.json`.

---

## Project Structure

```text
solstice/
├── astro.config.mjs          # Astro 7, EN/FA i18n, Sharp, Sitemap, Tailwind v4
├── public/
│   ├── admin/                # Static Sveltia CMS loader & config.yml
│   ├── favicon.svg
│   └── plans/                # Architectural SVG blueprints
├── src/
│   ├── assets/images/        # Build-time optimized architectural photography
│   ├── content.config.ts     # Astro 7 Zod collection schemas
│   ├── content/              # Bilingual JSON & Markdown managed by Sveltia CMS
│   ├── lib/                  # i18n, media, projects, utm, and form helpers
│   ├── styles/global.css     # Fontsource imports, Dawn/Dusk tokens, RTL & arch rules
│   ├── components/           # Chrome, home chapters, project & plan UI
│   ├── layouts/              # BaseLayout with Lenis/GSAP & theme bootstrap
│   ├── views/                # Shared EN/FA page view templates
│   └── pages/                # Default EN routes and /fa/* RTL routes
```

---

## Verification

Run type/template checks and a production build before deployment:

```bash
npx astro check
npm run build
```

All animations respect `prefers-reduced-motion: reduce`, forms use progressive `:user-invalid` validation with accessible ARIA feedback, and `<dialog>` modals contain scroll chaining natively without locking root document overflow.
