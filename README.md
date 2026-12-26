# Trading Journal Dashboard — self-hosted migration

This is a migration of the supplied Muse Spaces source to a self-hosted React + Express application. The existing dashboard, CSV importer, trade CRUD, screenshot attachment flow, account settings and Duke coaching UI are retained. Muse-specific RPC, blob, inference and build integrations are replaced with a private Express API, local persistent storage and configurable OpenAI-compatible inference.

## Private access

The application uses a single shared private access password (no public registration). The password is checked server-side and successful logins receive an HTTP-only, SameSite=Strict, 12-hour session cookie. Set `PRIVATE_ACCESS_PASSWORD` and `SESSION_SECRET` in the hosting provider's secret environment settings. Use a password of at least 14 characters and a random session secret of at least 32 characters. Never put secrets in frontend code or commit `.env`.

## Local development

Requirements: Node.js 20+ and npm.

```bash
cp .env.example .env
# Set PRIVATE_ACCESS_PASSWORD and SESSION_SECRET in .env
npm install
npm run dev
```

In a second terminal run `npx vite --config vite.config.ts --host 0.0.0.0`. The API runs on port 3000 and Vite proxies `/api` to it. For a local-only default, the API accepts password `local-dev` only when `NODE_ENV` is not `production` and no password is configured.

## Production

The included `render.yaml` describes a single Render web service with a persistent disk. The Express server serves the Vite production build and API from one origin. Configure `PRIVATE_ACCESS_PASSWORD`, `SESSION_SECRET` and optionally `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` in Render. Persistent disk is required because SQLite and screenshots are stored under `DATA_DIR`.

The Render blueprint uses a paid persistent-disk service. A free ephemeral filesystem is not suitable for this app's database or uploaded screenshots.

## Database and personal data

A new SQLite database is created automatically on first start. The supplied source ZIP intentionally does not include the live database or personal screenshots, and its Notion seed files are empty placeholders. Import your own trade history from the dashboard's Sync tab after deployment. Back up the `data/` directory regularly.

## Duke AI

The deterministic coaching analytics work without an AI key. Free-text questions require an OpenAI-compatible API key configured server-side. No key is bundled with this source. AI requests contain the journal context prepared by the existing client coach code; avoid uploading sensitive information if you do not want it sent to your configured AI provider.

## Important security note

This is single-password private access, not individual user accounts. Anyone who knows the shared password can access the same journal. Use a strong unique password, keep the URL unlisted, rotate the password if it is shared, and do not expose the database directory publicly.
