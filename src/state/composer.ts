import { useEffect, useRef, useState } from 'react';
import type { Brief } from '../queue-model.js';
import type { ReplyOption } from '../triage.js';
import { stream } from '../transport.js';
import { lintDraft, recipientFor } from '../workflow.js';

type Draft = {
  open: boolean;
  option: ReplyOption | null;
  notes: string;
  text: string;
  inputKey: string;
  state: 'idle' | 'streaming' | 'ready' | 'partial';
  error: string | null;
};
const empty = (): Draft => ({
  open: false,
  option: null,
  notes: '',
  text: '',
  inputKey: '',
  state: 'idle',
  error: null,
});
const inputKey = (option: ReplyOption | null, notes: string) =>
  JSON.stringify([option?.id, notes.trim()]);
export function useComposer(brief: Brief | null, live: boolean, onCopy: (text: string) => void) {
  // Private notes and drafts deliberately never enter workspaceStorage.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const key = brief ? `${brief.thread.id}.${brief.thread.version}` : '';
  const active = useRef(key);
  active.current = key;
  const controller = useRef<AbortController | null>(null);
  const draft = drafts[key] ?? empty();
  const change = (patch: Partial<Draft>, target = key) =>
    setDrafts((s) => ({ ...s, [target]: { ...(s[target] ?? empty()), ...patch } }));
  useEffect(
    () => () => {
      controller.current?.abort();
      setDrafts((s) =>
        s[key]?.state === 'streaming'
          ? {
              ...s,
              [key]: {
                ...s[key],
                state: 'partial',
                error: 'Generation stopped. Edit the partial draft before copying.',
              },
            }
          : s,
      );
    },
    [key],
  );
  const generate = async (option = draft.option, notes = draft.notes) => {
    if (!brief) return;
    if (!recipientFor(brief.thread).length) {
      change({ error: 'Recipient identity is incomplete. Review the source before replying.' });
      return;
    }
    if (!live && (!option || option.intent === 'answer')) return;
    const facts = notes
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if ((option?.needs || !option) && !facts.length) {
      change({ error: 'Add your answer or facts before drafting.' });
      return;
    }
    if (facts.length > 5 || facts.some((s) => s.length > 300)) {
      change({ error: 'Use up to five facts, each no longer than 300 characters.' });
      return;
    }
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const current = () =>
      !abort.signal.aborted && controller.current === abort && active.current === key;
    change({
      open: true,
      option,
      notes,
      inputKey: inputKey(option, notes),
      state: 'streaming',
      error: null,
    });
    let text = '';
    const mode = live ? 'live' : 'recorded';
    try {
      await stream(
        `/api/v1/threads/${brief.thread.id}/replies`,
        {
          threadVersion: brief.thread.version,
          mode,
          intent: option?.intent ?? 'answer',
          facts: live ? facts : [],
          ...(option ? { optionId: option.id } : {}),
        },
        (event) => {
          if (
            !current() ||
            event.threadId !== brief.thread.id ||
            event.threadVersion !== brief.thread.version ||
            event.mode !== mode
          )
            return;
          if (event.type === 'draft.delta') {
            text += String(event.payload.text ?? '');
            change({ text });
          }
          if (event.type === 'draft.completed')
            change({
              text: String(event.payload.text),
              state: 'ready',
              error: (event.payload.lintFlags ?? []).join(' ') || null,
            });
          if (event.type === 'run.failed')
            change({
              state: 'partial',
              error: String(event.payload.message ?? 'The draft failed. Retry to try again.'),
            });
          if (event.type === 'run.cancelled')
            change({
              state: 'partial',
              error: 'Generation stopped. Edit the partial draft before copying.',
            });
        },
        abort.signal,
      );
    } catch (e) {
      if (current())
        change({
          state: 'partial',
          error: e instanceof Error ? e.message : 'Could not draft this reply.',
        });
    }
  };
  const open = (option: ReplyOption | null) => {
    controller.current?.abort();
    if (draft.option?.id === option?.id && (draft.text || draft.notes)) {
      change({ open: true });
      return;
    }
    change({ ...empty(), open: true, option });
    if (option && !option.needs) void generate(option, '');
  };
  const stale = !!draft.text && draft.inputKey !== inputKey(draft.option, draft.notes);
  const flags = lintDraft(draft.text, draft.notes.split('\n').filter(Boolean));
  const copy = async () => {
    if (stale) {
      change({ error: 'Notes changed. Redraft to apply them, or edit the draft.' });
      return;
    }
    if (draft.state === 'streaming' || draft.state === 'partial') {
      change({ error: 'Edit the incomplete draft before copying.' });
      return;
    }
    if (flags.length) {
      change({ error: flags.join(' ') });
      return;
    }
    try {
      await navigator.clipboard.writeText(draft.text);
      onCopy(draft.text);
    } catch {
      change({ error: 'Clipboard unavailable. Select the draft and copy it manually.' });
    }
  };
  return {
    ...draft,
    stale,
    flags,
    live,
    open,
    generate,
    copy,
    setNotes: (notes: string) => change({ notes, error: null }),
    edit: (text: string) =>
      change({ text, state: 'ready', inputKey: inputKey(draft.option, draft.notes), error: null }),
    close: () => {
      controller.current?.abort();
      change({
        open: false,
        ...(draft.state === 'streaming' ? { state: 'partial' as const } : {}),
      });
    },
    discard: () => {
      controller.current?.abort();
      change(empty());
    },
    stop: () => {
      controller.current?.abort();
      change({
        state: 'partial',
        error: 'Generation stopped. Edit the partial draft before copying.',
      });
    },
    reset: () => {
      controller.current?.abort();
      setDrafts({});
    },
    isOpen: draft.open,
  };
}
export type ComposerState = ReturnType<typeof useComposer>;
