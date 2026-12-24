import { useCallback, useEffect, useRef, useState } from 'react';
import type { Thread } from '../domain.js';
import { extractionSchema, evidenceSchema } from '../contracts.js';
import { deriveTriage, sanitizeTriage, diffBriefs, type BriefChange } from '../triage.js';
import type { Brief, ThreadRow } from '../queue-model.js';
import { api, isOffline, request, setOffline } from '../transport.js';
import { workspaceStorage } from '../local-state.js';
import { scenarioInstant } from '../workflow.js';
import { validateExtraction } from '../validation.js';

export type Bootstrap = {
  liveEnabled: boolean;
  disabledReason: string | null;
  userTimezoneDefault: string;
  modelSnapshot: string;
};
export function validateBrief(
  thread: Thread,
  value: { extraction?: unknown; evidence?: unknown; triage?: unknown },
): Brief {
  const extraction = extractionSchema.parse(value.extraction);
  const evidence = evidenceSchema.array().parse(value.evidence);
  if (validateExtraction(thread, extraction, evidence).length)
    throw new Error('This read could not be validated. Read again to retry.');
  return {
    thread,
    extraction,
    evidence,
    triage:
      sanitizeTriage(value.triage, thread, extraction, evidence) ??
      deriveTriage(thread, extraction, evidence),
  };
}
export const rowFor = (b: Brief): ThreadRow => ({
  id: b.thread.id,
  version: b.thread.version,
  subject: b.thread.subject,
  preview: b.thread.preview,
  latestSender: b.thread.latestSender,
  latestSentAt: b.thread.messages.at(-1)?.sentAt ?? null,
  messageCount: b.thread.messages.length,
  triage: b.triage,
});
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
export function useWorkspace() {
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [rows, setRows] = useState<ThreadRow[]>([]);
  const [selected, setSelected] = useState(
    () => new URLSearchParams(location.search).get('t') ?? 'recruiter-coordination',
  );
  const [brief, setBrief] = useState<Brief | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOfflineState] = useState(false);
  const [ready, setReady] = useState(false);
  // Until the server answers, the bundled examples stand in for it.
  const [connected, setConnected] = useState(false);
  const connection = useRef(deferred());
  const [attempt, setAttempt] = useState(0);
  const [offset, setOffset] = useState(0);
  const [tick, setTick] = useState(Date.now());
  const [changes, setChanges] = useState<BriefChange[]>([]);
  const cache = useRef(new Map<string, Brief>());
  const latest = useRef(new Map<string, Brief>());
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const [metrics, setMetrics] = useState<{ operation: string; durationMs: number }[]>([]);
  const record = useCallback(
    (operation: string, durationMs: number) =>
      setMetrics((m) => [...m.slice(-49), { operation, durationMs }]),
    [],
  );
  // Threads read from the bundled examples. The server's copy replaces one without that being news.
  const bundled = useRef(new Set<string>());
  const publish = useCallback((next: Brief, fromExamples = false) => {
    const known = latest.current.get(next.thread.id);
    const previous = bundled.current.has(next.thread.id) ? undefined : known;
    if (fromExamples) bundled.current.add(next.thread.id);
    else bundled.current.delete(next.thread.id);
    cache.current.set(`${next.thread.id}.${next.thread.version}`, next);
    latest.current.set(next.thread.id, next);
    setRows((rows) => {
      const found = rows.some((r) => r.id === next.thread.id);
      return found
        ? rows.map((r) => (r.id === next.thread.id ? rowFor(next) : r))
        : [rowFor(next), ...rows];
    });
    if (selectedRef.current === next.thread.id) {
      setBrief(next);
      if (previous && previous.thread.version !== next.thread.version)
        setChanges(diffBriefs(previous, next));
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setError(null);
      setOffline(true);
      const { signal } = controller;
      const server = (async () => {
        await request('/api/v1/session', { method: 'POST', body: '{}', signal });
        return Promise.all([
          request<Bootstrap>('/api/v1/bootstrap', { signal }),
          request<{ threads: ThreadRow[] }>('/api/v1/threads', { signal }),
        ]);
      })().catch(() => null);
      await workspaceStorage.ready();
      const examples = await Promise.all([
        api<Bootstrap>('/api/v1/bootstrap'),
        api<{ threads: ThreadRow[] }>('/api/v1/threads'),
      ]);
      if (signal.aborted) return;
      const saved = Number(workspaceStorage.getItem('threadline.clock.v1') ?? 0);
      setOffset(Number.isFinite(saved) && saved >= 0 && saved < 365 ? saved : 0);
      setRows(examples[1].threads);
      setReady(true);
      const answer = await server;
      if (signal.aborted) return;
      const [b, list] = answer ?? examples;
      setOffline(!answer);
      setOfflineState(!answer);
      setBootstrap(b);
      setRows(list.threads);
      if (!list.threads.some((r) => r.id === selectedRef.current))
        setSelected(list.threads[0]?.id ?? '');
      setConnected(true);
      connection.current.resolve();
    };
    void load().catch((e) => {
      if (!controller.signal.aborted) {
        setError(String(e));
        setLoading(false);
      }
    });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    if (!ready || !selected) return;
    // A thread the examples don't hold waits for the server that does.
    if (!connected && selected.startsWith('mail-')) return;
    const controller = new AbortController();
    const started = performance.now();
    const cached = latest.current.get(selected);
    setBrief(cached ?? null);
    setLoading(!cached);
    setChanges([]);
    setError(null);
    const load = async () => {
      const detail = await api<Brief>(`/api/v1/threads/${selected}`, { signal: controller.signal });
      const thread = detail.thread;
      if (thread.id !== selected) throw new Error('The server returned a different thread.');
      // A newer message may have arrived while this detail request was in flight.
      const latestBrief = latest.current.get(selected);
      if (latestBrief !== cached && latestBrief && latestBrief.thread.version !== thread.version)
        return;
      const sessionRead = cache.current.get(`${thread.id}.${thread.version}`);
      let next = sessionRead?.extraction.source === 'live' ? sessionRead : null;
      if (!next) {
        const data =
          !thread.id.startsWith('mail-') && detail.extraction.source === 'live'
            ? await api<Brief>(
                `/api/v1/threads/${selected}/intelligence?version=${thread.version}&source=recorded`,
                { signal: controller.signal },
              )
            : detail;
        next = validateBrief(thread, data);
      }
      if (!controller.signal.aborted) {
        if (latest.current.get(selected) !== latestBrief) return;
        publish(next, !connected);
        record('Thread switch', performance.now() - started);
      }
    };
    void load()
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : 'Could not load this thread.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    const url = new URL(location.href);
    url.searchParams.set('t', selected);
    history.replaceState(null, '', url);
    return () => controller.abort();
  }, [ready, connected, selected, attempt, publish, record]);
  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const now = (id: string) =>
    id.startsWith('mail-') ? new Date(tick).toISOString() : scenarioInstant(offset);
  const advance = () =>
    setOffset((n) => {
      const next = n + 1;
      try {
        workspaceStorage.setItem('threadline.clock.v1', String(next));
      } catch {
        /* In-memory clock remains usable. */
      }
      return next;
    });
  const addMail = async (input: {
    subject: string;
    senderName: string;
    senderEmail: string;
    body: string;
  }) => {
    await connection.current.promise;
    if (isOffline()) throw new Error('Reconnect before adding mail.');
    const result = await api<Brief>('/api/v1/threads', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    selectedRef.current = result.thread.id;
    publish(validateBrief(result.thread, result));
    setSelected(result.thread.id);
    setTick(Date.now());
  };
  /** The version to add to. The server's can be newer than the example first shown for it. */
  const currentVersion = async (shown: Thread) => {
    await connection.current.promise;
    if (bundled.current.has(shown.id) && !isOffline())
      return (await api<Brief>(`/api/v1/threads/${shown.id}`)).thread.version;
    return latest.current.get(shown.id)?.thread.version ?? shown.version;
  };
  const append = async (body: string, direction: 'incoming' | 'outgoing' = 'incoming') => {
    if (!brief) return;
    const threadVersion = await currentVersion(brief.thread);
    const result = await api<Brief>(`/api/v1/threads/${brief.thread.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ threadVersion, direction, body }),
    });
    publish(validateBrief(result.thread, result));
    setTick(Date.now());
  };
  const appendExample = async () => {
    if (!brief) return;
    const threadVersion = await currentVersion(brief.thread);
    const result = await api<Brief>(`/api/v1/threads/${brief.thread.id}/append`, {
      method: 'POST',
      body: JSON.stringify({ threadVersion, scenario: 'reply_received' }),
    });
    publish(validateBrief(result.thread, result));
    advance();
  };
  const reset = async () => {
    await connection.current.promise;
    await api('/api/v1/reset', { method: 'POST', body: '{}' });
    cache.current.clear();
    setSelected('recruiter-coordination');
    latest.current.clear();
    setBrief(null);
    setReady(false);
    setConnected(false);
    connection.current = deferred();
    setOffset(0);
    workspaceStorage.removeItem('threadline.clock.v1');
    setAttempt((n) => n + 1);
  };
  return {
    bootstrap,
    rows,
    selected,
    select: setSelected,
    brief,
    loading,
    error,
    offline,
    connected,
    ready,
    changes,
    dismissChanges: () => setChanges([]),
    now,
    advance,
    offset,
    publish,
    addMail,
    append,
    appendExample,
    reset,
    metrics,
    record,
    retry: () => {
      setReady(false);
      setConnected(false);
      connection.current = deferred();
      setLoading(true);
      setAttempt((n) => n + 1);
    },
  };
}
export type Workspace = ReturnType<typeof useWorkspace>;
