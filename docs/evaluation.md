# Evaluation

`pnpm test` runs domain, API/persistence/provider/protocol regressions, React workflow tests and offline-bundle tests. `pnpm fixtures:validate` checks the ten base scenarios and appended reply against exact quote slices, ownership, coverage and relationships. `pnpm smoke:built` launches the compiled application on an isolated port with an in-memory database, checks built assets/readiness/all ten briefs, and exercises recorded SSE analysis/reply.

The regression suite checks request validation, sign-in cookies and origin headers, scoped idempotency, admission limits, durable restart accounting, cache expiry, isolated metrics, source truncation, unsafe drafts, recipient selection, dates across timezone/DST boundaries, stale callback rejection, editing/review/copy, cancellation, reminders/undo, focus trapping, and offline append behavior. An actual OpenAI SDK HTTP mock verifies provider cancellation; it is not a paid model test.

The UI suite checks the decision queue, linked citations, local completion and undo, keyboard navigation, reply strategies and streamed drafts, reminders, and automatic reads on custom mail. It also exercises interrupted reads, stale responses, partial drafts and offline startup. Shared-store tests submit competing appends from separate app instances and verify that only the current source version can change.

Semantic axe checks in jsdom cover the initial view and dialogs. The release review also exercises the built app in Chromium at 360, 390, 1024 and 1440 pixels in light and dark appearances. Browser automation covers representative workflows. Native screen-reader testing and broad live-model quality evaluation are separate.

`pnpm benchmark:built` writes repeatable local HTTP measurements, corpus results and source SHA-256 hashes. All eleven corpus variants must validate. The validator does not establish semantic model accuracy, user task success, or real productivity gains. Employer evidence should distinguish these dimensions.

Future live evaluation should annotate unsupported claims, wrong owners/dates, coverage omissions, incomplete/failed responses, review friction, latency and cost over repeated runs. Record the exact model, prompt, schema, source hash, source window and environment; never report a single plausible answer as a reliability score.
