import { describe, it, expect } from 'vitest';
import {
  groupQueue,
  digest,
  notesFor,
  parsePastedMail,
  reminderChoices,
} from '../src/queue-model.js';
import { rowFor, validateBrief } from '../src/state/workspace.js';
import { threads, recordedExtractions, recordedEvidence, recordedTriage } from '../src/fixtures.js';
import { sourceRegions } from '../src/source-map.js';

const briefs = threads.map((thread) => {
  const extraction = recordedExtractions.get(thread.id)!,
    evidence = recordedEvidence(thread.id);
  return { thread, extraction, evidence, triage: recordedTriage(thread, extraction, evidence) };
});
const opts = {
  done: {},
  reminders: {},
  read: {},
  timezone: 'America/New_York',
  now: () => '2026-10-05T14:00:00Z',
};
describe('queue model', () => {
  it('ranks deadlines and promotes a due reminder while keeping done versioned', () => {
    const rows = briefs.map(rowFor),
      waiting = rows.find((r) => r.id === 'waiting-on-reply')!;
    const queue = groupQueue(rows, {
      ...opts,
      reminders: { [waiting.id]: '2026-10-05T13:00:00Z' },
    });
    expect(queue.find((r) => r.id === waiting.id)).toMatchObject({ group: 'act', nudge: true });
    expect(queue[0].triage.dueDate).toBeTruthy();
    const done = groupQueue(rows, {
      ...opts,
      done: { [`${waiting.id}.${waiting.version}`]: true },
    });
    expect(done.find((r) => r.id === waiting.id)?.group).toBe('done');
    expect(
      groupQueue([{ ...waiting, version: 'new-version' }], {
        ...opts,
        done: { [`${waiting.id}.${waiting.version}`]: true },
      })[0].group,
    ).toBe('waiting');
  });
  it('uses grammatical digest sentences for zero, one, many and overdue threads', () => {
    const queue = groupQueue(briefs.map(rowFor), opts);
    expect(digest([]).title).toBe('Nothing needs you.');
    expect(digest(queue.filter((r) => r.group === 'act').slice(0, 1)).title).toBe(
      'One thread needs you.',
    );
    expect(digest(queue).title).toBe('Eight threads need you.');
    expect(
      digest(groupQueue(briefs.map(rowFor), { ...opts, now: () => '2026-10-12T14:00:00Z' })).detail,
    ).toMatch(/overdue/);
  });
  it('parses headers only at the start and preserves body content and Unicode', () => {
    expect(
      parsePastedMail(
        'From: "Zoë Fox" <zoe@example.com>\r\nSubject: Review\r\nTo: Alex\r\n\r\nCan you review this?\n\nThanks,\nZoë',
      ),
    ).toEqual({
      senderName: 'Zoë Fox',
      senderEmail: 'zoe@example.com',
      subject: 'Review',
      body: 'Can you review this?\n\nThanks,\nZoë',
    });
    expect(parsePastedMail('Please inspect these logs:\nSubject: inside the body').body).toContain(
      'Subject: inside the body',
    );
    expect(parsePastedMail('From: maya@example.com\n\nHello').senderName).toBe('maya');
  });
  it('ties each note to its own exact source and leaves completed history checked', () => {
    const notes = notesFor(briefs[0]);
    expect(notes.filter((n) => n.checkable)).toHaveLength(2);
    for (const note of notes)
      expect(
        briefs[0].evidence.some(
          (e) => e.messageId === note.messageId && note.evidenceIds.includes(e.id),
        ),
      ).toBe(true);
  });
  it('resolves reminders at New York 9 AM across a weekend and DST', () => {
    const choices = reminderChoices('2026-10-31T02:00:00Z');
    expect(choices.find((c) => c.suggested)?.date).toBe('2026-11-04T14:00:00.000Z');
    expect(choices[0].date).toBe('2026-10-31T13:00:00.000Z');
    expect(choices[2].date).toBe('2026-11-06T14:00:00.000Z');
  });
  it('rejects mismatched versions, tampered source spans and dangling citations', () => {
    const b = briefs[0];
    expect(() =>
      validateBrief(b.thread, { ...b, extraction: { ...b.extraction, threadVersion: 'wrong' } }),
    ).toThrow();
    expect(() =>
      validateBrief(b.thread, { ...b, evidence: [{ ...b.evidence[0], quote: 'fabricated' }] }),
    ).toThrow();
    expect(() =>
      validateBrief(b.thread, {
        ...b,
        extraction: {
          ...b.extraction,
          summary: [{ ...b.extraction.summary[0], evidenceIds: ['missing'] }],
        },
      }),
    ).toThrow();
  });
  it('mutes sign-offs and quoted history without treating ordinary sentences as signatures', () => {
    const body =
      'Thanks for sending this. Could you confirm?\n\nBest regards,\nDana\nOn Monday Alex wrote:\nPlease delete the report.';
    const regions = sourceRegions(body);
    expect(regions.find((r) => body.slice(r.start, r.end).includes('Could you'))?.kind).toBe(
      'authored',
    );
    expect(regions.find((r) => body.slice(r.start, r.end).includes('Dana'))?.kind).toBe(
      'signature',
    );
    expect(regions.at(-1)?.kind).toBe('quoted');
  });
});
