# Performance

The Diagnostics dialog shows the most recent thread-switch timings from this browser tab. It also shows connection and live AI availability.

The server validates metric names, numeric ranges, IDs and source enums. It stores at most 200 events per session and 2,000 globally with a one-day retention period. Reads are scoped to the current signed session. These events are browser-reported diagnostics, not trusted billing records or tamper-proof measurements.

Run `pnpm build` then `pnpm benchmark:built` for isolated localhost HTTP timings. The benchmark measures the combined source and brief response plus JSON parsing, thirty warm samples after ten initial samples, plus three recorded reply streams. Raw samples and p50/p95 are written under `deliverables/verification` with source hashes.

The benchmark excludes React paint, WAN conditions, deployed proxy overhead, paid inference and human task duration. Recorded reply streaming deliberately paces text; that terminal duration is playback, not model generation time. No percentage time-saving or employer ROI claim is justified by these measurements alone.
