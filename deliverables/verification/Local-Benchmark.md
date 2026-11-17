# Local verification benchmark

Measured 2026-11-17T20:06:52.225Z, v26.13.0.

Windows localhost, one Node process, SQLite in memory, four independent anonymous sessions (one per pass), recorded corpus, no network shaping.

One combined thread and brief HTTP response with JSON parsing per switch; no React paint, provider latency, or user time saved measured. Pass 0 is excluded from warm percentiles. Recorded reply pacing is artificial playback.

- Warm source + brief: p50 4.45 ms; p95 8.95 ms; 30 samples.
- Recorded replies: 14.0 ms first delta / 119.4 ms terminal; 5.8 ms first delta / 100.8 ms terminal; 6.1 ms first delta / 109.6 ms terminal.
- Corpus: 11/11 pass structural and evidence validation, including the appended reply. This does not measure live-model semantic accuracy.

[Raw samples, corpus checks and source hashes](local-benchmark.json).
