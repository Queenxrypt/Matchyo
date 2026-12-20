# Matchyo

**Find your people. Build together.**

Matchyo is an AI-powered hackathon teammate discovery and matching platform. Participants join a hackathon, complete a short structured AI interview, review and confirm their generated profile, and — once matching is built — receive transparent, explained teammate recommendations from people in the same event.

Built for the Fireworks Ultra-fast Buildathon (Indie track). See [`PROJECT_BRIEF.md`](PROJECT_BRIEF.md) for the full product scope.

## Status

**Implemented**

- Email/password authentication, persistent sessions and protected routes
- Hackathon discovery, details, joining and My Hackathons
- Internal admin listing management (create, edit, publish, unpublish)
- Event-specific AI interview and participant profiles: server endpoints, participant pages, and Supabase migrations 0001–0007 with Row Level Security

**Not yet implemented**

- Teammate matching, embeddings and AI match explanations
- Connection requests and accepted connections
- The participation-monitoring side of the admin dashboard

**Not yet verified live:** the quality of AI profile extraction with the production Fireworks key.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, React Router |
| Backend platform | Supabase (PostgreSQL, Auth, Row Level Security) |
| Server functions | Vercel Functions in `api/` (shared helpers in `server/`) |
| Runtime AI | Fireworks AI (server-side only) |
| Deployment | Vercel |
| Linting | oxlint |

## Getting started

Requirements: Node.js 22.13 or later (developed on Node 24) and npm. The minimum is set in `package.json` `engines`, which Vercel also uses to pick the Node version for builds and functions; the production build fails on older Node because `verify:api` needs it.

```bash
npm install
cp .env.example .env.local   # then fill in the values (see Environment variables)
npm run dev
```

`npm run dev` serves the frontend only, at http://localhost:5173. The interview and profile endpoints are Vercel Functions in `api/`, so they don't run under plain Vite. To run the whole app locally, including `/api/*`, use the Vercel CLI:

```bash
npm i -g vercel
vercel dev
```

## Environment variables

| Variable | Required? | Where | Purpose |
|---|---|---|---|
| `VITE_SUPABASE_URL` | **Required** | Browser and server | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **Required** | Browser and server | Supabase publishable (public) key |
| `FIREWORKS_API_KEY` | Optional, needed for AI features | Server only | Fireworks AI inference for profile extraction |
| `FIREWORKS_MODEL` | Optional | Server only | Model id. Default: `accounts/fireworks/models/deepseek-v4p1-flash` |
| `FIREWORKS_BASE_URL` | Optional | Server only | OpenAI-compatible base URL. Default: `https://api.fireworks.ai/inference/v1` |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Optional | Server only | Server-side names the `api/` functions read first; they fall back to the `VITE_` values |

- Without `FIREWORKS_API_KEY`, the interview still asks the six core questions and the profile starts as a blank draft for manual entry. The page tells the participant when AI is unavailable.
- Only `VITE_`-prefixed variables are bundled into browser code. Never give a secret a `VITE_` prefix, and never commit `.env` files.
- No service-role key is used: the server functions run as the signed-in participant.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the Vite development server (frontend only) |
| `npm run build` | Type-check (`tsc -b`), build for production into `dist/`, then run `verify:api` |
| `npm run verify:api` | Check that every `api/` endpoint loads and runs the way Vercel deploys it (per-file transpile, no bundling, ESM with explicit `.js` imports). Requires Node 22.13 or later and fails on older versions |
| `npm run lint` | Lint with oxlint |
| `npm run typecheck` | Type-check with `tsc -b` (covers `src/`, `server/`, `api/` and configs) |
| `npm test` | Run unit and component tests (Vitest, no network) |
| `npm run test:integration` | Run live tests against the Supabase project in `.env.local` (see Testing) |
| `npm run preview` | Preview the production build locally |

## Database

The schema lives in version-controlled SQL files in [`supabase/migrations/`](supabase/migrations). Apply them in filename order in the Supabase SQL Editor:

