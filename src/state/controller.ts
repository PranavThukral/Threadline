import { useCallback, useEffect, useState } from 'react';
import { useWorkspace, validateBrief } from './workspace.js';
import { useDecisions } from './decisions.js';
import { useReading } from './reading.js';
import { useComposer } from './composer.js';
import { groupQueue, type Brief } from '../queue-model.js';
import type { Command } from '../ui/palette.js';
import type { Toast } from '../ui/toasts.js';
import { businessFollowUpFrom } from '../workflow.js';
import { api } from '../transport.js';

export function useController() {
  const w = useWorkspace(),
    d = useDecisions(w.ready);
  const [overlay, setOverlay] = useState<
    'mail' | 'message' | 'palette' | 'shortcuts' | 'diagnostics' | 'agenda' | null
  >(null);
  const [mobileThread, setMobileThread] = useState(() =>
      new URLSearchParams(location.search).has('t'),
    ),
    [reminderOpen, setReminderOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const clearToast = useCallback(() => setToast(null), []);
  const notify = (text: string, label?: string, action?: () => void) =>
    setToast({ text, label, action, id: Date.now() });
  const brief = w.brief,
    key = brief ? `${brief.thread.id}.${brief.thread.version}` : '';
  const live = !!w.bootstrap?.liveEnabled && !w.offline;
  const reading = useReading(brief, w.selected, live, w.publish);
  const composer = useComposer(brief, live, (text) => {
    if (!brief) return;
    const copied = brief;
    notify('Reply copied', 'Mark as sent', () => {
      if (!copied.thread.id.startsWith('mail-')) {
        d.toggleDone(`${copied.thread.id}.${copied.thread.version}`);
        notify('Marked done', 'Remind me in 3 business days', () => {
          d.remind(copied.thread.id, businessFollowUpFrom(w.now(copied.thread.id)));
          notify('Reminder saved', 'Undo', d.undo);
        });
        return;
      }
      void api<Brief>(`/api/v1/threads/${copied.thread.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          threadVersion: copied.thread.version,
          direction: 'outgoing',
          body: text,
        }),
      })
        .then((next) => {
          w.publish(validateBrief(next.thread, next));
          notify('Sent message recorded. Thread updated.');
        })
        .catch((e) => notify(e instanceof Error ? e.message : 'Could not record the sent reply.'));
    });
  });
  const timezone = w.bootstrap?.userTimezoneDefault ?? 'America/New_York';
  const rows = groupQueue(w.rows, { ...d, now: w.now, timezone });
  const select = (id: string) => {
    w.select(id);
    setMobileThread(true);
    setReminderOpen(false);
  };
  const toggleDone = () => {
    if (!key) return;
    d.toggleDone(key);
    notify(d.done[key] ? 'Thread reopened' : 'Marked done', 'Undo', d.undo);
  };
  const remind = (date: string | null) => {
    if (!brief) return;
    d.remind(brief.thread.id, date);
    notify(date ? 'Reminder saved' : 'Reminder removed', 'Undo', d.undo);
  };
  const checked = (id: string) => d.isChecked(key, id);
  const canReply =
    !!brief && !d.done[key] && (brief.triage.band === 'act' || !!brief.triage.replyOptions.length);
  const openReply = () => {
    if (!canReply) return;
    setMobileThread(true);
    composer.open(brief!.triage.replyOptions[0] ?? null);
  };
  const commands: Command[] = [
    { label: 'Add mail', action: () => setOverlay('mail') },
    ...(canReply ? [{ label: 'Reply', action: openReply }] : []),
    { label: 'Done', action: toggleDone },
    {
      label: 'Remind me',
      action: () => {
        setMobileThread(true);
        setReminderOpen(true);
      },
    },
    {
      label: 'Read again with AI',
      action: () => {
        void reading.analyze();
      },
    },
    { label: 'What’s due', action: () => setOverlay('agenda') },
    { label: 'Next day', action: w.advance },
    { label: 'Shortcuts', action: () => setOverlay('shortcuts') },
    { label: 'Diagnostics', action: () => setOverlay('diagnostics') },
    {
      label: 'Reset demo',
      action: () => {
        void w
          .reset()
          .then(() => {
            d.reset();
            composer.reset();
            setMobileThread(false);
            notify('Demo reset');
          })
          .catch((e) => notify(String(e)));
      },
    },
  ];
  useEffect(() => {
    if (key) d.markRead(key);
  }, [key, d.markRead]);
  useEffect(() => {
    const count = rows.filter((r) => r.group === 'act').length;
    document.title = `${count ? `(${count}) ` : ''}Threadline`;
  }, [rows]);
  useEffect(() => {
    const warn = () => notify('Local changes cannot be saved in this browser. Keep this tab open.');
    window.addEventListener('threadline-storage-failed', warn);
    return () => window.removeEventListener('threadline-storage-failed', warn);
  }, []);
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      const input = (e.target as HTMLElement)?.closest(
        'input, textarea, select, [contenteditable="true"]',
      );
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOverlay('palette');
        return;
      }
      if (overlay || input || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === '/' || key === '?') {
        e.preventDefault();
        setOverlay(key === '/' ? 'palette' : 'shortcuts');
      } else if (key === 'n' && !w.offline) setOverlay('mail');
      else if (key === 'd') setOverlay('agenda');
      else if (key === 'e') toggleDone();
      else if (key === 'u') {
        d.undo();
        notify('Last change undone');
      } else if (key === 'r') openReply();
      else if (['1', '2', '3'].includes(key)) {
        const option = brief?.triage.replyOptions[Number(key) - 1];
        if (canReply && option) {
          setMobileThread(true);
          composer.open(option);
        }
      } else if (['j', 'k', 'arrowdown', 'arrowup'].includes(key)) {
        e.preventDefault();
        const list = Array.from(
          document.querySelectorAll<HTMLButtonElement>('button[data-thread-id]'),
        );
        const index = list.findIndex((button) => button.dataset.threadId === w.selected);
        const row =
          list[(index + (key === 'j' || key === 'arrowdown' ? 1 : -1) + list.length) % list.length];
        if (row?.dataset.threadId) {
          w.select(row.dataset.threadId);
          requestAnimationFrame(() => {
            row.scrollIntoView({ block: 'nearest' });
            row.focus();
          });
        }
      } else if (key === 'escape') {
        setReminderOpen(false);
        if (composer.isOpen) composer.close();
        else setMobileThread(false);
      }
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  });
  const copyLink = () => {
    if (!navigator.clipboard) {
      notify('Clipboard unavailable. Copy the address from your browser.');
      return;
    }
    void navigator.clipboard
      .writeText(location.href)
      .then(() => notify('Link copied'))
      .catch(() => notify('Clipboard unavailable. Copy the address from your browser.'));
  };
  return {
    w,
    d,
    overlay,
    setOverlay,
    mobileThread,
    setMobileThread,
    reminderOpen,
    setReminderOpen,
    toast,
    clearToast,
    notify,
    brief,
    key,
    live,
    timezone,
    reading,
    composer,
    rows,
    select,
    toggleDone,
    remind,
    checked,
    commands,
    copyLink,
  };
}
export type Controller = ReturnType<typeof useController>;
