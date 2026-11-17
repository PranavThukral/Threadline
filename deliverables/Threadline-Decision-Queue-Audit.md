# Threadline decision queue audit

November 17, 2026. Continued from the existing decision-queue work in the original checkout at base commit `dbae6b9`.

| Finding | Change and evidence |
| --- | --- |
| The interrupted component split left the application unable to compile. | Restored the app shell and controller, then built and tested the client and API on Node 26.13.0. |
| Reviewing an email took multiple sequential requests. | The default reader validates the combined thread and brief returned by the detail endpoint. Reviewed examples still open with authored guidance. The local benchmark records 30 warm samples. |
| A remaining promise could disappear from the queue. | A grounded viewer commitment stays actionable when the conversation has no outstanding dependency on someone else. The quick read also recognizes explicit first-person promises and associates dates with their evidence. |
| Overlapping quotes and evidence in a second message could lead to the wrong passage. | Source navigation selects the requested span, expands its message and connects completion evidence to the original note. The server and browser share checks for ownership, source offsets, claim relationships and calendar dates. |
| Leaving an automatic read could leave a permanent reading indicator. | Switching threads cancels the request, retains the available brief, rejects late events and offers retry when the thread is reopened. Model validation failures retain a labelled quick read. |
| Undoing the first checked item could leave its saved value behind. | Undo restores the saved state as well as the checkbox. Historic dismissed items retain their disposition. Reset clears in-tab drafts. |
| Reply and reminder controls could describe the wrong recipient or destination. | The composer resolves recipients from the latest message. Waiting threads show saved nudge dates. The mail dialogs name the model when adding text triggers live analysis. |
| The production dependency audit reported 28 advisories. | Updated affected dependencies and repeated `pnpm audit --prod`. The registry reported zero production advisories for the release lockfile. |

## Verification

The local release checks cover formatting, lint, TypeScript, 149 tests, fixture validation, the production build, and a smoke test of the built server. All ten base examples and the appended-reply variant passed structural and citation checks. A shared-store integration test submitted the same source version from two app instances and verified that exactly one append succeeded.

Chromium review covered 1440×900 in light and dark, 1024×768, 390×844 and 360×740. The browser exercised a recorded reply stream, add mail, append message and queue reclassification. Automated accessibility scans included contrast on the rendered reader, composer and mail dialogs. No horizontal page overflow or uncaught page errors were observed in these checks.

[Desktop reader](verification/decision-queue-desktop.png) · [Mobile queue](verification/decision-queue-mobile.png) · [Local timing samples and methodology](verification/Local-Benchmark.md)

## Scope of the evidence

Automated AI tests use provider doubles and local HTTP services. They cover grounding, stream handling, recovery, current-note constraints and cost accounting. They do not estimate accuracy across real inboxes. The browser review used Chromium and did not include native screen readers. Local HTTP timings exclude rendering, network latency and model inference.
