import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/api.js';
import { RuntimeStore } from '../src/store.js';
import { createCustomMail } from '../src/custom-mail.js';
import { validateExtraction, type Thread } from '../src/domain.js';
import { heuristicBrief, HEURISTIC_WARNING, taskTitle } from '../src/heuristic-brief.js';
import {
  groundedRouterBrief,
  type RouterClient,
  type routerBriefSchema,
} from '../src/openrouter-provider.js';
import { findQuote, firstJsonObject, sourceLocation } from '../src/source-map.js';
import { resolveDatePhrase } from '../src/date-resolution.js';
import type { z } from 'zod';

function mail(body: string) {
  const thread = createCustomMail({
    subject: 'Interview coordination',
    senderName: 'Taylor',
    senderEmail: 'taylor@example.com',
    body,
  });
  thread.messages[0].sentAt = '2026-10-29T01:30:00Z'; // Wednesday evening in New York.
  return thread;
}
function wire(thread: Thread): z.infer<typeof routerBriefSchema> {
  const quotes = [{ messageId: thread.messages.at(-1)!.id, quote: thread.messages.at(-1)!.body }];
  return {
    summary: [{ text: 'The latest update.', quotes }],
    actions: [],
    questions: [],
    commitments: [],
    decisions: [],
    dates: [],
    response: { state: 'unclear', reason: 'Review the source.', quotes: [] },
    followUp: {
      state: 'not_needed',
      reason: 'No pending outgoing request.',
      ownerId: null,
      quotes: [],
    },
    warnings: [],
  };
}
function ground(thread: Thread, value = wire(thread)) {
  const result = groundedRouterBrief(thread, JSON.stringify(value));
  expect(validateExtraction(thread, result.extraction, result.evidence)).toEqual([]);
  for (const span of result.evidence) {
    expect(
      thread.messages
        .find((message) => message.id === span.messageId)!
        .body.slice(span.start, span.end),
    ).toBe(span.quote);
  }
  return result;
}

