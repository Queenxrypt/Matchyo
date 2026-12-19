# Matchyo

**Find your people. Build together.**

Matchyo is an AI-powered hackathon teammate discovery and matching platform. Participants join a hackathon, complete a short structured AI interview, review their generated profile, and receive transparent, explained teammate recommendations from people in the same event.

Built for the Fireworks Ultra-fast Buildathon (Indie track).

> **Status:** foundation, authentication, and hackathon discovery and membership. Sign-up, login, persistent sessions, protected routes, hackathon listings (public discovery, details, joining, My Hackathons) and internal admin listing management are in place, backed by the first Supabase migrations and Row Level Security. Listings start empty and are added by administrators. The AI interview, matching, connections and the monitoring side of the admin dashboard have not been implemented yet.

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
| `npm run test:integration` | Run auth tests against the live Supabase project in `.env.local` (creates two `matchyo-e2e-<timestamp>@example.com` test accounts per run, one for the auth suite and one for the hackathon suite) |
| `npm run preview` | Preview the production build locally |

## Database

The schema lives in version-controlled SQL files in [`supabase/migrations/`](supabase/migrations). Apply them in filename order in the Supabase SQL Editor (each file lists what it creates):

1. `0001_profiles_and_admin_roles.sql` — profiles (one per account, created by a sign-up trigger) and admin roles
2. `0002_hackathons.sql` — hackathon listings and joinability helpers
3. `0003_hackathon_memberships.sql` — per-hackathon memberships (unique per user per hackathon)
4. `0004_row_level_security.sql` — RLS policies for all tables and explicit least-privilege table grants

No hackathon listings are seeded: discovery starts empty and administrators add real listings through the admin pages.

Granting the first administrator is done manually with SQL (there is no admin signup or client-side promotion path):

```sql
-- Find your user ID first:
select id, email from auth.users where email = 'your-email';
-- Then grant:
insert into public.admin_roles (user_id) values ('<your-user-id>');
```

## Authentication

Matchyo uses Supabase Auth with email and password.

| Route | Access |
|---|---|
| `/`, `/hackathons`, `/hackathons/:slug` | Public; published listings are readable signed out |
| `/login`, `/signup` | Signed-out users only; signed-in users are redirected to the dashboard |
| `/dashboard`, `/my-hackathons` | Signed-in users only |
| `/admin/hackathons` and sub-routes | Administrators only (explicit `admin_roles` grant) |

- `src/auth/AuthProvider.tsx` mirrors the Supabase session via `onAuthStateChange`. Sessions persist in `localStorage` and are restored on reload. Admin status is read from the `admin_roles` table per signed-in user.
- Route guards are a navigation convenience, not a security boundary. Data access is enforced with Row Level Security: participants manage only their own membership rows, drafts and listing writes are admin-only, and joining is blocked for unpublished, closed, deadline-passed or ended hackathons at the database level.
- Email confirmation is currently disabled in the Supabase project. If it is re-enabled, sign-up shows a "check your inbox" message instead of signing the user in.

## Hackathon listings and membership

- Discovery (`/hackathons`) shows published listings; each card links to a details page with event dates, application/submission deadlines, prizes (only when set), tracks, required integrations, eligibility and the official link.
- Joining requires an account; a signed-out visitor on a details page is sent to login and returned afterwards. Joining adds the participant to that hackathon's pool; duplicate memberships are rejected by a database constraint. Leaving a hackathon is not implemented in this stage (no client delete path exists).
- Times are stored in UTC (`timestamptz`) and displayed in the viewer's local time zone; when an organiser specifies an event time zone (stored per listing), times are also shown in that zone (e.g. a 07:59 UTC deadline is shown as 08:59 WAT).
- Joining on Matchyo does not register you with the organiser; the interface says so on every details page.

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
  hackathons/     Hackathon data access, pure logic (dates, joinability, forms) and errors
  lib/            Environment access, database types and the Supabase browser client
  pages/          Page-level components (pages/admin for admin screens)
  test/           Test setup and helpers
supabase/
  migrations/     Version-controlled SQL migrations (applied via the SQL Editor)
```

## Fireworks Nexus vs. Fireworks AI

These two have different roles:

- **Fireworks Nexus** is part of the *development workflow*: Claude Code uses it as its coding-agent model routing layer. It is not called by the application.
- **Fireworks AI** is the *runtime AI service* used by the deployed Matchyo app for the structured interview, profile extraction, embeddings and match explanations. All calls are made server-side.

## Security notes

- Browser code uses only the Supabase URL and publishable key; data access is enforced with Row Level Security.
- The service-role key and Fireworks API key are used only in server-side functions.
- Match scores will be computed deterministically; LLMs generate explanations only, grounded in confirmed profile data.
