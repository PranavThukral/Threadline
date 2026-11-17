import type { Evidence, Extraction, Thread } from './domain.js';
import { rankTriage, type Rank, type Triage } from './triage.js';
import { mailIsUnread } from './mail-state.js';
import { businessFollowUpFrom, reminderAtNine, formatDate } from './workflow.js';

export type Brief = {
  thread: Thread;
  extraction: Extraction;
  evidence: Evidence[];
  triage: Triage;
};
export type ThreadRow = Pick<Thread, 'id' | 'version' | 'subject' | 'preview' | 'latestSender'> & {
  latestSentAt: string | null;
  messageCount: number;
  triage: Triage;
};
export type QueueRow = ThreadRow & {
  group: 'act' | 'waiting' | 'clear' | 'done';
  rank: Rank;
  unread: boolean;
  nudge: boolean;
  reminder: string | undefined;
};
export function groupQueue(
  rows: ThreadRow[],
  opts: {
    done: Record<string, boolean>;
    reminders: Record<string, string>;
    read: Record<string, boolean>;
    now: (id: string) => string;
    timezone: string;
  },
): QueueRow[] {
  return rows
    .map((row): QueueRow => {
      const unread = mailIsUnread(row, opts.read);
      const reminder = opts.reminders[row.id];
      const nudge =
        row.triage.band === 'waiting' &&
        !!reminder &&
        Date.parse(reminder) <= Date.parse(opts.now(row.id));
      return {
        ...row,
        unread,
        nudge,
        reminder,
        group: opts.done[`${row.id}.${row.version}`] ? 'done' : nudge ? 'act' : row.triage.band,
        rank: rankTriage(row.triage, {
          now: opts.now(row.id),
          timezone: opts.timezone,
          unread,
          followUpDue: reminder,
        }),
      };
    })
    .sort((a, b) => b.rank.score - a.rank.score || a.id.localeCompare(b.id));
}
const words = [
  'Nothing',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
];
export function digest(rows: QueueRow[]) {
  const act = rows.filter((r) => r.group === 'act');
  const waiting = rows.filter((r) => r.group === 'waiting').length;
  const overdue = act.filter((r) => r.rank.urgency === 'overdue').length;
  return {
    title: act.length
      ? `${words[act.length] ?? act.length} thread${act.length === 1 ? ' needs' : 's need'} you.`
      : 'Nothing needs you.',
    detail: overdue
      ? `${words[overdue] ?? overdue} ${overdue === 1 ? 'is' : 'are'} overdue.`
      : !act.length
        ? waiting
          ? `You are waiting on ${waiting} ${waiting === 1 ? 'reply' : 'replies'}.`
          : 'You are all caught up.'
        : act[0].rank.dueLabel
          ? `The most urgent is due ${act[0].rank.dueLabel.toLowerCase()}.`
          : 'None has a deadline.',
  };
}
export function relativeTime(value: string | null, now: string) {
  if (!value) return 'Date unknown';
  const minutes = Math.max(0, Math.floor((Date.parse(now) - Date.parse(value)) / 60000));
  return minutes < 1
    ? 'just now'
    : minutes < 60
      ? `${minutes} min ago`
      : minutes < 1440
        ? `${Math.floor(minutes / 60)} hr ago`
        : `${Math.floor(minutes / 1440)}d ago`;
}
export function reminderChoices(now: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const local = ['year', 'month', 'day']
    .map((k) => parts.find((p) => p.type === k)?.value)
    .join('-');
  const after = (days: number) =>
    reminderAtNine(
      new Date(Date.parse(`${local}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10),
    );
  return [
    { label: 'Tomorrow morning', date: after(1) },
    { label: 'In 3 business days', date: businessFollowUpFrom(now), suggested: true },
    { label: 'Next week', date: after(7) },
  ];
}
export type Note = {
  id: string;
  text: string;
  kind: 'ask' | 'date' | 'them' | 'decision';
  label: string;
  checkable: boolean;
  done: boolean;
  evidenceIds: string[];
  messageId: string;
  overdue?: boolean;
};
export function notesFor(brief: Brief): Note[] {
  const { extraction: x, evidence } = brief;
  const notes: Note[] = [];
  const add = (
    item: { id: string; evidenceIds: string[] },
    rest: Omit<Note, 'id' | 'evidenceIds' | 'messageId'>,
  ) => {
    const span = evidence.find((e) => e.id === item.evidenceIds[0]);
    if (span) notes.push({ ...item, ...rest, messageId: span.messageId });
  };
  const owned = (kind: string, label: string | null) =>
    kind === 'viewer' ? null : `On ${label?.split(' ')[0] ?? 'someone else'}`;
  for (const a of x.actions) {
    const other = owned(a.owner.kind, a.owner.label);
    const done = ['completed', 'cancelled'].includes(a.state);
    add(
      { ...a, evidenceIds: [...a.evidenceIds, ...(a.completionEvidenceIds ?? [])] },
      {
        text: a.title,
        kind: other ? 'them' : 'ask',
        label: done ? (a.state === 'cancelled' ? 'Cancelled' : 'Done') : (other ?? 'Ask for you'),
        checkable: !other,
        done,
      },
    );
  }
  for (const q of x.questions) {
    const other = owned(q.addressedTo.kind, q.addressedTo.label);
    add(
      { ...q, evidenceIds: [...q.evidenceIds, ...(q.answerEvidenceIds ?? [])] },
      {
        text: q.text,
        kind: other ? 'them' : 'ask',
        label: q.state === 'answered' ? 'Done' : (other ?? 'Question for you'),
        checkable: !other,
        done: q.state === 'answered',
      },
    );
  }
  for (const c of x.commitments) {
    const other = owned(c.owner.kind, c.owner.label);
    add(
      { ...c, evidenceIds: [...c.evidenceIds, ...(c.completionEvidenceIds ?? [])] },
      {
        text: c.text,
        kind: other ? 'them' : 'ask',
        label: c.state === 'pending' ? (other ?? 'You said you would') : 'Done',
        checkable: !other,
        done: ['fulfilled', 'cancelled'].includes(c.state),
      },
    );
  }
  for (const d of x.deadlines)
    add(d, {
      text: d.localDate
        ? `${d.phrase}: ${formatDate(d.localDate)}`
        : `${d.phrase}${d.candidateDates.length ? ` (${d.candidateDates.map((s) => formatDate(s)).join(' or ')})` : ''}`,
      kind: 'date',
      label: d.localDate || d.instantUtc ? 'Date' : 'Date, not exact',
      checkable: false,
      done: false,
    });
  for (const d of x.decisions)
    add(d, {
      text: d.text,
      kind: 'decision',
      label: d.state === 'superseded' ? 'Replaced' : 'Decided',
      checkable: false,
      done: d.state === 'superseded',
    });
  return notes;
}
export function parsePastedMail(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let senderName = '',
    senderEmail = '',
    subject = '',
    end = 0;
  for (let i = 0; i < lines.length; i++) {
    const from =
      /^From:\s*(.*?)\s*<([^<>]+)>\s*$/i.exec(lines[i]) ??
      /^From:\s*([^<>\s]+@[^<>\s]+)\s*$/i.exec(lines[i]);
    const sub = /^Subject:\s*(.*)$/i.exec(lines[i]);
    if (from) {
      senderEmail = from[2] ?? from[1];
      senderName = from[2] ? from[1].replace(/^"|"$/g, '') : senderEmail.split('@')[0];
    } else if (sub) subject = sub[1];
    else if (!lines[i].trim() && (senderEmail || subject)) {
      end = i + 1;
      break;
    } else if (!/^\s*$|^(?:To|Date|Cc|Sent):/i.test(lines[i])) break;
    end = i + 1;
  }
  return {
    senderName,
    senderEmail,
    subject,
    body: (senderEmail || subject ? lines.slice(end).join('\n') : text).trim(),
  };
}