describe('tolerant grounding with exact source spans', () => {
  it.each([
    ['Please confirm “video” — it’s preferred.', 'please confirm "video" - it\'s preferred.'],
    ['Please  share\n\tyour availability.', 'PLEASE share your availability.'],
    ['Please confirm the format', 'Please confirm the format.'],
    ['The ﬁnal résumé is ready…', 'the final re\u0301sume\u0301 is ready...'],
    ['😀 Please share your availability.', 'please SHARE your availability.'],
  ])('recovers typography and spacing: %s', (source, quote) => {
    const thread = mail(`Hi Alex,\n${source}\nThanks.`),
      value = wire(thread);
    value.actions = [
      {
        title: 'Confirm details',
        ownerId: 'p_alex',
        quotes: [{ messageId: thread.messages[0].id, quote }],
      },
    ];
    const result = ground(thread, value);
    expect(result.extraction.actions).toHaveLength(1);
    const span = result.evidence.find(
      (span) => span.id === result.extraction.actions[0].evidenceIds[0],
    )!;
    expect(span.quote).toBe(source.startsWith('😀') ? source.slice(3) : source);
  });
  it.each(['Please share...by Friday.', 'Please share…by Friday.'])(
    'matches ordered ellipsis fragments: %s',
    (quote) => {
      const thread = mail('Please share two windows that work for you by Friday.'),
        value = wire(thread);
      value.summary[0].quotes[0].quote = quote;
      expect(ground(thread, value).evidence[0].quote).toBe(thread.messages[0].body);
      expect(findQuote(thread.messages[0].body, 'Friday...Please share')).toBeNull();
    },
  );
  it('does not guess typos or match ellipsis fragments across messages', () => {
    expect(findQuote('Please confirm the format.', 'Please confrm the format.')).toBeNull();
    const thread = mail('Please share your times.'),
      value = wire(thread);
    thread.messages.push({ ...thread.messages[0], id: 'second', body: 'By Friday.', order: 1 });
    value.summary[0].quotes = [
      { messageId: thread.messages[0].id, quote: 'Please share...By Friday.' },
    ];
    expect(() => ground(thread, value)).toThrow('INVALID_EXTRACTION');
  });
  it('recovers a wrong message ID using included messages only', () => {
    const thread = mail('Please confirm the format.'),
      value = wire(thread);
    value.summary[0].quotes[0].messageId = 'wrong-id';
    const result = ground(thread, value);
    expect(result.evidence[0].messageId).toBe(thread.messages[0].id);
    expect(result.extraction.warnings.join(' ')).toContain('different included message');
    thread.messages.unshift({
      ...thread.messages[0],
      id: 'omitted',
      body: 'x'.repeat(13000),
      order: -1,
    });
    value.summary[0].quotes = [{ messageId: 'omitted', quote: 'xxxx' }];
    expect(() => ground(thread, value)).toThrow('INVALID_EXTRACTION');
  });
  it('drops only claims with bad quotes, including mixed valid/invalid citations', () => {
    const thread = mail('Please confirm the format. Please share two times.'),
      value = wire(thread);
    value.actions = [
      {
        title: 'Confirm format',
        ownerId: 'p_alex',
        quotes: [{ messageId: thread.messages[0].id, quote: 'Please confirm the format.' }],
      },
      {
        title: 'Invented task',
        ownerId: 'p_alex',
        quotes: [{ messageId: thread.messages[0].id, quote: 'This was not sent.' }],
      },
      {
        title: 'Partially grounded task',
        ownerId: 'p_alex',
        quotes: [
          ...value.summary[0].quotes,
          { messageId: thread.messages[0].id, quote: 'Also not sent.' },
        ],
      },
    ];
    const result = ground(thread, value);
    expect(result.extraction.actions.map((item) => item.title)).toEqual(['Confirm format']);
    expect(result.extraction.summary).toHaveLength(1);
    expect(result.extraction.validationStatus).toBe('degraded');
    expect(result.extraction.warnings.join(' ')).toContain('Dropped an action claim');
    value.summary[0].quotes[0].quote = 'Entirely invented summary';
    expect(() => ground(thread, value)).toThrow('INVALID_EXTRACTION');
  });
  it('degrades unknown owners without losing a grounded action', () => {
    const thread = mail('Please share two times.'),
      value = wire(thread);
    value.actions = [{ title: 'Share times', ownerId: 'made-up', quotes: value.summary[0].quotes }];
    const result = ground(thread, value);
    expect(result.extraction.actions[0].owner).toEqual({
      kind: 'unknown',
      participantIds: [],
      label: null,
    });
    expect(result.extraction.warnings.join(' ')).toContain('owner');
  });
  it('extracts JSON wrapped in prose/fences and respects escaped braces inside strings', () => {
    const thread = mail('Please share two times.'),
      value = wire(thread);
    value.summary[0].text = 'Braces { and } and an escaped "quote" with \\.';
    const body = `Here is the overview:\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\`\nDone.`;
    const result = groundedRouterBrief(thread, body);
    expect(result.extraction.summary[0].text).toBe(value.summary[0].text);
    expect(() => firstJsonObject('No JSON here')).toThrow('INVALID_EXTRACTION');
    expect(() => firstJsonObject('{"summary": [],}')).toThrow();
  });
});

