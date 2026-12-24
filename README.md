# Threadline

[Open the live decision queue](https://threadline-five-rust.vercel.app)

Threadline reads a conversation and shows who owes the next move, when it is due, and which lines support that reading. Start with the ten reviewed example threads or paste an email of your own. Use the queue to find a decision, follow a citation back to the message, and draft a reply using facts you supply. Sending stays in your mail app.

## Run

Use Node 26 (24 also works) and pnpm 11.19.0.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

Open http://localhost:3000. For development, `pnpm dev` runs the API and Vite together; open http://localhost:5173. A server-only `.env` is loaded at startup. The deployed app uses direct xAI Grok 4.3 through the Vercel AI SDK, with reasoning disabled, standard processing, no retries/model fallback and response storage disabled. Copy `.env.example`, add `XAI_API_KEY` and shared Turso credentials, then set `LIVE_AI_ENABLED=true`. Paid previews and deployments share a $0.25/day and $4 total application budget. Verified rates are $1.25/M input, $0.20/M cached input and $2.50/M output. Optional OpenRouter is selected explicitly with `AI_PROVIDER=openrouter` and retains its exact free-model/zero-price guards. Examples open with reviewed reads. A new or updated custom thread gets a cited quick read and one automatic AI attempt per version in the current tab when available. See [deployment](docs/deployment.md).

## Try the workflow

1. Open the recruiter conversation. Select a numbered citation to see the supporting sentence, then choose **Offer two times** to supply availability or **Write my own** to edit a reply directly.
2. Open **Waiting on the revised numbers**, save a reminder for tomorrow, and choose **Next day**. The thread moves into **Needs you**. Use **Thread options → Add Maya’s reply** to see the recommendation change.
3. Choose **Add mail → Scheduling** or paste a message with From and Subject headers. Add a follow-up from either person through **Thread options**. With live AI enabled, both operations start a new read automatically. If a read fails, the quick read stays visible and **Retry** is available.

4. Choose **Due** (or press **D**) to see every dated request and reminder across the queue on a two-week calendar. **Add to calendar** downloads them as an `.ics` file. A date the thread leaves open is marked for confirming, in the list and in the file.

Use **Ctrl/Cmd+K** to search threads and commands, or **?** for keyboard shortcuts. On a phone, select a thread to open the reader and use **Queue** to return.

## Verify

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm fixtures:validate
pnpm test
pnpm build
pnpm smoke:built
pnpm benchmark:built
pnpm audit --prod
```

The benchmark writes raw local HTTP timings, corpus checks, and source hashes to `deliverables/verification/`. These are recorded-mode timings, not measured provider performance or time saved.

## Actual implementation

React 19, TypeScript, Vite, plain CSS and Lucide; Fastify 5; strict Zod 4 contracts; Vercel AI SDK 7 with direct xAI streaming, plus optional OpenRouter and legacy OpenAI adapters; eventsource-parser; native SQLite for unfunded local demos and shared Turso SQLite for paid previews/Vercel for sessions, admission limits, costs, caches, runs and metrics; native IndexedDB for browser decisions with a localStorage fallback. Added mails are scoped to the signed session and expire within 24 hours. Turso shares them across API instances; unfunded native-SQLite previews hold them in memory. Reply notes and drafts remain in tab memory. See [architecture](docs/architecture.md).

The build uses separate client and server directories. Native SQLite requires one server instance with a persistent volume; Vercel uses shared database transactions and does not rely on a local file. Cached reads do not consume live requests. Each visit allows 12 provider attempts per hour and 24 per day, with a shared 250-attempt ceiling for xAI, 40 for optional OpenRouter, and clear reset times. Paid xAI previews require the same Turso database as production. Transactions enforce $0.25/day and $4 total caps, including concurrent reservations. Pruned cost rows roll into a permanent aggregate so reset/pruning cannot erase the total budget. The example corpus ships with the page and appears at once, so a sleeping server never leaves a visitor looking at a loading screen. When the server answers it takes over without moving the open thread. If it never does, the examples stay usable offline. There is no service worker guaranteeing a new offline page load.

See the [walkthrough](docs/demo-script.md), [AI behavior and limits](docs/ai-system.md), and [architecture](docs/architecture.md). The material in `deliverables/` also contains historical design reviews and measurements from earlier versions.
