import { useCallback, useEffect, useRef, useState } from 'react';
import { stream } from '../transport.js';
import type { Brief } from '../queue-model.js';
import { validateBrief } from './workspace.js';

export function useReading(
  brief: Brief | null,
  selected: string,
  live: boolean,
  publish: (b: Brief) => void,
) {
  const [statuses, setStatuses] = useState<
    Record<string, { state: 'running' | 'failed' | 'idle'; error?: string }>
  >({});
  const attempted = useRef(new Set<string>());
  const controller = useRef<AbortController | null>(null);
  const key = brief ? `${brief.thread.id}.${brief.thread.version}` : '';
  const active = useRef(key);
  active.current = brief?.thread.id === selected ? key : '';
  const analyze = useCallback(async () => {
    if (!brief || !live) return;
    const { thread } = brief;
    const requestKey = `${thread.id}.${thread.version}`;
    attempted.current.add(requestKey);
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const current = () =>
      !abort.signal.aborted && controller.current === abort && active.current === requestKey;
    setStatuses((s) => ({ ...s, [requestKey]: { state: 'running' } }));
    try {
      await stream(
        `/api/v1/threads/${thread.id}/analyze`,
        { threadVersion: thread.version, mode: 'live' },
        (event) => {
          if (
            !current() ||
            event.threadId !== thread.id ||
            event.threadVersion !== thread.version ||
            event.mode !== 'live'
          )
            return;
          if (event.type === 'analysis.completed') {
            const next = validateBrief(thread, event.payload);
            publish(next);
            setStatuses((s) => ({
              ...s,
              [requestKey]:
                next.extraction.source === 'live'
                  ? { state: 'idle' }
                  : {
                      state: 'failed',
                      error:
                        'The AI read could not be verified against the mail. Your quick read is available.',
                    },
            }));
          } else if (event.type === 'run.failed')
            setStatuses((s) => ({
              ...s,
              [requestKey]: {
                state: 'failed',
                error: String(
                  event.payload.message ?? 'Could not read this mail. Retry to try again.',
                ),
              },
            }));
          else if (event.type === 'run.cancelled')
            setStatuses((s) => ({
              ...s,
              [requestKey]: {
                state: 'failed',
                error: 'The read was interrupted. Retry to try again.',
              },
            }));
        },
        abort.signal,
      );
    } catch (e) {
      if (current())
        setStatuses((s) => ({
          ...s,
          [requestKey]: {
            state: 'failed',
            error: e instanceof Error ? e.message : 'Could not read this mail.',
          },
        }));
    }
  }, [brief, live, publish]);
  useEffect(() => {
    if (
      brief?.thread.id === selected &&
      brief.thread.id.startsWith('mail-') &&
      brief.extraction.source !== 'live' &&
      live &&
      !attempted.current.has(key)
    )
      void analyze();
  }, [brief, selected, live, key, analyze]);
  useEffect(
    () => () => {
      controller.current?.abort();
      setStatuses((s) =>
        s[key]?.state === 'running'
          ? {
              ...s,
              [key]: {
                state: 'failed',
                error: 'Reading stopped when you left the thread. Retry to finish the AI read.',
              },
            }
          : s,
      );
    },
    [selected, key],
  );
  return { ...statuses[key], state: statuses[key]?.state ?? 'idle', analyze };
}
