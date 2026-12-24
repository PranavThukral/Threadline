import { localDateAt } from './date-resolution.js';
import type { QueueRow } from './queue-model.js';

export type AgendaItem = {
  threadId: string;
  kind: 'due' | 'nudge';
  title: string;
  from: string;
  subject: string;
  /** The local calendar day, YYYY-MM-DD. */
  date: string;
  /** Set only when the message gave a clock time, or for a reminder. */
  instant: string | null;
  /** The thread also mentions a date that could be read two ways. */
  unsure: boolean;
};
export type AgendaDay = { date: string; label: string; late: boolean; items: AgendaItem[] };

const DAY = 86400000;
const shift = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);

function dayLabel(date: string, today: string) {
  const delta = daysBetween(today, date);
  const day = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
  if (delta === 0) return `Today, ${day}`;
  if (delta === 1) return `Tomorrow, ${day}`;
  return delta < 0 ? `${day}, ${-delta} day${delta === -1 ? '' : 's'} late` : day;
}

/** Every dated thing you still owe, plus the nudges you set, in calendar order. */
export function agendaFor(rows: QueueRow[], now: (id: string) => string, timezone: string) {
  const items: AgendaItem[] = [];
  const undated: QueueRow[] = [];
  for (const row of rows) {
    if (row.group === 'done') continue;
    const base = { threadId: row.id, from: row.latestSender, subject: row.subject };
    if (row.triage.band === 'waiting') {
      const date = row.reminder ? localDateAt(row.reminder, timezone) : null;
      if (date)
        items.push({
          ...base,
          kind: 'nudge',
          title: `Nudge ${row.triage.waitingOn?.split(' ')[0] ?? 'the sender'} about ${row.subject}`,
          date,
          instant: row.reminder!,
          unsure: false,
        });
    } else if (row.triage.band === 'act') {
      const { dueDate, dueInstantUtc, dueAmbiguous } = row.triage;
      const date = dueDate ?? localDateAt(dueInstantUtc, timezone);
      if (date)
        items.push({
          ...base,
          kind: 'due',
          title: row.triage.headline,
          date,
          instant: dueInstantUtc,
          unsure: dueAmbiguous,
        });
      else undated.push(row);
    }
  }
  const days = [...new Set(items.map((item) => item.date))].sort();
  return {
    undated,
    days: days.map((date): AgendaDay => {
      // Example threads run on the scenario clock, so each item brings its own today.
      const own = items.filter((item) => item.date === date);
      const today = localDateAt(now(own[0].threadId), timezone) ?? date;
      return { date, label: dayLabel(date, today), late: date < today, items: own };
    }),
  };
}

/** Two weeks from the Monday of the current week. */
export function twoWeeks(now: string, timezone: string) {
  const today = localDateAt(now, timezone) ?? now.slice(0, 10);
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monday = shift(today, -weekday);
  return { today, days: Array.from({ length: 14 }, (_, i) => shift(monday, i)) };
}

const escapeText = (text: string) =>
  text
    .replace(/\\/g, '\\\\')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/[,;]/g, (mark) => `\\${mark}`);

/** RFC 5545 lines hold at most 75 bytes; a longer one continues after a space. */
function fold(line: string) {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let part = '',
    size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > (parts.length ? 74 : 75)) {
      parts.push(part);
      part = '';
      size = 0;
    }
    part += char;
    size += bytes;
  }
  return [...parts, part].join('\r\n ');
}
const stamp = (instant: string) =>
  new Date(instant).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

/** A calendar file any calendar app can import. */
export function calendarFile(items: AgendaItem[], createdAt: string) {
  const events = items.flatMap((item) => [
    'BEGIN:VEVENT',
    `UID:${item.kind}-${item.threadId}@threadline`,
    `DTSTAMP:${stamp(createdAt)}`,
    ...(item.instant
      ? [
          `DTSTART:${stamp(item.instant)}`,
          `DTEND:${stamp(new Date(Date.parse(item.instant) + 30 * 60000).toISOString())}`,
        ]
      : [
          `DTSTART;VALUE=DATE:${item.date.replaceAll('-', '')}`,
          `DTEND;VALUE=DATE:${shift(item.date, 1).replaceAll('-', '')}`,
        ]),
    `SUMMARY:${escapeText(item.title)}`,
    `DESCRIPTION:${escapeText(
      `${item.from}: ${item.subject}${item.unsure ? '\nConfirm this date. The thread can be read more than one way.' : ''}`,
    )}`,
    'END:VEVENT',
  ]);
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Threadline//Due dates//EN',
      'CALSCALE:GREGORIAN',
      ...events,
      'END:VCALENDAR',
    ]
      .map(fold)
      .join('\r\n') + '\r\n'
  );
}