describe('source locations', () => {
  it.each([
    'On Wed, Oct 28, 2026, Taylor wrote:',
    '-----Original Message-----',
    'From: Taylor <taylor@example.com>\nSent: Wednesday, October 28, 2026\nTo: Alex\nSubject: Scheduling',
    'From: Taylor Sent: Wednesday, October 28, 2026',
    'Begin forwarded message:',
    '> Previous request',
  ])('marks reply history as quoted after %s', (header) => {
    const body = `Thanks for the update.\n\n${header}\nCould you share your times?`;
    expect(sourceLocation(body, 0, 22)).toBe('authored');
    const start = body.indexOf('Could you');
    // A > prefix quotes only its own line, unlike a reply/forward header.
    expect(sourceLocation(body, start, body.length)).toBe(
      header.startsWith('>') ? 'authored' : 'quoted',
    );
    if (header.startsWith('>'))
      expect(sourceLocation(body, body.indexOf('Previous'), start - 1)).toBe('quoted');
  });
  it.each(['--', '-- '])(
    'makes signature blocks non-actionable after an exact %s line',
    (separator) => {
      const body = `FYI, the report is ready.\n${separator}\nCan you help? Contact our sales team.`;
      expect(sourceLocation(body, body.indexOf('Can you'), body.length)).toBe('quoted');
      const result = heuristicBrief(mail(body));
      expect(result.extraction.response.state).toBe('no');
      expect(result.extraction.actions).toEqual([]);
      expect(result.extraction.questions).toEqual([]);
    },
  );
  it('does not treat an ordinary From line or an inline separator as a history boundary', () => {
    const body = 'From: my own notes\nPlease review -- this is current.';
    expect(sourceLocation(body, 0, body.length)).toBe('authored');
  });
  it('drops live obligations that are in quoted history or signatures', () => {
    for (const separator of ['On Wednesday, Taylor wrote:', '-- ']) {
      const thread = mail(`FYI, received.\n${separator}\nCould you share times?`),
        value = wire(thread);
      const quotes = [{ messageId: thread.messages[0].id, quote: 'Could you share times?' }];
      value.questions = [{ text: 'Share times?', ownerId: 'p_alex', quotes }];
      value.response = { state: 'yes', reason: 'Request found.', quotes };
      const result = ground(thread, value);
      expect(result.extraction.questions).toHaveLength(0);
      expect(result.extraction.response.state).toBe('unclear');
    }
  });
});

