# Server-side functions

This folder is reserved for Matchyo's server-side code, deployed as Vercel Functions.

Nothing is implemented here yet. Later tasks will add endpoints for:

- The structured AI interview (Fireworks AI inference)
- Structured profile extraction (Fireworks AI)
- Embeddings (Fireworks AI)
- Grounded match explanations (Fireworks AI)

Rules for this folder:

- All Fireworks AI calls happen here, never in `src/` browser code.
- `FIREWORKS_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` may only be read here.
- Validate every request payload and verify the caller's Supabase session and permissions.
- Never log secrets or interview content.