1. `0001_profiles_and_admin_roles.sql` — profiles (one per account, created by a sign-up trigger) and admin roles
2. `0002_hackathons.sql` — hackathon listings and joinability helpers
3. `0003_hackathon_memberships.sql` — per-hackathon memberships (unique per user per hackathon)
4. `0004_row_level_security.sql` — RLS policies and explicit least-privilege table grants
5. `0005_interviews_and_profiles.sql` — interviews, transcript messages and participant profiles, plus the `SECURITY DEFINER` transition functions that are the only way to write them
6. `0006_extraction_claims.sql` — atomic, token-guarded extraction claims (`extraction_claim`, `extraction_complete`, `extraction_fail`)
7. `0007_follow_up_cap_validation.sql` — explicit rejection of a third follow-up question inside `interview_append_question`

Read-only verification scripts for 0005 and 0006 are in [`supabase/verification/`](supabase/verification). Each returns PASS, FAIL or INFO rows.

No hackathon listings are seeded; administrators add real listings through the admin pages. The first administrator is granted manually with SQL (there is no admin signup or client-side promotion path):

```sql
-- Find your user ID first:
select id, email from auth.users where email = 'your-email';
-- Then grant:
insert into public.admin_roles (user_id) values ('<your-user-id>');
```

## Routes and access

| Route | Access |
|---|---|
| `/`, `/hackathons`, `/hackathons/:slug` | Public; published listings are readable signed out |
| `/login`, `/signup` | Signed-out users only; signed-in users are redirected to the dashboard |
| `/dashboard`, `/my-hackathons`, `/hackathons/:slug/interview`, `/hackathons/:slug/profile` | Signed-in users only |
| `/admin/hackathons` and sub-routes | Administrators only (explicit `admin_roles` grant) |

- Authentication uses Supabase Auth (email and password). `src/auth/AuthProvider.tsx` mirrors the session via `onAuthStateChange`; sessions persist in `localStorage`. Admin status is read from `admin_roles`.
- Route guards are a navigation convenience, not a security boundary. Data access is enforced by Row Level Security.
- Email confirmation is currently disabled in the Supabase project. If it is re-enabled, sign-up shows a "check your inbox" message instead of signing the user in.

## Hackathon listings and membership

- Discovery shows published listings. Each details page shows event dates, application and submission deadlines, prizes (only when set), tracks, required integrations, eligibility and the official link.
- Joining requires an account. Duplicate memberships are rejected by a database constraint, and joining is blocked at the database level for unpublished, closed, deadline-passed or ended hackathons. Leaving a hackathon is not implemented.
- Times are stored in UTC and shown in the viewer's local time zone, plus the event time zone when one is set (for example, a 07:59 UTC deadline is shown as 08:59 WAT).
- Joining on Matchyo does not register you with the organiser; every details page says so.

## AI interview and participant profiles

Each hackathon membership has its own interview and its own profile; data from one hackathon is never reused for another.

- **Interview** (`/hackathons/:slug/interview`): the six approved core questions, asked one at a time in a fixed order — no follow-ups and no AI during the interview itself. Question 4 ("What would you like to contribute to a team?") offers optional multi-select suggestions; any selected are saved with the participant's own text as one answer (`Selected: …`), which profile extraction reads like any other. Every answer is saved as it's submitted, so leaving and returning resumes at the pending question. If a turn is interrupted after an answer is saved, the answer is kept and the page offers a Continue button.
- **Profile** (`/hackathons/:slug/profile`): when the interview is complete, Fireworks AI extracts a structured profile: skills, project interests, building experience, preferred roles, hackathon goal and teammate preferences. The participant can edit every section and must **confirm** the profile before it can be used for matching. Editing a confirmed profile returns it to draft until it's confirmed again. Empty sections are allowed and nothing is invented, but a completely blank profile can't be confirmed.
- **When AI is unavailable** (no key configured, or the provider fails), the interview continues with the six core questions and the profile starts as a blank draft for manual entry. The interface says so; a blank draft is never presented as AI-generated.
- **Extraction protection:** each extraction is claimed atomically in the database. Only one can run per membership at a time, retries wait out a 30-second cooldown, abandoned claims expire after 90 seconds, and claim tokens stop stale requests from touching a newer claim. A successful extraction is never repeated, even if its result was empty.

