# Server-side functions (`api/`)

Matchyo's server-side endpoints, deployed as Vercel Functions. Vercel deploys **every** source file in this folder as its own function, so this folder contains only the four endpoint files below (plus this README). Shared helpers live in [`../server/`](../server), which is bundled into the functions but never routed.

## Rules for this folder

- All Fireworks AI calls happen here (through `server/fireworks.ts`), never in `src/` browser code. `FIREWORKS_API_KEY` is read only on the server.
- Every endpoint verifies the caller's Supabase session with `auth.getUser()` and then works through a user-scoped Supabase client built from the caller's own token. Row Level Security and the database transition functions enforce ownership and sequencing. No service-role key is used.
- All interview and profile writes go through the `SECURITY DEFINER` database functions from migrations 0005–0007; there is no direct table write path.
- Every request payload is validated. Error responses carry a safe `message` only; secrets, tokens and interview content are never logged or returned in errors.

## Endpoints

All endpoints are `POST`, take a JSON body, and require `Authorization: Bearer <Supabase access token>`. `slug` is the hackathon's URL slug; the caller must be a member of that hackathon.

Common error statuses: `400` invalid request, `401` missing or expired session, `404` hackathon unavailable, not a member, or a record not found for this user, `409` the request conflicts with the current state (for example a concurrent request already did the work), `429` too many requests, `500` unexpected error.

### `POST /api/interview/turn` — `interview/turn.ts`

Starts, resumes and advances the participant's interview for one hackathon.

- Body: `{ slug, questionMessageId?, answerText? }`. Send no answer to start or resume; send `answerText` together with the id of the pending question to answer it.
- Starts the interview with its first core question if none exists (atomic and idempotent).
- Saves the answer first. A stale or duplicate submission is not saved twice; the current state is returned instead.
- Immediately appends the next of the six approved core questions in order (no AI, no follow-ups), or completes the interview after the sixth answer.
- Response: `{ status, currentCoreIndex, coreQuestionCount, messages[] }`.

### `POST /api/interview/extract` — `interview/extract.ts`

Generates the structured profile draft from a completed interview.

- Body: `{ slug }`.
- Takes an atomic database extraction claim first (`extraction_claim`). Only one extraction per membership can run at a time, attempts are rate-limited by a 30-second cooldown, and an abandoned claim expires after 90 seconds.
- On success, saves the validated profile and marks extraction complete in one transaction (`extraction_complete`, guarded by the claim token). A successful extraction is never repeated, even if the result was empty.
- On AI failure, or when no key is configured, releases the claim (`extraction_fail`) and stores a blank draft for manual entry. Profile content the participant has already written is never overwritten.
- Response: `{ profile, extractionFailed, aiAvailable }`. `extractionFailed: true` means the draft is blank and was not AI-generated.
- `409` if the interview isn't complete or a profile already exists; `429` while another extraction is in progress or during the cooldown.

### `POST /api/profile/edit` — `profile/edit.ts`

Saves the participant's edits to their profile.

- Body: `{ slug, fields: { skills[], project_interests[], experience_summary, preferred_roles[], hackathon_goal, teammate_preferences } }`.
- Validates and normalises the fields (at most 10 items per list, 80 characters per item, 2,000 characters per text field). Empty sections are allowed.
- Editing a confirmed profile returns it to draft until it is confirmed again.
- Response: `{ profile }`. `400` with `fieldErrors` when validation fails.

### `POST /api/profile/confirm` — `profile/confirm.ts`

Confirms a draft profile, which is required before the profile can be used for matching.

- Body: `{ slug }`.
- At least one section must be filled in; a completely blank profile cannot be confirmed.
- Response: `{ profile }`. `400` for a blank profile, `404` if no profile exists yet, `409` if it is already confirmed.

### `POST /api/matching/list` — `matching/list.ts`

Teammate recommendations for one hackathon the caller has joined. No AI is called.

- Body: `{ slug }`. Only the slug selects the hackathon; any other field is ignored.
- Candidates come from the migration 0008 `matching_candidates()` function under the caller's JWT: other confirmed members of the same published hackathon, never the caller, never drafts, matching fields only.
- Scores and explanations come from `server/matching/scoring.ts` (deterministic; same input, same output).
- Response: `{ state: 'ready', hackathon, matches[] }` (matches may be empty) or `{ state: 'profile_required', hackathon, profileStatus: 'missing' | 'draft' }`.
- `404` when the hackathon is unavailable (unknown or unpublished) or the caller isn't a member; `429` when rate-limited.
