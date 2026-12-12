<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Outfits By KD — Custom E-Commerce Store & Admin Console

Full-stack Pakistani contemporary apparel storefront and admin console built with React, Vite, Express, TypeScript, Tailwind CSS, and SQLite (`sql.js`).

View in AI Studio: https://ai.studio/apps/338a7c61-4403-4ef2-a1dd-6de418d3254b

## Run Locally

**Prerequisites:** Node.js >= 20

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and configure any secrets you need (such as `MY_GEMINI_KEY` or `GEMINI_API_KEY` for the server-side AI Website Editor):
   ```bash
   cp .env.example .env
   ```
3. Start development server (Express + Vite on port `3000`):
   ```bash
   npm run dev
   ```

## Production Build

```bash
npm run build
npm start
```
