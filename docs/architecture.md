# Architecture

The React client combines a ranked decision queue, an annotated source reader and a reply dock. Threadline uses Instrument Sans for controls and Newsreader for mail. Keyboard shortcuts, a command palette and mobile queue navigation use the same versioned workspace state.

| Boundary              | Implementation                                                                                                                           |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Source and recordings | `fixtures.ts`; NFC canonicalization, conservative duplicate removal, SHA-256 versions, exact quote spans; generated browser bundle       |
| Runtime contracts     | `contracts.ts` strict Zod structures and `validation.ts` relationship, owner, coverage, date and evidence validation                     |
| Provider              | `provider.ts`; bounded whole-message source envelope, strict structured analysis, actual streamed replies, abort signal                  |
| Paid model            | `xai-provider.ts`; direct Grok 4.3 via AI SDK 7, current-note prompts, no reasoning/retries/tools, standard processing and `store:false` |
| Free model            | `openrouter-provider.ts`; official SDK, fixed NVIDIA model, zero price ceilings, exact-quote grounding and content streaming             |
| Added mail            | `custom-mail.ts`; validated incoming mail; local memory or session-scoped hosted Turso storage with expiry/reset                         |
| API                   | `api.ts`; signed sessions, origin controls, version checks, idempotency, SSE, static serving and readiness                               |
| Durable state         | `store.ts` / `turso-store.ts`; local SQLite or shared remote SQLite, transactional admission, cost ledger, TTL caches and sessions       |
| Browser transport     | `transport.ts`; protocol identity and sequence checks, terminal-event enforcement, deadlines and cancellation                            |
| Browser decisions     | `local-state.ts`; IndexedDB plus localStorage fallback; versioned synthetic actions and saved follow-ups; drafts/facts in tab memory     |
| UI                    | `app.tsx`, `state/`, `ui/`, `styles.css`; request-generation guards, modal focus management, keyboard actions and responsive layout      |

Startup creates/reuses a signed session, loads bootstrap and the mail queue, then loads an example source and precomputed overview. New and updated custom mail receives a pattern read and one automatic live attempt per version per tab when enabled. Examples default to their reviewed read. Thread detail includes its source and brief in one response. The example clock preserves 10 AM New York through DST; added mails use the actual New York calendar for reminders and overdue checks. Missing timezone/ambiguous dates receive no automatic overdue claim. Selecting a mail aborts outstanding work and increments a context generation; late callbacks cannot update another context. Offline startup uses `offline.ts` and the generated bundle after the session request fails.

Live cache identity includes thread/version, mode, schema, prompt, normalizer and model. Live and recorded artifacts remain separate. Cache results are validated again before use. Analysis commands replay a validated cache hit without another provider call. A concurrent cache miss for the same source receives an explicit busy response; subscriber fan-out is not implemented. Appending the waiting scenario changes source version, invalidating versioned draft/action contexts; the change strip describes shifts in requests, dates and responsibility.

Run admission uses a SQLite write transaction. Unknown costs from interrupted calls retain their reservation. One process owns a native SQLite file; multiple replicas cannot share it. Vercel uses remote Turso write transactions with durable provider counters and active-run leases. Starting another function does not invalidate a running stream; leases expire after two minutes. Shared admission also prevents duplicate simultaneous provider analyses for the same source. Added mail and its cached overview survive a change of function instance, remain session-scoped, and expire/reset together.

Paid xAI local previews must also use the shared Turso store. Their $0.25 daily and $4 total caps apply across local and hosted calls. Pruning costs older than seven days rolls their amount into a permanent aggregate in the same transaction; repeated pruning cannot double-count or erase spend. Input reservations use a conservative byte-based prompt bound plus protocol overhead and the output cap. Successful SDK usage settles the reservation at the pinned model rates, including cached-input discounts. Missing usage retains its conservative reservation. These are application guards, not controls on other apps using the same API account.

Deliberate deviations from the specification: native SQLite replaces Drizzle; native IndexedDB replaces an idb wrapper; React effects and context guards replace a reducer/query-cache layer; plain CSS and accessible native controls replace Tailwind/Radix. The application has one view and does not add unused router/query libraries. Tests verify the behavior of these choices; this is not an exact implementation of every prescribed library.

The shared triage projection is browser-safe and can be derived from an extraction. Added-mail message updates are session-scoped, with a version check and a twelve-message limit; Turso updates check the stored version.
