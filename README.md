# Matchyo

> **Find your people. Build together.**

[![Live app](https://img.shields.io/badge/Live%20app-matchyo.vercel.app-FF6D29?style=flat-square&labelColor=161316)](https://matchyo.vercel.app)
[![GitHub](https://img.shields.io/badge/GitHub-Queenxrypt%2FMatchyo-6D261F?style=flat-square&labelColor=161316)](https://github.com/Queenxrypt/Matchyo)

- **Live app:** https://matchyo.vercel.app
- **Repository:** https://github.com/Queenxrypt/Matchyo

## Product overview

Matchyo is a hackathon teammate discovery and matching platform. Participants join a hackathon, answer a short structured interview, review and confirm an AI-generated profile, and receive explained teammate recommendations from people in the same event.

## Screenshots

Captured from the running application at 1440px wide, showing live published hackathon data. Screens behind sign-in (interview, profile review, matching) are not pictured.

| Landing page | Hackathon discovery |
|:---:|:---:|
| <img src="docs/screenshots/landing.png" alt="Matchyo landing page" width="480"> | <img src="docs/screenshots/hackathons.png" alt="Matchyo hackathon discovery page" width="480"> |

## Problem and solution

**Problem.** Finding the right teammates at a hackathon is hard. Participants rely on informal networks, scattered community chats or chance encounters, and a list of technical skills says little about whether someone is a good collaborator.

**Solution.** Matchyo turns six interview answers into a structured, event-specific profile that the participant checks and confirms. It then ranks other confirmed participants in the same hackathon with a transparent, deterministic score and explains each recommendation using only what the two profiles actually say.

Hackathon listings are curated by Matchyo administrators. Joining a hackathon on Matchyo does not register you with the official organiser; participants still register on the organiser's own page.

## Core features

- **Accounts:** email and password sign-in with persistent sessions; a display name is the only public identity, and email addresses are never shown to other participants.
- **Hackathon discovery:** published listings with dates, deadlines, prizes, tracks, requirements and eligibility; joining and a My Hackathons view.
- **Per-event isolation:** each hackathon membership has its own interview, profile and teammate pool.
- **Structured interview:** six fixed questions, one at a time, saved after every answer so it can be resumed.
- **AI profile extraction:** Fireworks AI turns the answers into a structured profile, with a manual fallback when AI is unavailable.
- **Profile confirmation:** participants edit any section and must confirm before matching; editing a confirmed profile returns it to draft.
- **Teammate matching:** deterministic scores, match categories and grounded reasons, enforced per hackathon in the database.
- **Admin listing management:** create, edit, publish, unpublish and close membership.

## How Matchyo works

1. **Discover** published hackathons and open a listing.
2. **Join** with a Matchyo account.
3. **Interview:** answer six fixed core questions. Question 4 ("What would you like to contribute to a team?") offers optional multi-select suggestions that are saved with your own words.
4. **Review and confirm:** Fireworks AI drafts a structured profile from your answers. You edit it and confirm it.
5. **Find teammates:** recommendations for that hackathon appear strongest first, each with a score out of 100, a match category and short reasons.

## Architecture

```mermaid
flowchart TB
    U["Participant<br/>React frontend"]
    A["Supabase Auth"]

    subgraph API["Vercel API: five endpoints, grouped"]
        direction LR
        X["Profile extraction<br/>/api/interview/extract"]
        I["Interview and profile<br/>/api/interview/turn<br/>/api/profile/edit<br/>/api/profile/confirm"]
        M["Matching<br/>/api/matching/list"]
    end

    F["Fireworks AI"]
    DB[("Supabase PostgreSQL<br/>Row Level Security")]
    E["Deterministic<br/>scoring engine"]
    R["Ranked teammate<br/>recommendations"]

    U -- "sign in" --> A
    U --> X
    U --> I
    U --> M
    X <-- "answers in, structured profile out" --> F
    X -- "draft profile" --> DB
    I -- "validated writes" --> DB
    M -- "eligible candidates" --> DB
    M --> E
    E --> R
```

- **Frontend:** a React 19 single-page app. It signs in with Supabase Auth and also reads listings, memberships and its own data directly from PostgreSQL under Row Level Security (not drawn, to keep the diagram readable), using only the Supabase URL and publishable key. Joining a hackathon is an RLS-checked insert.
- **Scoring engine:** `server/matching/scoring.ts`, which runs inside the `matching/list` function. It is drawn separately to show that ranking is deterministic and calls no AI model.
- **API:** the application has **five** Vercel API endpoints, all `POST`, in `api/` (shared code in `server/`). The diagram groups them by role, so its three API boxes are not the endpoint count: `interview/turn`, `profile/edit` and `profile/confirm` share one box, while `interview/extract` and `matching/list` each have their own. The endpoints receive the participant's session token and run as that participant, with no service-role key. They are the only path for AI calls and for interview and profile writes.
- **Database:** Supabase PostgreSQL. Reads go through RLS policies; writes go through `SECURITY DEFINER` functions that check ownership. Schema changes are versioned SQL migrations.
- **Recommendations** come back from `matching/list` as JSON and are shown on the matches page.

<details>
<summary>Project structure</summary>

```
api/              The five Vercel Functions (see api/README.md)
server/           Server-only helpers: Fireworks adapter, structured schemas, prompts, session, loaders, HTTP, rate limiting, matching scoring (+ tests)
docs/screenshots/ Real screenshots of the running application
public/           Static assets
scripts/          Build-time API verification (verify-api.mjs)
src/
  app/            Router, root layout and navigation
  auth/           Auth context, provider, route guards, validation and error mapping
  account/        Display name validation, API and hook
  components/     Reusable UI components
  hackathons/     Hackathon data access, pure logic (dates, joinability, forms) and errors
  interviews/     Interview logic (six core questions, state, validators), RPC wrappers, browser API and types
  matching/       Matching types, browser API, page hook and shared match components
  lib/            Environment access, database types and the Supabase browser client
  pages/          Page-level components (pages/admin for admin screens)
  test/           Test setup and helpers
supabase/
  migrations/     Version-controlled SQL migrations (applied via the SQL Editor)
  verification/   Read-only verification scripts for migrations 0005, 0006 and 0008
vercel.json       SPA fallback rewrite: non-API paths serve index.html; /api/* reaches the functions
```

</details>

## Technology stack

| Layer | Technology | Role |
|---|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, React Router | Participant and admin interface |
| Backend platform | Supabase (PostgreSQL, Auth, Row Level Security) | Data, accounts and access control |
| API | Vercel Functions in `api/` | AI calls, validated writes, matching endpoint |
| Runtime AI | Fireworks AI | Structured profile extraction, server-side only |
| Hosting | Vercel | Static app and the five functions |
| Development workflow | Claude Code with Fireworks Nexus | Coding agent and model routing during development |
| Quality | Vitest, Testing Library, oxlint | Unit, component and integration tests; linting |

**Visual identity:** dark-first and editorial. Ink `#161316`, deep burgundy `#270A0A`, burgundy `#6D261F`, orange `#FF6D29` (main accent), coral `#F15A3A`, warm white `#FFE2D2`. Manrope and Inter as font fallbacks.

## Fireworks Nexus: Development workflow

Matchyo was built with **Claude Code as the coding agent, routed through Fireworks Nexus**. Nexus is part of how the code was written; the deployed application never calls it.

**How it was set up.** The Nexus CLI (`nexus claude`) points Claude Code at Fireworks' Anthropic-compatible endpoint and authenticates with a Fireworks key sent as a request header in Claude Code's local settings. The model is set to Nexus `auto`, which chooses a model for each turn. The auto router was left on its default setting, not restricted to Fireworks-hosted models, so it could route to both open-weight models hosted on Fireworks and closed-weight Claude models.

**Models that actually served the work.** The Nexus usage report (`nexus claude usage --nexus-only`) for the Matchyo development sessions it recorded shows a mix of two kinds of model:

- **Fireworks-hosted open-weight models**, served and billed by Fireworks: GLM 5.3 and DeepSeek V4.1 Flash, including its ultrafast variant.
- **Claude models** (Claude Opus 5.5 and Claude Haiku 5.5), served through a separately configured provider and not billed by Fireworks.

Not every coding-agent request went to Fireworks. The report covers only sessions Nexus recorded; earlier activity is not included. The open and closed weights labels are inferred from public information about each model family (DeepSeek and GLM publish open weights; Claude does not); the Nexus usage report lists model names only, not licences.

**How it supported the build.** The recorded sessions cover the bulk of Matchyo's development: authentication, hackathon membership, the interview, Fireworks AI extraction, matching, UI polish and documentation were all implemented in Claude Code sessions running through Nexus. The earliest setup on the first day is not covered by the usage records, so it is not claimed here. Every commit in the history carries a Claude Code co-author trailer. The workflow was deliberately incremental: `CLAUDE.md` and `AGENTS.md` give the agent its project rules, and each stage was planned, implemented, checked with lint, typecheck, tests and a production build, then reviewed and approved before it was committed. The auto router sent a majority of recorded turns to open-weight models on Fireworks while still being able to use Claude Opus.

No cost savings, speed improvements or quality comparisons are claimed here; they were not measured.

## Fireworks AI: Runtime intelligence

Fireworks AI is the inference provider used by the **deployed** Matchyo application. It has one job: turning a participant's six interview answers into a structured profile.

1. **Fixed interview, no AI.** The six questions are fixed and asked in order. Each answer is saved through `POST /api/interview/turn`; no model is involved.
2. **Extraction.** When the interview is complete, the browser calls `POST /api/interview/extract`. The server sends the answers to Fireworks AI's OpenAI-compatible API (`server/fireworks.ts`) with a JSON schema for structured output, asking for skills, project interests, building experience, preferred roles, hackathon goal and teammate preferences. The model defaults to `accounts/fireworks/models/deepseek-v4p1-flash` and can be changed with `FIREWORKS_MODEL`.
3. **Validation before saving.** The response is validated against the server's schema, and again by the database, before it is stored as a draft. Nothing is invented: sections the answers do not support stay empty.
4. **Retries for failures.** A failed extraction (provider error, timeout or missing key) releases its claim, so the participant can retry after a 30-second cooldown. Only one extraction runs per membership at a time, and an abandoned attempt expires after 90 seconds.
5. **No repeats for successes.** A successful extraction, even one that returns an empty profile, is recorded in the same database transaction that saves it and is never run again. Extraction is also skipped once the participant has written or confirmed profile content, so their own edits are never overwritten.
6. **Confirmation.** The participant edits any section and confirms the profile before it can be used for matching.

If `FIREWORKS_API_KEY` is missing or the provider fails, the profile starts as a blank draft for manual entry, and the interface says that AI was unavailable. The key is read only on the server.

## Teammate matching

Matching runs on the confirmed, structured profiles. It is **deterministic**: the same two profiles always produce the same score, category and reasons. **No AI model is called for a match request.**

**Eligibility.** Recommendations only include other members of the same published hackathon whose profiles are confirmed, and only once your own profile for that hackathon is confirmed. This is enforced in the database by `matching_candidates(hackathon_id)` (migration 0008), a `SECURITY DEFINER` function with an empty `search_path` that only authenticated users can call. You never see yourself, drafts, or anyone from another hackathon.

**Scoring** (`server/matching/scoring.ts`) uses six weighted dimensions totalling 100 points:

| Dimension | Weight | What it measures |
|---|---:|---|
| Skill complementarity | 30 | Skills the other person brings that you do not list, plus some shared ground |
| Shared project interests | 20 | Overlapping project interests |
| Project goal alignment | 20 | Shared key terms in both hackathon goals |
| Role compatibility | 15 | A role you do not cover scores best; an open or undecided role partly; the same role least |
| Experience compatibility | 10 | Their building experience mentioning terms from your goal or project interests |
| Teammate preferences | 5 | Each side's preferences mentioning terms in the other's profile |

- **Categories:** Strong (70 and above), Good (45 to 69), Possible (below 45).
- **Explanations:** each recommendation lists up to three reasons, strongest first, built only from skills, interests, roles and words that appear in both profiles, plus up to six relevant skills.
- **Missing information** earns 0 points for that dimension and is treated as "couldn't be assessed", never as a confirmed incompatibility. Nothing is guessed.
- **What participants receive:** `POST /api/matching/list` returns the score, category, reasons and relevant skills. The per-dimension breakdown stays on the server.

## Roadmap

### ✅ Completed

- Authentication and participant profiles
- Hackathon discovery and participation
- Structured AI interviews
- AI-powered profile extraction and profile confirmation
- Personalised teammate matching

### 🔜 Next

- Connection requests
- Accepting and declining connection requests
- Controlled sharing of contact details and social links after acceptance

### 💡 Potential future enhancements

These are outside the current MVP and may be considered for future development. They are possibilities, not delivery commitments.

- Direct messaging between connected participants
- Group communication for forming teams
- Organiser tools for managing events on Matchyo
- Advanced team management
- Admin participation overview and activity metrics
- Embeddings to compare project interests and goals, alongside the existing transparent scoring
- AI-written match explanations grounded only in confirmed profile data

Automatic team formation is outside the current product scope.

## Getting started

Requirements: Node.js 22.13 or later (developed on Node 24) and npm. The minimum is set in `package.json` `engines`, which Vercel also uses to pick the Node version; the production build fails on older Node because `verify:api` needs it.

```bash
npm install
cp .env.example .env.local   # then fill in the values (see Environment variables)
npm run dev
```

`npm run dev` serves the frontend only, at http://localhost:5173. The API endpoints are Vercel Functions in `api/`, so they do not run under plain Vite. To run the whole app locally, including `/api/*`, use the Vercel CLI:

```bash
npm i -g vercel
vercel dev
```

### Database

The schema lives in [`supabase/migrations/`](supabase/migrations). Apply the files in filename order in the Supabase SQL Editor:

1. `0001_profiles_and_admin_roles.sql`: profiles (one per account, created by a sign-up trigger) and admin roles
2. `0002_hackathons.sql`: hackathon listings and joinability helpers
3. `0003_hackathon_memberships.sql`: per-hackathon memberships (unique per user per hackathon)
4. `0004_row_level_security.sql`: RLS policies and explicit least-privilege table grants
5. `0005_interviews_and_profiles.sql`: interviews, transcript messages and participant profiles, plus the `SECURITY DEFINER` transition functions that are the only way to write them
6. `0006_extraction_claims.sql`: atomic, token-guarded extraction claims (`extraction_claim`, `extraction_complete`, `extraction_fail`)
7. `0007_follow_up_cap_validation.sql`: explicit rejection of a third follow-up question inside `interview_append_question`
8. `0008_matching.sql`: `matching_candidates(hackathon_id)`, the single read path to other participants' confirmed matching profiles

Read-only verification scripts for 0005, 0006 and 0008 are in [`supabase/verification/`](supabase/verification); each returns PASS, FAIL or INFO rows.

No hackathon listings are seeded; administrators add them through the admin pages. Grant the first administrator manually with SQL:

```sql
-- Find your user ID first:
select id, email from auth.users where email = 'your-email';
-- Then grant:
insert into public.admin_roles (user_id) values ('<your-user-id>');
```

### Deploying to Vercel

1. Import the repository into Vercel (framework preset: Vite; build command `npm run build`; output directory `dist/`).
2. In Project Settings, Environment Variables, add the two required Supabase values and, for AI features, `FIREWORKS_API_KEY` as a server-side variable (never `VITE_`-prefixed).
3. Deploy. Vercel serves the app from `dist/` and the five functions under `/api/interview/`, `/api/profile/` and `/api/matching/`. `vercel.json` rewrites every non-API path to `/index.html`, so deep links such as `/hackathons/:slug` load directly while `/api/*` still reaches its functions.
4. Verify: open the live URL, sign up with a display name, check that `/hackathons` loads published listings, and open one listing directly by URL. A missing `VITE_` variable shows as "Supabase isn't configured" on the login page.

## Environment variables

Copy `.env.example` to `.env.local` and replace the placeholders. Never commit real values. Only `VITE_`-prefixed variables are bundled into browser code; never give a secret a `VITE_` prefix.

| Variable | Required? | Where | Purpose |
|---|---|---|---|
| `VITE_SUPABASE_URL` | **Required** | Browser and server | Supabase project URL, e.g. `https://your-project-ref.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **Required** | Browser and server | Supabase publishable key, e.g. `sb_publishable_your_key_here` |
| `FIREWORKS_API_KEY` | Optional, needed for AI features | Server only | Fireworks AI inference for profile extraction |
| `FIREWORKS_MODEL` | Optional | Server only | Model id. Default: `accounts/fireworks/models/deepseek-v4p1-flash` |
| `FIREWORKS_BASE_URL` | Optional | Server only | OpenAI-compatible base URL. Default: `https://api.fireworks.ai/inference/v1` |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Optional | Server only | Server-side names the `api/` functions read first; they fall back to the `VITE_` values |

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

`npm run test:integration` covers authentication, hackathon access rules, the interview transition functions and extraction claims, and the matching function's access rules (requires migration 0008). Notes:

- The matching **flow** tests create confirmed profiles that other members of that hackathon can see through matching. They run only with `MATCHYO_MATCHING_E2E=1`, preferably against a non-production project.
- Each run creates clearly labelled disposable accounts: `matchyo-e2e-<timestamp>@example.com` for the auth and hackathon suites, and seven `matchyo-e2e-i<n>-<timestamp>@example.com` accounts (i0 to i6) for the interview suite.
- The interview suite joins an existing published, joinable listing, is skipped when none exists, never modifies the listing, and includes two real-time waits (31 s for the extraction cooldown, 91 s for claim expiry), so it takes several minutes.
- The suites cannot delete accounts with the publishable key. After a run, remove them in the Supabase SQL Editor; this also deletes their profiles, memberships, interviews, messages and participant profiles:

```sql
delete from auth.users where email like 'matchyo-e2e-%';
```

## Security and limitations

**Security**

- **Row Level Security everywhere.** Browser reads go through RLS policies: own rows only for memberships, interviews and profiles; published listings for everyone; admin tables for administrators only.
- **Writes only through database functions.** Interview, profile and extraction writes go through `SECURITY DEFINER` functions with ownership checks (`auth.uid()`), an empty `search_path` and execute grants for `authenticated` only. Clients have no direct write grants on those tables.
- **No service-role key.** The API runs as the signed-in participant using the publishable key and their session token.
- **Server-side secrets.** `FIREWORKS_API_KEY` is read only in `server/fireworks.ts`, never in browser code, logs or Git.
- **Safe logging.** Logs record event names, endpoint names, error classes and codes, never API keys, authorization headers, prompts, participant answers, transcripts, profile fields, user IDs or hackathon slugs.
- **Private transcripts.** Only the owner can read their interview. Admins see completion statuses, never content.
- **Matching isolation.** Other participants see a confirmed profile only through `matching_candidates()`, which returns matching fields only. Display names are the only public identity.
- **Explicit admin roles.** Admin status comes from `admin_roles`, granted manually with SQL. There is no admin sign-up or client-side promotion path.

**Access by route**

| Route | Access |
|---|---|
| `/`, `/hackathons`, `/hackathons/:slug` | Public; published listings are readable signed out |
| `/login`, `/signup` | Signed-out users only |
| `/dashboard`, `/my-hackathons`, `/hackathons/:slug/interview`, `/hackathons/:slug/profile` | Signed-in users only |
| `/hackathons/:slug/matches`, `/hackathons/:slug/matches/:profileId` | Members of that hackathon with a confirmed profile (enforced by the server and database) |
| `/admin/hackathons` and sub-routes | Administrators only |

Route guards are a navigation convenience, not a security boundary. See [`api/README.md`](api/README.md) for each endpoint's requests, responses and safeguards.

**Current limitations**

- Connection requests, accepted connections and contact sharing are not built yet (see the [Roadmap](#roadmap)).
- Profile extraction with the production Fireworks key has been confirmed working in production, but a broader quality evaluation has not been completed yet.
- Leaving a hackathon is not implemented.
- Per-user rate limiting on the API is in memory and best effort across Vercel instances; the hard limits are the database state machine and extraction claims.
- Email confirmation is currently disabled in the Supabase project. If it is re-enabled, sign-up shows a "check your inbox" message instead of signing the user in.

## Buildathon acknowledgement

Matchyo was created for the **Fireworks Ultra-fast Buildathon**, in the **Indie track**, using Fireworks Nexus in the development workflow and Fireworks AI in the running product.

## License

This repository does not include a license file yet. No open-source license has been granted.
