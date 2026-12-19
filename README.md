# AuraCash

A peer-to-peer personal credit platform. One verified account can **borrow** (request cash, compare lender offers,
repay on schedule) and **lend** (browse reviewed requests, make offers, track repayments).

- **Web:** React 19 + TypeScript + Tailwind CSS 4 (Vite), React Router, TanStack Query
- **API:** Node 22 + Express 5 + TypeScript, PostgreSQL, Zod validation
- **Auth:** phone OTP (MSG91 / Twilio), email OTP (SMTP), Google OAuth (OIDC + PKCE), Sign in with Apple

All dashboard figures, transactions and notifications come from database records. There is no demo data, seed data
or simulated delivery: sign-in methods without credentials are disabled and reported as such.

## Quick start (local)

```bash
cp .env.example .env          # then fill OTP_SECRET, DATA_ENCRYPTION_KEY, DATABASE_URL and at least one sign-in method
npm install
npm run dev                   # API on :8080 + web on :5173 (Vite proxies /api)
```

Open http://localhost:5173. Migrations run automatically when the API starts (or `npm run migrate`).

To review KYC and requests you need an admin. Sign in once, then:

```bash
npm run admin -- grant you@example.com
```

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | API (watch mode) and web dev server together |
| `npm run build` | Type-checks and builds the web app (`dist/`) and API (`server/dist/`) |
| `npm start` | Runs the built API, which also serves the built web app |
| `npm test` | API integration tests against PostgreSQL (`TEST_DATABASE_URL`, default `postgres://postgres@127.0.0.1:5432/auracash_test`; the test DB is wiped) |
| `npm run migrate` | Applies pending SQL migrations |
| `npm run admin -- grant/revoke <email or phone>` | Grants or revokes the admin role |

## Production

```bash
docker build -t auracash .
docker run --env-file .env -p 8080:8080 auracash
```

Run behind HTTPS with `NODE_ENV=production`, `APP_ORIGIN=https://auracash.in` and `TRUST_PROXY=true`.
See [docs/CONFIGURATION.md](docs/CONFIGURATION.md) for every integration and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design, workflows and security model.
