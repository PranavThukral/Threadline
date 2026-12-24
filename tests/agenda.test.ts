import { describe, expect, it } from 'vitest';
import { agendaFor, calendarFile, twoWeeks, type AgendaItem } from '../src/agenda.js';
import { groupQueue, type ThreadRow } from '../src/queue-model.js';
import type { Triage } from '../src/triage.js';

const zone = 'America/New_York';
const now = '2026-10-05T10:00:00-04:00';
const row = (id: string, triage: Partial<Triage>): ThreadRow => ({
  id,
  version: 'v1',
  subject: `Subject ${id}`,
  preview: '',
  latestSender: 'Sam Okafor',
  latestSentAt: null,
  messageCount: 1,
  triage: {
    version: 'triage.v1',
    band: 'act',
    headline: `Do ${id}`,
    nextStep: { kind: 'reply', title: '', reason: '', evidenceIds: [] },
    dueDate: null,
    dueInstantUtc: null,
    dueAmbiguous: false,
    waitingOn: null,
    replyOptions: [],
    signals: [],
    origin: 'authored',
    ...triage,
  },
});
const build = (
  rows: ThreadRow[],
  more: { done?: string[]; reminders?: Record<string, string> } = {},
) =>
  agendaFor(
    groupQueue(rows, {
      done: Object.fromEntries((more.done ?? []).map((id) => [`${id}.v1`, true])),
      reminders: more.reminders ?? {},
      read: {},
      now: () => now,
      timezone: zone,
    }),
    () => now,
    zone,
  );

describe('agendaFor', () => {
  it('groups by day in order and says how each day relates to today', () => {
    const { days } = build([
      row('later', { dueDate: '2026-10-09' }),
      row('today', { dueDate: '2026-10-05' }),
      row('late', { dueDate: '2026-10-03' }),
      row('next', { dueDate: '2026-10-06' }),
    ]);
    expect(days.map((day) => day.label)).toEqual([
      'Saturday, Oct 3, 2 days late',
      'Today, Monday, Oct 5',
      'Tomorrow, Tuesday, Oct 6',
      'Friday, Oct 9',
    ]);
    expect(days.map((day) => day.late)).toEqual([true, false, false, false]);
  });
  it('puts a clock time on the reader’s day, not the UTC one', () => {
    const { days } = build([row('evening', { dueInstantUtc: '2026-10-07T01:30:00Z' })]);
    expect(days[0].date).toBe('2026-10-06');
  });
  it('includes reminders on waiting threads and leaves out finished ones', () => {
    const { days, undated } = build(
      [
        row('wait', { band: 'waiting', waitingOn: 'Maya Chen' }),
        row('quiet', { band: 'waiting' }),
        row('finished', { dueDate: '2026-10-06' }),
        row('open', {}),
      ],
      { done: ['finished'], reminders: { wait: '2026-10-08T13:00:00.000Z' } },
    );
    expect(days.flatMap((day) => day.items).map((item) => [item.kind, item.title])).toEqual([
      ['nudge', 'Nudge Maya about Subject wait'],
    ]);
    expect(undated.map((item) => item.id)).toEqual(['open']);
  });
});

it('starts the two weeks on Monday, including from a Sunday', () => {
  expect(twoWeeks('2026-10-11T12:00:00-04:00', zone)).toMatchObject({ today: '2026-10-11' });
  expect(twoWeeks('2026-10-11T12:00:00-04:00', zone).days[0]).toBe('2026-10-05');
  expect(twoWeeks(now, zone).days.at(-1)).toBe('2026-10-18');
});

describe('calendarFile', () => {
  const item: AgendaItem = {
    threadId: 'a',
    kind: 'due',
    title: 'Send notes; then, call\nMaya',
    from: 'Maya',
    subject: 'Q3',
    date: '2026-12-31',
    instant: null,
    unsure: false,
  };
  it('writes an all-day event that ends the next day, with text escaped', () => {
    const file = calendarFile([item], '2026-10-05T14:00:00.000Z');
    expect(file).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n');
    expect(file).toContain('SUMMARY:Send notes\\; then\\, call\\nMaya\r\n');
    expect(file).toContain('DTSTAMP:20261005T140000Z\r\n');
    expect(file.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(file.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
  it('keeps a clock time and flags a date that needs confirming', () => {
    const file = calendarFile(
      [{ ...item, instant: '2026-10-07T01:30:00Z', unsure: true }],
      '2026-10-05T14:00:00.000Z',
    );
    expect(file).toContain('DTSTART:20261007T013000Z\r\nDTEND:20261007T020000Z');
    expect(file).toContain('Confirm this date');
  });
  it('folds long lines at 75 bytes without splitting a character', () => {
    const title = 'é'.repeat(120);
    const file = calendarFile([{ ...item, title }], '2026-10-05T14:00:00.000Z');
    const lines = file.split('\r\n');
    expect(Math.max(...lines.map((line) => new TextEncoder().encode(line).length))).toBeLessThan(
      76,
    );
    expect(file.replaceAll('\r\n ', '')).toContain(`SUMMARY:${title}\r\n`);
  });
});
