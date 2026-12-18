# Matchyo

**Find your people. Build together.**

Matchyo is an AI-powered hackathon teammate discovery and matching platform. Participants join a hackathon, complete a short structured AI interview, review their generated profile, and receive transparent, explained teammate recommendations from people in the same event.

Built for the Fireworks Ultra-fast Buildathon (Indie track).

> **Status:** foundation and authentication. The landing page, routing, styling tokens, Supabase client and email/password authentication (sign-up, login, logout, persistent sessions, protected routes) are in place. The database schema, hackathons, the AI interview, matching, connections and the admin dashboard have not been implemented yet.

See [`PROJECT_BRIEF.md`](PROJECT_BRIEF.md) for the full product scope.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, React Router |
| Backend platform | Supabase (PostgreSQL, Auth, Row Level Security) |
| Runtime AI | Fireworks AI (server-side only) |
| Deployment | Vercel |
| Linting | oxlint |

## Getting started

Requirements: Node.js 22 or later (developed on Node 24) and npm.

```bash
npm install
cp .env.example .env.local   # then fill in your Supabase values
npm run dev
```

The app runs at http://localhost:5173.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the Vite development server |
| `npm run build` | Type-check (`tsc -b`) and build for production into `dist/` |
| `npm run lint` | Lint with oxlint |
| `npm run typecheck` | Type-check with `tsc -b` |
| `npm test` | Run unit and component tests (Vitest, no network) |
| `npm run test:integration` | Run auth tests against the live Supabase project in `.env.local` (creates one `matchyo-e2e-<timestamp>@example.com` test account per run) |
| `npm run preview` | Preview the production build locally |

## Authentication

Matchyo uses Supabase Auth with email and password.

| Route | Access |
|---|---|
| `/` | Public |
| `/login`, `/signup` | Signed-out users only; signed-in users are redirected to the dashboard |
| `/dashboard` | Signed-in users only; others are redirected to `/login` and returned afterwards |

- `src/auth/AuthProvider.tsx` mirrors the Supabase session via `onAuthStateChange`. Sessions persist in `localStorage` and are restored on reload.
- Route guards are a navigation convenience, not a security boundary. Data access will be enforced with Row Level Security.
- Email confirmation is currently disabled in the Supabase project. If it is re-enabled, sign-up shows a "check your inbox" message instead of signing the user in.

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | Browser | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser | Supabase publishable (public) key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Privileged Supabase access for trusted server functions |
| `FIREWORKS_API_KEY` | Server only | Fireworks AI runtime inference |

Only `VITE_`-prefixed variables are bundled into browser code. Never give a secret a `VITE_` prefix, and never commit `.env` files.

## Project structure

```
api/              Server-side Vercel functions (reserved; Fireworks calls go here)
public/           Static assets
src/
  app/            Router and root layout
  auth/           Auth context, provider, route guards, validation and error mapping
  components/     Reusable UI components
  lib/            Environment access and Supabase browser client
  pages/          Page-level components
  test/           Test setup
```

## Fireworks Nexus vs. Fireworks AI

These two have different roles:

- **Fireworks Nexus** is part of the *development workflow*: Claude Code uses it as its coding-agent model routing layer. It is not called by the application.
- **Fireworks AI** is the *runtime AI service* used by the deployed Matchyo app for the structured interview, profile extraction, embeddings and match explanations. All calls are made server-side.

## Security notes

- Browser code uses only the Supabase URL and publishable key; data access is enforced with Row Level Security.
- The service-role key and Fireworks API key are used only in server-side functions.
- Match scores will be computed deterministically; LLMs generate explanations only, grounded in confirmed profile data.