All AI calls and all interview and profile writes go through four server endpoints: `interview/turn`, `interview/extract`, `profile/edit` and `profile/confirm`. See [`api/README.md`](api/README.md) for their requests, responses and safeguards.

## Deployment (Vercel)

1. Import the repository into Vercel (framework preset: Vite; build command `npm run build`; output directory `dist/`).
2. In Project Settings → Environment Variables, add the variables listed under [Environment variables](#environment-variables): the two required Supabase values and, for AI features, `FIREWORKS_API_KEY`.
3. Deploy. Vercel serves the app from `dist/` and the four functions under `/api/interview/` and `/api/profile/`.

## Testing

- `npm test` runs unit and component tests with no network access.
- `npm run test:integration` runs live suites against the Supabase project in `.env.local`: authentication, hackathon access rules, and the interview transition functions and extraction claims.
- Each run creates clearly labelled disposable accounts: `matchyo-e2e-<timestamp>@example.com` for the auth and hackathon suites, and seven `matchyo-e2e-i<n>-<timestamp>@example.com` accounts (i0–i6) for the interview suite.
- The interview suite joins an existing published, joinable listing with its disposable accounts. It is skipped when no such listing exists, and it never modifies the listing itself.
- The interview suite includes two real-time waits (31 s for the extraction cooldown, 91 s for claim expiry), so it takes several minutes to run.
- **Cleanup:** the suites can't delete accounts with the publishable key. After a run, remove the accounts in the Supabase SQL Editor; this also deletes their profiles, memberships, interviews, messages and participant profiles:

```sql
delete from auth.users where email like 'matchyo-e2e-%';
```

## Project structure

```
api/              The four Vercel Functions (see api/README.md)
server/           Server-only helpers: Fireworks adapter, structured schemas, prompts, session, loaders, HTTP, rate limiting (+ tests)
public/           Static assets
src/
  app/            Router and root layout
  auth/           Auth context, provider, route guards, validation and error mapping
  components/     Reusable UI components
  hackathons/     Hackathon data access, pure logic (dates, joinability, forms) and errors
  interviews/     Interview logic (six core questions, state, validators), RPC wrappers, browser API and types
  lib/            Environment access, database types and the Supabase browser client
  pages/          Page-level components (pages/admin for admin screens)
  test/           Test setup and helpers
supabase/
  migrations/     Version-controlled SQL migrations (applied via the SQL Editor)
  verification/   Read-only verification scripts for migrations 0005 and 0006
```

## Fireworks Nexus vs. Fireworks AI

- **Fireworks Nexus** is part of the *development workflow*: Claude Code uses it as its coding-agent model routing layer. The application never calls it.
- **Fireworks AI** is the *runtime AI service*. Today Matchyo uses it for profile extraction, always server-side. The interview itself uses six fixed questions and no AI. Embeddings and AI match explanations are planned with matching and are not implemented yet.

## Security notes

- Browser code uses only the Supabase URL and publishable key; data access is enforced by Row Level Security.
- The Fireworks API key is read only on the server (`server/fireworks.ts`), never in browser code, logs or Git. No service-role key is used.
- Interview and profile writes go only through `SECURITY DEFINER` database functions with ownership checks (`auth.uid()`), an empty `search_path` and `authenticated`-only execute grants. Clients have no direct write grants on those tables.
- Transcripts and profile content are readable only by their owner; admins see completion statuses, never content.
- When matching is built, scores will be computed deterministically. LLMs will only write explanations, grounded in confirmed profile data.
