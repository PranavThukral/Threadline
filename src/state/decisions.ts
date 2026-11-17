import { useCallback, useEffect, useRef, useState } from 'react';
import { workspaceStorage } from '../local-state.js';

export const readStored = <T>(key: string, fallback: T): T => {
  try {
    return JSON.parse(workspaceStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
};
function persist(key: string, value: unknown) {
  try {
    workspaceStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Reported by storage event. */
  }
}
type DecisionState = {
  done: Record<string, boolean>;
  reminders: Record<string, string>;
  read: Record<string, boolean>;
  checked: Record<string, string[]>;
  dismissed: Record<string, string[]>;
};
const blank: DecisionState = { done: {}, reminders: {}, read: {}, checked: {}, dismissed: {} };
export function useDecisions(ready: boolean) {
  const [state, setState] = useState<DecisionState>(blank);
  const history = useRef<DecisionState[]>([]);
  const current = useRef(state);
  current.current = state;
  useEffect(() => {
    if (!ready) return;
    const checked: Record<string, string[]> = {};
    const dismissed: Record<string, string[]> = {};
    for (const key of workspaceStorage.keys()) {
      if (key.startsWith('threadline.draft.')) workspaceStorage.removeItem(key);
      const match = /^threadline\.(done|dismissed)\.(.+)$/.exec(key);
      if (!match) continue;
      const stored = readStored<unknown>(key, []);
      const items = match[1] === 'done' ? checked : dismissed;
      if (Array.isArray(stored))
        items[match[2]] = stored.filter((id): id is string => typeof id === 'string');
    }
    setState({
      done: readStored('threadline.disposition.v1', {}),
      reminders: readStored('threadline.followups.v1', {}),
      read: readStored('threadline.read.v1', {}),
      checked,
      dismissed,
    });
  }, [ready]);
  const save = useCallback((next: DecisionState) => {
    persist('threadline.disposition.v1', next.done);
    persist('threadline.followups.v1', next.reminders);
    persist('threadline.read.v1', next.read);
    for (const [field, storageName] of [
      ['checked', 'done'],
      ['dismissed', 'dismissed'],
    ] as const) {
      for (const [key, ids] of Object.entries(next[field]))
        if (current.current[field][key] !== ids) persist(`threadline.${storageName}.${key}`, ids);
      for (const key of Object.keys(current.current[field]))
        if (!(key in next[field])) workspaceStorage.removeItem(`threadline.${storageName}.${key}`);
    }
    current.current = next;
    setState(next);
  }, []);
  const mutate = (fn: (value: DecisionState) => DecisionState) => {
    history.current = [...history.current.slice(-19), current.current];
    save(fn(current.current));
  };
  const markRead = useCallback((key: string) => {
    setState((s) => {
      const next = { ...s, read: { ...s.read, [key]: true } };
      persist('threadline.read.v1', next.read);
      return next;
    });
  }, []);
  return {
    ...state,
    markRead,
    isChecked: (key: string, id: string) =>
      (state.checked[key] ?? []).includes(id) || (state.dismissed[key] ?? []).includes(id),
    toggleItem: (key: string, id: string) =>
      mutate((s) => {
        const ids = s.checked[key] ?? [];
        if (s.dismissed[key]?.includes(id))
          return {
            ...s,
            checked: { ...s.checked, [key]: ids.filter((item) => item !== id) },
            dismissed: { ...s.dismissed, [key]: s.dismissed[key].filter((item) => item !== id) },
          };

        return {
          ...s,
          checked: {
            ...s.checked,
            [key]: ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id],
          },
        };
      }),
    toggleDone: (key: string) =>
      mutate((s) => ({ ...s, done: { ...s.done, [key]: !s.done[key] } })),
    remind: (id: string, date: string | null) =>
      mutate((s) => {
        const reminders = { ...s.reminders };
        if (date) reminders[id] = date;
        else delete reminders[id];
        return { ...s, reminders };
      }),
    undo: () => {
      const previous = history.current.pop();
      if (previous) save({ ...previous, read: current.current.read });
    },
    reset: () => {
      save(blank);
      history.current = [];
    },
  };
}
