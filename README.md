# Matchyo

> **Find your people. Build together.**

[![Live app](https://img.shields.io/badge/Live%20app-matchyo.vercel.app-FF6D29?style=flat-square&labelColor=161316)](https://matchyo.vercel.app)
[![GitHub](https://img.shields.io/badge/GitHub-Queenxrypt%2FMatchyo-6D261F?style=flat-square&labelColor=161316)](https://github.com/Queenxrypt/Matchyo)
[![Built for the Fireworks Ultra-fast Buildathon](https://img.shields.io/badge/Fireworks%20Ultra--fast%20Buildathon-Indie%20track-F15A3A?style=flat-square&labelColor=161316)](https://fireworks.ai)

Matchyo is an AI-powered hackathon teammate discovery and matching platform. Participants join a hackathon, complete a short structured interview, review and confirm an AI-generated profile, and receive deterministic, explained teammate recommendations from people in the same event.

- **Live app:** https://matchyo.vercel.app
- **Repository:** https://github.com/Queenxrypt/Matchyo
- **Built for:** Fireworks Ultra-fast Buildathon, Indie track

---

## Screenshots

Captured from the running application at 1440px wide, showing the live published hackathon data in the Matchyo database. Screens behind sign-in (interview, profile review, matching) are not pictured.

| Landing page | Hackathon discovery |
|:---:|:---:|
| <img src="docs/screenshots/landing.png" alt="Matchyo landing page" width="480"> | <img src="docs/screenshots/hackathons.png" alt="Matchyo hackathon discovery page" width="480"> |

---

## Overview

Finding the right teammates at a hackathon is difficult. Participants rely on informal networks, scattered community chats or chance encounters, and technical skills alone do not show whether someone is a good collaborator. Matchyo turns a short structured interview into a confirmed, event-specific participant profile, then recommends compatible teammates from the same hackathon. Every recommendation comes with an overall score out of 100, a match category and short reasons built only from the two profiles' actual data.

Hackathon listings are curated by Matchyo administrators. Joining a hackathon on Matchyo does not register you with the official organiser; participants still register on the organiser's own page.

### Participant journey

1. **Discover** published hackathons and open a listing for dates, deadlines, prizes, tracks, requirements and eligibility.
2. **Join** with a Matchyo account. Each membership has its own interview, profile and teammate pool.
3. **Interview:** answer six fixed core questions, one at a time. Progress is saved after every answer, so the interview can be left and resumed.
4. **Review and confirm:** Fireworks AI extracts a structured profile from the answers. The participant edits any section and must confirm the profile before it can be used for matching.
5. **Find teammates:** recommendations for that hackathon appear strongest first. Each opens a matching profile with the score, match category, reasons and the participant's confirmed profile fields.

## Features and status

**Implemented**

- Email and password authentication with persistent sessions and protected routes
- Display names collected at sign-up and editable on the dashboard; email addresses are never shown to other participants
- Hackathon discovery, details, joining and My Hackathons, with per-event isolation
- Internal admin listing management: create, edit, publish, unpublish, close membership
- Six-question structured interview with save and resume, plus optional multi-select suggestions for question 4
- Fireworks AI profile extraction, with manual fallback when AI is unavailable
- Profile review and explicit confirmation; editing a confirmed profile returns it to draft
- Deterministic teammate matching with explained reasons, enforced per hackathon in the database

**Honest status notes**

- Profile extraction with the production Fireworks key has been confirmed working in production, but a broader quality evaluation has not been completed yet.
- Leaving a hackathon is not implemented.

## Roadmap

| Status | Item |
|---|---|
| ✅ Completed | Authentication and participant profiles |
| ✅ Completed | Hackathon discovery and participation |
| ✅ Completed | Structured AI interviews |
| ✅ Completed | AI-powered profile extraction and profile confirmation |
| ✅ Completed | Personalised teammate matching |
| 🔜 Next | Connection requests |
| 🔜 Next | Accepting and declining connection requests |
| 🔜 Next | Controlled sharing of participant contact details and social links after acceptance |

**Future considerations (exploratory, not committed):**

- Embeddings to compare project interests and goals, alongside the existing transparent scoring
- AI-written match explanations grounded only in confirmed profile data
- Admin participation overview and activity metrics

Direct messaging, group chat, organiser portals, automatic team formation and advanced team management are not part of the MVP and are not planned features.

## Architecture

```mermaid
flowchart TB
    P["Participant<br/>React SPA"]

    subgraph Vercel["Vercel Functions /api"]
        direction LR
        T["interview/turn<br/>profile/edit<br/>profile/confirm"]
        X["interview/extract"]
        M["matching/list"]
        S["Deterministic<br/>scoring engine"]
    end

    subgraph Supabase
        direction LR
        A["Auth"]
        DB[("PostgreSQL<br/>Row Level Security")]
    end

    F["Fireworks AI<br/>structured profile extraction"]

    P -- "sign in" --> A
    P -- "listings, joins, own data" --> DB
    P -- "answers, edits, confirm" --> T
    P -- "interview complete" --> X
    P -- "find teammates" --> M
    F <-- "answers / structured profile JSON" --> X
    T -- "validated writes" --> DB
    X -- "draft profile" --> DB
    M -- "matching_candidates()" --> DB
    M --> S
    S -. "ranked teammates, no AI call" .-> P
```

- **Browser:** React 19 single-page app. It signs in with Supabase Auth and reads listings, memberships and its own data directly under Row Level Security, using only the Supabase URL and publishable key. Joining a hackathon is an RLS-checked insert.
- **Server functions:** five Vercel Functions in `api/` (shared code in `server/`). They receive the participant's session JWT, run as that participant (no service-role key), and are the only path for AI calls and for interview and profile writes.
- **Fireworks AI** is called only by `interview/extract`, after the interview is complete, to turn the six answers into a structured profile. The result is validated before it is saved as a draft, and a successful extraction is never repeated.
- **Matching** (`matching/list`) loads eligible candidates through the `matching_candidates()` database function and ranks them with deterministic scoring in `server/matching/scoring.ts`. No AI model is called for any match request.
- **Database:** Supabase PostgreSQL with Row Level Security throughout, versioned SQL migrations in `supabase/migrations/`, and read-only verification scripts in `supabase/verification/`.

## AI at runtime: Fireworks AI

Fireworks AI is the application's runtime inference provider. It is used for one job: structured profile extraction after the interview. The interview itself uses six fixed questions and no AI.

1. The participant answers the six core questions. Each answer is saved through `POST /api/interview/turn`. Question 4 ("What would you like to contribute to a team?") offers optional multi-select suggestions; any selected are saved with the participant's own text as one answer (`Selected: ...`), which extraction reads like any other. If a turn is interrupted after an answer is saved, the answer is kept and the page offers a Continue button.
2. After the sixth answer, the browser calls `POST /api/interview/extract`. The server claims the extraction atomically in the database: one at a time per membership, a 30-second retry cooldown, 90-second claim expiry, and claim tokens that stop stale requests from touching a newer claim. A successful extraction is never repeated, even if its result was empty.
3. The server sends the interview answers to Fireworks AI's OpenAI-compatible API (`server/fireworks.ts`, model id from `FIREWORKS_MODEL`, default `accounts/fireworks/models/deepseek-v4p1-flash`) and requests a structured profile: skills, project interests, building experience, preferred roles, hackathon goal and teammate preferences.
4. The response is validated against the server's schema before saving. Nothing is invented: empty sections stay empty.
5. The participant reviews and edits every section, then confirms. A completely blank profile cannot be confirmed.

If `FIREWORKS_API_KEY` is missing or the provider fails, the interview still completes and the profile starts as a blank draft for manual entry. The interface says so; a blank draft is never presented as AI-generated.

## Fireworks Nexus vs. Fireworks AI

| | Fireworks Nexus | Fireworks AI |
|---|---|---|
| Role | Development workflow | Runtime inference |
| Where | Used while building Matchyo, as the coding-agent model routing layer for Claude Code | Called by the deployed Matchyo server functions |
| In the product | Never called by the application | Profile extraction only (`POST /api/interview/extract`) |
| Credentials | Development tooling, not part of the app | `FIREWORKS_API_KEY`, server-side only |

## Teammate matching

Matching is deterministic and explainable. The same two profiles always produce the same score, category and reasons. No LLM is involved.

**Eligibility is enforced in the database.** `matching_candidates(hackathon_id)` (migration 0008) is a `SECURITY DEFINER` function with an empty `search_path`, callable only by authenticated users. It returns other members of the same published hackathon with confirmed profiles, and only when the caller is a member of that hackathon with a confirmed profile. You never see yourself, drafts, or anyone from another hackathon.

**Scoring** (`server/matching/scoring.ts`) uses six weighted dimensions totalling 100 points:

| Dimension | Weight | What it measures |
|---|---:|---|
| Skill complementarity | 30 | Skills the other person brings that you do not list, plus some shared ground |
| Shared project interests | 20 | Overlapping project interests |
| Project goal alignment | 20 | Shared key terms in both hackathon goals |
| Role compatibility | 15 | A role you do not cover scores best; an open or undecided role partly; the same role least |
| Experience compatibility | 10 | Their building experience mentioning terms from your goal or project interests |
| Teammate preferences | 5 | Each side's preferences mentioning terms in the other's profile |

- **Match categories:** Strong (70 and above), Good (45 to 69), Possible (below 45).
- **Missing information:** a dimension that needs a field either profile left empty earns 0 points and is marked unavailable. Nothing is guessed, and missing information is reported as "couldn't be assessed", never as a confirmed incompatibility.
- **Reasons:** up to three positive reasons, strongest first, each built only from skills, interests, roles and words that actually appear in the two profiles. When there is no positive overlap, the card says that limited overlap was found based on what both profiles include so far.
- **Participant-facing response:** `POST /api/matching/list` returns the overall score, match category, reasons and relevant skills. The per-category scoring breakdown is internal to the server and is stripped from the response, so participants cannot retrieve individual scoring dimensions from the endpoint.

## Security and privacy

- **Row Level Security everywhere.** Browser reads go through RLS policies: own rows only for memberships, interviews and profiles; published listings for everyone; admin tables for administrators only.
- **Writes only through database functions.** Interview, profile and claim writes go through `SECURITY DEFINER` transition functions with ownership checks (`auth.uid()`), an empty `search_path` and execute grants for `authenticated` only. Clients have no direct write grants on those tables.
- **No service-role key.** The server functions run as the signed-in participant using the publishable key and their JWT. No elevated key is used or documented.
- **Server-side secrets.** `FIREWORKS_API_KEY` is read only in `server/fireworks.ts` and never in browser code, logs or Git.
- **Safe logging.** Logs record event names, endpoint names, error classes and codes. Never API keys, authorization headers, prompts, participant answers, transcripts, profile fields, user IDs or hackathon slugs.
- **Transcripts are private.** Only the owner can read their interview. Admins see completion statuses, never content.
- **Matching isolation.** Other participants see a confirmed profile only through `matching_candidates()`, which returns matching fields only. Display names are the only public identity.
- **Explicit admin roles.** Admin status comes from `admin_roles`, granted manually with SQL. There is no admin signup or client-side promotion path.
- **Route guards are a convenience, not a security boundary.** Data access is enforced by Row Level Security.

## Tech stack

| Layer | Technology | Role |
|---|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, React Router | Single-page participant and admin interface |
| Backend platform | Supabase (PostgreSQL, Auth, Row Level Security) | Data, accounts, access control |
| Server functions | Vercel Functions in `api/` (shared helpers in `server/`) | AI calls, validated writes, matching endpoint |
| Runtime AI | Fireworks AI | Structured profile extraction, server-side only |
| Deployment | Vercel | Hosting for the static app and the five functions |
| Development workflow | Claude Code with Fireworks Nexus | Coding-agent model routing during development |
| Testing and lint | Vitest, Testing Library, oxlint | Unit, component and integration tests; linting |

**Visual identity:** dark-first and editorial. Ink `#161316`, deep burgundy `#270A0A`, burgundy `#6D261F`, orange `#FF6D29` (main accent), coral `#F15A3A`, warm white `#FFE2D2`. Manrope and Inter as font fallbacks.

## Getting started

Requirements: Node.js 22.13 or later (developed on Node 24) and npm. The minimum is set in `package.json` `engines`, which Vercel also uses to pick the Node version for builds and functions; the production build fails on older Node because `verify:api` needs it.

```bash
npm install
cp .env.example .env.local   # then fill in the values (see Environment variables)
npm run dev
```

`npm run dev` serves the frontend only, at http://localhost:5173. The interview, profile and matching endpoints are Vercel Functions in `api/`, so they do not run under plain Vite. To run the whole app locally, including `/api/*`, use the Vercel CLI:

```bash
npm i -g vercel
vercel dev
```

### Environment variables

Copy `.env.example` to `.env.local` and replace the placeholders. Never commit real values. Only `VITE_`-prefixed variables are bundled into browser code; never give a secret a `VITE_` prefix.

| Variable | Required? | Where | Purpose |
|---|---|---|---|
| `VITE_SUPABASE_URL` | **Required** | Browser and server | Supabase project URL, e.g. `https://your-project-ref.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **Required** | Browser and server | Supabase publishable key, e.g. `sb_publishable_your_key_here` |
| `FIREWORKS_API_KEY` | Optional, needed for AI features | Server only | Fireworks AI inference for profile extraction |
| `FIREWORKS_MODEL` | Optional | Server only | Model id. Default: `accounts/fireworks/models/deepseek-v4p1-flash` |
| `FIREWORKS_BASE_URL` | Optional | Server only | OpenAI-compatible base URL. Default: `https://api.fireworks.ai/inference/v1` |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Optional | Server only | Server-side names the `api/` functions read first; they fall back to the `VITE_` values |

## Database

The schema lives in version-controlled SQL files in [`supabase/migrations/`](supabase/migrations). Apply them in filename order in the Supabase SQL Editor:

1. `0001_profiles_and_admin_roles.sql`: profiles (one per account, created by a sign-up trigger) and admin roles
2. `0002_hackathons.sql`: hackathon listings and joinability helpers
3. `0003_hackathon_memberships.sql`: per-hackathon memberships (unique per user per hackathon)
4. `0004_row_level_security.sql`: RLS policies and explicit least-privilege table grants
5. `0005_interviews_and_profiles.sql`: interviews, transcript messages and participant profiles, plus the `SECURITY DEFINER` transition functions that are the only way to write them
6. `0006_extraction_claims.sql`: atomic, token-guarded extraction claims (`extraction_claim`, `extraction_complete`, `extraction_fail`)
7. `0007_follow_up_cap_validation.sql`: explicit rejection of a third follow-up question inside `interview_append_question`
8. `0008_matching.sql`: `matching_candidates(hackathon_id)`, the single read path to other participants' confirmed matching profiles

Read-only verification scripts for 0005, 0006 and 0008 are in [`supabase/verification/`](supabase/verification); each returns PASS, FAIL or INFO rows.

No hackathon listings are seeded; administrators add real listings through the admin pages. Grant the first administrator manually with SQL:

```sql
-- Find your user ID first:
select id, email from auth.users where email = 'your-email';
-- Then grant:
insert into public.admin_roles (user_id) values ('<your-user-id>');
```

## Deployment (Vercel)

1. Import the repository into Vercel (framework preset: Vite; build command `npm run build`; output directory `dist/`).
2. In Project Settings, Environment Variables, add the two required Supabase values and, for AI features, `FIREWORKS_API_KEY` as a server-side variable (never `VITE_`-prefixed).
3. Deploy. Vercel serves the app from `dist/` and the five functions under `/api/interview/`, `/api/profile/` and `/api/matching/`. `vercel.json` rewrites every non-API path to `/index.html`, so deep links such as `/hackathons`, `/hackathons/:slug` and `/hackathons/:slug/matches` load directly while `/api/*` still reaches its functions and static assets are served normally.
4. Verify the deployment: open the live URL, confirm the landing page renders, sign up with a display name, check that `/hackathons` loads published listings, and open one listing directly by URL. A missing `VITE_` variable shows as "Supabase isn't configured" on the login page.

## Testing

| Command | What it does |
|---|---|
| `npm run lint` | Lint with oxlint |
| `npm run typecheck` | Type-check `src/`, `server/`, `api/` and configs |
| `npm test` | Unit and component tests (Vitest, no network) |
| `npm run build` | Type-check, build for production, then run `verify:api` |
| `npm run verify:api` | Check that every `api/` endpoint loads the way Vercel deploys it |
| `npm run test:integration` | Live tests against the Supabase project in `.env.local` |
| `npm run preview` | Preview the production build locally |

`npm run test:integration` runs live suites against the Supabase project in `.env.local`: authentication, hackathon access rules, the interview transition functions and extraction claims, and the matching function's access rules (requires migration 0008). Notes:

- The matching **flow** tests create confirmed profiles, which other members of that hackathon can then see through matching. They run only with `MATCHYO_MATCHING_E2E=1`, preferably against a non-production project.
- Each run creates clearly labelled disposable accounts: `matchyo-e2e-<timestamp>@example.com` for the auth and hackathon suites, and seven `matchyo-e2e-i<n>-<timestamp>@example.com` accounts (i0 to i6) for the interview suite.
- The interview suite joins an existing published, joinable listing with its disposable accounts, is skipped when no such listing exists, never modifies the listing, and includes two real-time waits (31 s for the extraction cooldown, 91 s for claim expiry), so it takes several minutes.
- The suites cannot delete accounts with the publishable key. After a run, remove them in the Supabase SQL Editor; this also deletes their profiles, memberships, interviews, messages and participant profiles:

```sql
delete from auth.users where email like 'matchyo-e2e-%';
```

## Routes and access

| Route | Access |
|---|---|
| `/`, `/hackathons`, `/hackathons/:slug` | Public; published listings are readable signed out |
| `/login`, `/signup` | Signed-out users only; signed-in users are redirected to the dashboard |
| `/dashboard`, `/my-hackathons`, `/hackathons/:slug/interview`, `/hackathons/:slug/profile` | Signed-in users only |
| `/hackathons/:slug/matches`, `/hackathons/:slug/matches/:profileId` | Signed-in members of that hackathon with a confirmed profile (enforced by the server and database) |
| `/admin/hackathons` and sub-routes | Administrators only (explicit `admin_roles` grant) |

- **Display name:** stored in `profiles.display_name`. It is the account's one public identity (shown to teammates on recommendation cards), cannot be an email address, and can be added or edited on the dashboard. If it could not be saved at sign-up, it is applied on the next sign-in from the sign-up details.
- **Sessions:** Supabase Auth (email and password). `src/auth/AuthProvider.tsx` mirrors the session via `onAuthStateChange`; sessions persist in `localStorage`. Admin status is read from `admin_roles`.
- **Email confirmation** is currently disabled in the Supabase project. If it is re-enabled, sign-up shows a "check your inbox" message instead of signing the user in.

All AI calls and all interview and profile writes go through four server endpoints: `interview/turn`, `interview/extract`, `profile/edit` and `profile/confirm`. Teammate matching uses the fifth, `matching/list` (`POST /api/matching/list`). See [`api/README.md`](api/README.md) for all five endpoints' requests, responses and safeguards.

## Project structure

```
api/              The five Vercel Functions (see api/README.md)
server/           Server-only helpers: Fireworks adapter, structured schemas, prompts, session, loaders, HTTP, rate limiting, matching scoring (+ tests)
docs/screenshots/ Real screenshots of the running application
public/           Static assets
scripts/          Build-time API verification (verify-api.mjs)
src/
  app/            Router, root layout and navigation
  auth/           Auth context, provider, route guards, validation and error mapping
  components/     Reusable UI components
  hackathons/     Hackathon data access, pure logic (dates, joinability, forms) and errors
  interviews/     Interview logic (six core questions, state, validators), RPC wrappers, browser API and types
  matching/       Matching types, browser API, page hook and shared match components
  account/        Display name validation, API and hook
  lib/            Environment access, database types and the Supabase browser client
  pages/          Page-level components (pages/admin for admin screens)
  test/           Test setup and helpers
supabase/
  migrations/     Version-controlled SQL migrations (applied via the SQL Editor)
  verification/   Read-only verification scripts for migrations 0005, 0006 and 0008
vercel.json       SPA fallback rewrite: non-API paths serve index.html; /api/* reaches the functions
```
