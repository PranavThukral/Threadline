import { appendCustomMessage, createCustomMail, pendingBrief } from '../src/custom-mail.js';
import { describe, expect, it } from 'vitest';
import { threads, recordedExtractions, recordedEvidence } from '../src/fixtures.js';
import { deriveTriage, sanitizeTriage, rankTriage, diffBriefs } from '../src/triage.js';

function sample(id: string) {
  const thread = threads.find((t) => t.id === id)!;
  const extraction = recordedExtractions.get(id)!;
  const evidence = recordedEvidence(id);
  return { thread, extraction, evidence, triage: deriveTriage(thread, extraction, evidence) };
}
describe('triage', () => {
  it('places requests, waiting and informational mail', () => {
    expect(sample('recruiter-coordination').triage.band).toBe('act');
    expect(sample('waiting-on-reply').triage.band).toBe('waiting');
    expect(sample('informational-update').triage.band).toBe('clear');
    expect(sample('informational-update').triage.replyOptions).toEqual([]);
  });
  it('keeps titles out of question form and flags ambiguity and injection', () => {
    const ambiguous = sample('ambiguous-deadline').triage;
    expect(ambiguous.dueAmbiguous).toBe(true);
    expect(sample('prompt-injection').triage.signals.join(' ')).toContain('plain text');
    expect(sample('recruiter-coordination').triage.nextStep.title).not.toMatch(/\?$/);
    expect(sample('recruiter-coordination').triage.replyOptions.some((o) => o.needs)).toBe(true);
  });
  it('rejects ungrounded, oversized and contradictory candidates', () => {
    const { thread, extraction, evidence, triage } = sample('recruiter-coordination');
    const check = (candidate: unknown) => sanitizeTriage(candidate, thread, extraction, evidence);
    expect(
      check({ ...triage, nextStep: { ...triage.nextStep, evidenceIds: ['missing'] } }),
    ).toBeNull();
    expect(check({ ...triage, headline: 'x'.repeat(91) })).toBeNull();
    expect(check({ ...triage, band: 'clear' })).toBeNull();
  });
  it('ranks local calendar deadlines and due follow-ups', () => {
    const act = sample('recruiter-coordination').triage;
    const rank = (dueDate: string) =>
      rankTriage(
        { ...act, dueDate },
        { now: '2026-10-06T03:30:00Z', timezone: 'America/New_York' },
      );
    expect(rank('2026-10-04').score).toBeGreaterThan(rank('2026-10-05').score);
    expect(rank('2026-10-05').urgency).toBe('today');
    expect(rank('2026-10-06').score).toBeGreaterThan(rank('2026-10-10').score);
    expect(
      rankTriage(sample('waiting-on-reply').triage, {
        now: '2026-10-06T03:30:00Z',
        timezone: 'America/New_York',
        followUpDue: '2026-10-06T03:00:00Z',
      }).urgency,
    ).toBe('today');
  });
  it('reports request and deadline changes', () => {
    const a = sample('project-status');
    const b = structuredClone(a);
    b.extraction.actions[0].state = 'completed';
    b.triage.dueDate = '2026-10-12';
    const changes = diffBriefs(a, b);
    expect(changes.some((c) => c.kind === 'resolved')).toBe(true);
    expect(changes.some((c) => c.kind === 'deadline_changed')).toBe(true);
  });
  it('matches changed wording by evidence and reports answered questions and decisions', () => {
    const a = sample('recruiter-coordination'),
      b = structuredClone(a);
    b.extraction.actions[0].id = 'positional-id-changed';
    b.extraction.actions[0].title = 'Offer your interview availability';
    b.extraction.actions[0].state = 'completed';
    b.extraction.questions[0].state = 'answered';
    const changes = diffBriefs(a, b);
    expect(changes.filter((c) => c.kind === 'resolved')).toHaveLength(2);
    expect(changes.some((c) => c.kind === 'new_request')).toBe(false);
    const decision = sample('prompt-injection'),
      next = structuredClone(decision);
    next.extraction.decisions[0].state = 'superseded';
    expect(diffBriefs(decision, next).some((c) => c.kind === 'decision_superseded')).toBe(true);
  });
  it('keeps unclear viewer requests in the queue and does not manufacture a reply', () => {
    const b = sample('metadata-and-duplicates');
    expect(b.triage.band).toBe('act');
    expect(b.triage.nextStep.kind).toBe('read');
    expect(b.triage.replyOptions).toEqual([]);
  });
  it('rejects fabricated deadlines, repeated options and uncited next steps', () => {
    const { thread, extraction, evidence, triage } = sample('recruiter-coordination');
    const check = (candidate: unknown) => sanitizeTriage(candidate, thread, extraction, evidence);
    expect(check({ ...triage, dueDate: '2099-01-01' })).toBeNull();
    expect(
      check({ ...triage, replyOptions: [triage.replyOptions[0], triage.replyOptions[0]] }),
    ).toBeNull();
    expect(check({ ...triage, nextStep: { ...triage.nextStep, evidenceIds: [] } })).toBeNull();
    for (const candidate of [
      null,
      [],
      42,
      { ...triage, replyOptions: [null] },
      { ...triage, nextStep: 'bad' },
    ])
      expect(check(candidate)).toBeNull();
  });
  it('ranks precise instants that have no date-only field in the supplied timezone', () => {
    const triage = sample('recruiter-coordination').triage;
    expect(
      rankTriage(
        { ...triage, dueDate: null, dueInstantUtc: '2026-10-06T03:00:00Z' },
        { now: '2026-10-05T23:00:00Z', timezone: 'America/New_York' },
      ).urgency,
    ).toBe('today');
  });
});

it('keeps an outgoing promise actionable with the deadline from its own sentence', () => {
  const original = createCustomMail({
    subject: 'Draft',
    senderName: 'Maya',
    senderEmail: 'maya@example.com',
    body: 'Thank you.',
  });
  const thread = appendCustomMessage(original, {
    threadVersion: original.version,
    direction: 'outgoing',
    body: "I'll send the draft by Friday.",
  });
  const { extraction, evidence } = pendingBrief(thread);
  expect(deriveTriage(thread, extraction, evidence)).toMatchObject({
    band: 'act',
    dueDate: expect.any(String),
    nextStep: { kind: 'do', title: 'Send the draft by Friday' },
    replyOptions: [],
  });
});