describe('date resolution and claim merging', () => {
  it.each([
    ['by Friday', '2026-10-30'],
    ['tomorrow', '2026-10-29'],
    ['next Tuesday', '2026-11-03'],
    ['end of day', '2026-10-28'],
    ['EOD', '2026-10-28'],
    ['end of month', '2026-10-31'],
    ['in 3 days', '2026-10-31'],
  ])('resolves %s from the local sent date', (phrase, localDate) => {
    const thread = mail(`Please respond ${phrase}.`),
      value = wire(thread);
    value.dates = [
      {
        phrase,
        localDate: '2030-01-01',
        instantUtc: null,
        precision: 'date',
        quotes: value.summary[0].quotes,
      },
    ];
    const result = ground(thread, value);
    expect(result.extraction.deadlines[0]).toMatchObject({
      basisOfDate: 'explicit_relative',
      precision: 'date',
      localDate,
    });
    expect(result.extraction.warnings.join(' ')).toContain(`corrected to ${localDate}`);
  });
  it('leaves weekday-only references ambiguous with candidate dates', () => {
    const thread = mail('Friday would work.'),
      value = wire(thread);
    value.dates = [
      {
        phrase: 'Friday',
        localDate: '2026-10-30',
        instantUtc: null,
        precision: 'date',
        quotes: value.summary[0].quotes,
      },
    ];
    expect(ground(thread, value).extraction.deadlines[0]).toMatchObject({
      precision: 'unresolved',
      localDate: null,
      instantUtc: null,
      candidateDates: ['2026-10-30', '2026-11-06'],
      ambiguityCode: 'ambiguous_weekday',
    });
  });
  it('handles missing timezone, invalid absolute dates and next-week ranges without guessing', () => {
    expect(
      resolveDatePhrase('tomorrow', { sentAt: '2026-10-28T12:00:00Z', timezone: null }),
    ).toMatchObject({ precision: 'unresolved', localDate: null });
    expect(resolveDatePhrase('2026-02-30', mail('FYI').messages[0])).toMatchObject({
      precision: 'unresolved',
    });
    expect(resolveDatePhrase('next week', mail('FYI').messages[0])).toMatchObject({
      precision: 'unresolved',
      basisOfDate: 'explicit_relative',
      candidateDates: ['2026-11-02', '2026-11-08'],
    });
  });
  it('merges duplicate actions, questions and dates and links only the matching sentence', () => {
    const thread = mail(
        'Please send the report by Friday (2026-10-30). Can you confirm receipt? Please review the attachment.',
      ),
      value = wire(thread);
    const quote = (text: string) => [{ messageId: thread.messages[0].id, quote: text }];
    value.actions = [
      { title: 'Send report', ownerId: 'p_alex', quotes: quote('Please send the report') },
      { title: 'Send report!', ownerId: 'p_alex', quotes: quote('send the report by Friday') },
      {
        title: 'Review attachment',
        ownerId: 'p_alex',
        quotes: quote('Please review the attachment.'),
      },
    ];
    value.questions = [
      { text: 'Confirm receipt?', ownerId: 'p_alex', quotes: quote('Can you confirm receipt?') },
      { text: 'Acknowledge receipt?', ownerId: 'p_alex', quotes: quote('confirm receipt?') },
    ];
    value.dates = ['by Friday', '2026-10-30'].map((phrase) => ({
      phrase,
      localDate: '2026-10-30',
      instantUtc: null,
      precision: 'date',
      quotes: quote(phrase),
    }));
    const result = ground(thread, value);
    expect(result.extraction.actions).toHaveLength(2);
    expect(result.extraction.questions).toHaveLength(1);
    expect(result.extraction.deadlines).toHaveLength(1);
    expect(result.extraction.actions[0].deadlineIds).toEqual([result.extraction.deadlines[0].id]);
    expect(result.extraction.actions[1].deadlineIds).toEqual([]);
  });
  it('merges normalized duplicate requests even when their evidence spans are disjoint', () => {
    const thread = mail('Please share the report. Can you forward the report?'),
      value = wire(thread);
    value.actions = [
      {
        title: 'Share the report',
        ownerId: 'p_alex',
        quotes: [{ messageId: thread.messages[0].id, quote: 'Please share the report.' }],
      },
      {
        title: 'SHARE the report!',
        ownerId: 'p_alex',
        quotes: [{ messageId: thread.messages[0].id, quote: 'Can you forward the report?' }],
      },
    ];
    const result = ground(thread, value);
    expect(result.extraction.actions).toHaveLength(1);
    expect(result.extraction.actions[0].evidenceIds).toHaveLength(2);
  });
});

