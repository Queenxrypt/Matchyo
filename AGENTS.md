# AGENTS.md

# Matchyo Engineering Instructions

## 1. Source of truth

`README.md` describes the product, the implemented and out-of-scope features, the architecture and the honest current status. The approved product decisions recorded there are the source of truth.

`CLAUDE.md` defines Claude Code's project-specific workflow.

This file defines shared engineering rules for all coding agents.

If an instruction appears to conflict with the approved product brief, stop and ask for clarification. Do not silently change product scope.

## 2. Engineering principles

- Prefer simple, maintainable implementations.
- Use TypeScript throughout the application.
- Avoid unnecessary dependencies.
- Keep components focused and reusable.
- Separate presentation, business logic and data access.
- Use clear naming conventions.
- Avoid duplicated logic.
- Do not leave unfinished placeholder implementations presented as working features.

## 3. Frontend

- Use React functional components and hooks.
- Use TypeScript types for component props and application data.
- Keep reusable UI components separate from page-level components.
- Handle loading, empty, success and error states.
- Ensure responsive layouts.
- Support keyboard navigation and accessible form controls.
- Keep styling consistent with Matchyo's approved visual identity.

## 4. Backend and Supabase

Supabase is the backend platform and includes PostgreSQL, authentication, storage, APIs and Row Level Security.

- Keep database access organised.
- Use migrations for database changes.
- Do not make undocumented production schema changes.
- Use Row Level Security for user and event-level data access.
- Validate permissions on the server, not only in the frontend.
- Do not use the service-role key in browser code.
- Keep privileged operations in trusted server-side environments.
- Use explicit database constraints and relationships.

## 5. Multi-hackathon data isolation

A participant can belong to multiple hackathons.

Keep general account information separate from event-specific participation information.

Every event-specific interview, preference, profile, embedding and match must be associated with the correct hackathon membership.

Matching queries must enforce the same-hackathon boundary.

Never assume that joining one event grants access to another event's participant data.

## 6. AI implementation

Use Fireworks AI for the product's runtime AI functionality.

AI must provide real product value, not decorative or token integrations.

### Interview

- Follow the six approved core questions, in a fixed order, one at a time.
- Do not generate follow-up questions; the interview is exactly the six core questions.
- Support saving and resuming interviews.
- Validate structured AI outputs.
- Preserve interview state and completion status.
- Allow participants to review and correct extracted profile data.

### Profile extraction

- Extract only information supported by participant responses.
- Do not invent skills, experience, interests or preferences.
- Keep structured fields consistent with the database schema.

### Matching

- Calculate scores using deterministic application logic.
- Keep scoring criteria and weights explicit.
- Do not allow an LLM to decide or invent numerical match scores.
- Generate explanations only from verified participant profile data.
- Filter candidates to eligible participants in the same hackathon.

### Embeddings

Use embeddings only where they improve meaningful comparisons, such as project interests and goals.

Do not make embedding similarity the entire matching system.

## 7. API and secrets

- Keep Fireworks API calls server-side.
- Never expose API keys or privileged credentials in frontend bundles.
- Validate request payloads.
- Return safe and useful error messages.
- Avoid logging secrets or sensitive interview content.
- Apply appropriate rate limits to AI endpoints.
- Validate all data before database writes.

## 8. Privacy and permissions

- Users can edit their own profiles, not other participants' profiles.
- Users must only access data they are authorised to see.
- Contact details are revealed only after an accepted connection and according to the owner's sharing preferences.
- Protect interview transcripts and personal data.
- Admin privileges must be explicitly assigned and verified.
- Do not rely on hidden frontend buttons as a security boundary.

## 9. Connections

The MVP supports connection requests and accepted connections.

It does not include direct messaging, group chat, calls or file sharing.

Do not introduce these features.

## 10. Testing

Test important behaviour, including:

- Authentication and access control.
- Hackathon membership.
- Event-specific data isolation.
- Interview progress and completion.
- Profile extraction and validation.
- Matching score calculation.
- Same-hackathon candidate filtering.
- Connection request acceptance and rejection.
- Contact information visibility.
- Admin permissions.

Run TypeScript checks, relevant tests and production builds.

Do not report passing checks that were not actually run.

## 11. Scope control

The MVP excludes:

- Automated hackathon scraping.
- External organiser portals.
- Automatic team formation.
- Direct messaging.
- Group chat.
- Voice or video calls.
- File sharing.
- Complex team management.
- Native mobile applications.
- Subscriptions and payment processing.

Do not add features, tables, dependencies or services without a clear requirement in the product brief or explicit approval.

## 12. Git and documentation

- Never commit `.env` files or secrets.
- Maintain `.env.example` with placeholder values.
- Keep documentation aligned with implemented behaviour.
- Use meaningful commit messages.
- Do not commit unnecessary generated files.
- Review changes before committing.
- Do not overwrite existing work without inspecting it.

## 13. Completion reports

After each implementation task, report:

1. What was implemented.
2. Files created or modified.
3. Dependencies added or removed.
4. Tests and commands executed.
5. Build and type-check results.
6. Known issues or remaining work.

Be precise. Distinguish implemented functionality from planned functionality.
