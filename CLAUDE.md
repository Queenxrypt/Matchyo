# CLAUDE.md

## Project identity

You are working on Matchyo, an AI-powered hackathon teammate discovery and matching platform.

Official tagline: "Find your people. Build together."

Before making product or architecture decisions, read `README.md` for the product overview, architecture and current status. Read `AGENTS.md` for shared engineering rules.

## Hackathon context

- Competition: Fireworks Ultra-fast Buildathon
- Track: Indie
- Model option: Open + closed weights
- Coding agent: Claude Code
- Coding workflow: Fireworks Nexus
- Runtime AI: Fireworks AI

The project must demonstrate meaningful Fireworks Nexus use during development and meaningful Fireworks AI use in the working product.

Do not confuse Fireworks Nexus with the Fireworks runtime API.

## Core instructions

1. Follow the approved product scope described in `README.md`; it is the source of truth for what is built.
2. Follow `AGENTS.md` for engineering, security and testing requirements.
3. Build incrementally. Do not attempt to implement the entire product in one task.
4. Prioritise a complete, working participant journey.
5. Do not invent features, alter approved product decisions or expand the MVP without asking.
6. Do not use mock data to make unfinished functionality appear complete.
7. Do not claim a feature works until it has been implemented and tested.
8. Explain significant technical decisions before making changes that affect architecture or scope.

## Development workflow

Before implementing a task:

1. Inspect the existing project structure.
2. Read the relevant project documentation.
3. Identify the files and components affected.
4. Explain the implementation plan briefly.
5. Implement only the requested scope.
6. Run relevant checks and tests.
7. Report what changed, what was tested and what remains.

Do not overwrite existing work without inspecting it first.

## Technology

Use the approved stack:

- React
- TypeScript
- Vite
- Tailwind CSS
- Supabase
- Fireworks AI
- GitHub
- Vercel

Use the existing project configuration where possible. Do not replace tools or frameworks without approval.

## Fireworks requirements

Use Fireworks Nexus as the coding-agent model routing workflow.

Use Fireworks AI runtime inference for actual Matchyo functionality, including the structured interview, profile extraction, embeddings and match explanations.

Keep all runtime API calls server-side. Do not expose Fireworks API credentials in frontend code.

When implementing AI features, use structured outputs and validate them before saving. Keep deterministic business logic outside the LLM.

Do not claim Nexus usage, savings or performance results without evidence from the actual account and workflow.

## Product-specific rules

- A Matchyo account can join multiple hackathons.
- Every hackathon has its own membership and event-specific interview and preferences.
- Participants can only be matched with eligible participants in the same hackathon.
- Participants must review and confirm generated profiles before matching.
- Matching scores are deterministic.
- LLM-generated explanations must be grounded in actual profile data.
- Connection requests must be accepted before voluntarily shared contact information is revealed.
- No in-app messaging in the MVP.
- Hackathon listings are managed internally by administrators.

## Visual direction

Use the approved dark-first Matchyo identity:

- Ink: #161316
- Deep burgundy: #270A0A
- Burgundy: #6D261F
- Orange: #FF6D29
- Coral: #F15A3A
- Warm white: #FFE2D2

Use Manrope and Inter as font fallbacks.

Keep the interface polished, editorial and clear. Avoid generic template layouts, excessive gradients and decorative elements that do not support the product.

Do not change the official tagline.

## Git and delivery

- Keep `.env` and all secrets out of Git.
- Maintain `.env.example` with placeholder values only.
- Use meaningful commit messages.
- Do not commit generated secrets, local credentials or unnecessary build artifacts.
- Run the production build and relevant checks before reporting a task as complete.

## Current build stage

The first implementation task is project foundation only.

Do not implement authentication, database migrations, AI interviews, matching, connections or admin functionality until the foundation has been reviewed and approved.

The foundation task should establish the application structure, dependencies, routing, styling tokens, Supabase client configuration, environment variable examples, README and a basic landing page.

When finished, report the actual files created, dependencies installed, commands run, build results and outstanding setup requirements.