describe('offline pattern-based overviews', () => {
  it.each([
    [
      'Hi Alex,\n\nWe would love to arrange an interview. Could you share two windows for next Tuesday? Please confirm the format by Friday.\n\nThanks,\nTaylor',
      'yes',
      2,
    ],
    [
      'Hi Alex,\n\nFYI, the project update is attached. The launch is on track. No response needed.\n\nBest,\nTaylor',
      'no',
      0,
    ],
    [
      'Thanks for the update.\n\nOn Wed, October 28, 2026, Taylor wrote:\nCould you send your availability tomorrow?',
      'no',
      0,
    ],
    [
      'FYI, received.\nFrom: Taylor\nSent: Wednesday\nTo: Alex\nCan you review this by Friday?',
      'no',
      0,
    ],
    ['FYI, received.\n> Could you share two times?\n> Please reply tomorrow.', 'no', 0],
    ['Please send the resume tomorrow. Let me know your preferred format.', 'yes', 2],
  ])('extracts grounded requests from realistic mail: %s', (body, state, actions) => {
    const thread = mail(body),
      result = heuristicBrief(thread);
    expect(validateExtraction(thread, result.extraction, result.evidence)).toEqual([]);
    expect(result.extraction.validationStatus).toBe('degraded');
    expect(result.extraction.warnings).toContain(HEURISTIC_WARNING);
    expect(result.extraction.response.state).toBe(state);
    expect(result.extraction.actions).toHaveLength(actions);
    for (const span of result.evidence)
      expect(thread.messages[0].body.slice(span.start, span.end)).toBe(span.quote);
  });
  it('reads only the newest message and preserves outgoing response direction', () => {
    const thread = mail('Could you share two windows?');
    const sender = thread.messages[0].senderId!;
    thread.messages.push({
      ...thread.messages[0],
      id: 'outgoing',
      senderId: 'p_alex',
      to: [sender],
      body: 'Can you confirm Tuesday?',
      order: 1,
    });
    const result = heuristicBrief(thread);
    expect(validateExtraction(thread, result.extraction, result.evidence)).toEqual([]);
    expect(result.extraction.coverage).toMatchObject({ mode: 'partial', included: ['outgoing'] });
    expect(result.extraction.response.state).toBe('no');
    expect(result.extraction.followUp.state).toBe('recommended');
    expect(result.evidence.every((span) => span.messageId === 'outgoing')).toBe(true);
  });
  it('uses a heuristic after live validation failure, settles usage, and allows a fresh retry', async () => {
    const store = new RuntimeStore(':memory:');
    let calls = 0;
    const router = {
      chat: {
        send: async () => {
          calls++;
          return (async function* () {
            yield {
              choices: [
                { delta: { content: 'Here is an invalid overview: {}' }, finishReason: 'stop' },
              ],
              usage: { promptTokens: 30, completionTokens: 20, cost: 0 },
            };
          })();
        },
      },
    } as unknown as RouterClient;
    const app = await createApp({ store, openrouter: router, live: true, logger: false });
    try {
      const cookie = String(
        (await app.inject({ method: 'POST', url: '/api/v1/session', payload: {} })).headers[
          'set-cookie'
        ],
      ).split(';')[0];
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/threads',
        headers: { cookie },
        payload: {
          subject: 'Scheduling',
          senderName: 'Taylor',
          senderEmail: 'taylor@example.com',
          body: 'Can you share two windows tomorrow?',
        },
      });
      const thread = created.json().thread as Thread;
      const initial = (
        await app.inject({ url: `/api/v1/threads/${thread.id}/intelligence`, headers: { cookie } })
      ).json();
      expect(initial.extraction.actions).toHaveLength(1);
      expect(initial.extraction.validationStatus).toBe('degraded');
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await app.inject({
          method: 'POST',
          url: `/api/v1/threads/${thread.id}/analyze`,
          headers: { cookie, 'idempotency-key': randomUUID() },
          payload: { threadVersion: thread.version, mode: 'live' },
        });
        expect(response.body).toContain('analysis.completed');
        expect(response.body).toContain('failed source validation');
        expect(response.body).not.toContain('run.failed');
      }
      expect(calls).toBe(2);
      expect(store.db.prepare('SELECT pending FROM costs').all()).toEqual([
        { pending: 0 },
        { pending: 0 },
      ]);
      expect(store.db.prepare('SELECT * FROM cache').all()).toHaveLength(0);
    } finally {
      await app.close();
    }
  });
});

describe('pattern task titles', () => {
  it('turns polite requests into short imperative titles and lists them once', () => {
    expect(taskTitle('Also, could you please send the Q3 numbers by Friday?')).toBe(
      'Send the Q3 numbers by Friday',
    );
    expect(taskTitle('Please confirm the venue.')).toBe('Confirm the venue');
    const thread = createCustomMail({
      subject: 'Numbers',
      senderName: 'Dana Fox',
      senderEmail: 'dana@example.com',
      body: 'Could you send the Q3 numbers by Friday? Are you free tomorrow?',
    });
    const { extraction } = heuristicBrief(thread);
    expect(extraction.actions.map((item) => item.title)).toEqual(['Send the Q3 numbers by Friday']);
    expect(extraction.questions.map((item) => item.text)).toEqual(['Are you free tomorrow?']);
  });
});
