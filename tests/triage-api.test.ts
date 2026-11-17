import { describe, expect, it } from 'vitest';
import { createApp } from '../src/api.js';
import { RuntimeStore } from '../src/store.js';
import { createCustomMail } from '../src/custom-mail.js';
import { groundedRouterBrief } from '../src/openrouter-provider.js';

describe('triage API', () => {
  it('appends only in the owning session, checks versions and enforces the limit', async () => {
    const app = await createApp({ store: new RuntimeStore(':memory:'), logger: false });
    try {
      const session = async () =>
        String(
          (await app.inject({ method: 'POST', url: '/api/v1/session', payload: {} })).headers[
            'set-cookie'
          ],
        ).split(';')[0];
      const cookie = await session(),
        other = await session();
      const create = await app.inject({
        method: 'POST',
        url: '/api/v1/threads',
        headers: { cookie },
        payload: {
          subject: 'Numbers',
          senderName: 'Maya',
          senderEmail: 'maya@example.com',
          body: 'Please send the numbers.',
        },
      });
      let thread = create.json().thread;
      const url = `/api/v1/threads/${thread.id}/messages`;
      const oldVersion = thread.version;
      expect(
        (await app.inject({ url: '/api/v1/threads', headers: { cookie } })).json().threads[0].triage
          .band,
      ).toBe('act');
      expect(
        (
          await app.inject({
            method: 'POST',
            url,
            headers: { cookie: other },
            payload: {
              threadVersion: oldVersion,
              direction: 'outgoing',
              body: 'Can you confirm the numbers?',
            },
          })
        ).statusCode,
      ).toBe(404);
      const append = await app.inject({
        method: 'POST',
        url,
        headers: { cookie },
        payload: {
          threadVersion: oldVersion,
          direction: 'outgoing',
          body: 'Can you confirm the numbers?',
        },
      });
      expect(append.statusCode).toBe(200);
      expect(append.json().triage.band).toBe('waiting');
      thread = append.json().thread;
      expect(
        (
          await app.inject({
            method: 'POST',
            url,
            headers: { cookie },
            payload: { threadVersion: oldVersion, direction: 'incoming', body: 'Confirmed.' },
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await app.inject({
            url: `/api/v1/threads/${thread.id}/intelligence?source=live`,
            headers: { cookie },
          })
        ).json().state,
      ).toBe('missing');
      for (let i = 0; i < 10; i++) {
        const response = await app.inject({
          method: 'POST',
          url,
          headers: { cookie },
          payload: { threadVersion: thread.version, direction: 'incoming', body: `Update ${i}.` },
        });
        expect(response.statusCode).toBe(200);
        thread = response.json().thread;
      }
      expect(
        (
          await app.inject({
            method: 'POST',
            url,
            headers: { cookie },
            payload: {
              threadVersion: thread.version,
              direction: 'incoming',
              body: 'Another update.',
            },
          })
        ).statusCode,
      ).toBe(429);
    } finally {
      await app.close();
    }
  });
  it('uses the server-owned reply option strategy and rejects unknown options', async () => {
    let providerRequest = '';
    const router = {
      chat: {
        send: async (request: unknown) => {
          providerRequest = JSON.stringify(request);
          return (async function* () {
            yield {
              choices: [
                {
                  delta: {
                    content:
                      'Hi Taylor,\n\nCould you clarify whether accommodations are needed before scheduling?\n\nBest,\nAlex',
                  },
                  finishReason: 'stop',
                },
              ],
              usage: { promptTokens: 20, completionTokens: 20, cost: 0 },
            };
          })();
        },
      },
    };
    const app = await createApp({
      store: new RuntimeStore(':memory:'),
      openrouter: router as never,
      live: true,
      logger: false,
    });
    try {
      const cookie = String(
        (await app.inject({ method: 'POST', url: '/api/v1/session', payload: {} })).headers[
          'set-cookie'
        ],
      ).split(';')[0];
      const row = (await app.inject({ url: '/api/v1/threads', headers: { cookie } }))
        .json()
        .threads.find((t: { id: string }) => t.id === 'recruiter-coordination');
      const option = row.triage.replyOptions.find(
        (o: { intent: string }) => o.intent === 'clarify',
      );
      const url = `/api/v1/threads/${row.id}/replies`;
      const payload = {
        threadVersion: row.version,
        mode: 'live',
        intent: option.intent,
        facts: [],
        optionId: option.id,
      };
      expect(
        (
          await app.inject({
            method: 'POST',
            url,
            headers: { cookie, 'idempotency-key': 'unknown_123' },
            payload: { ...payload, optionId: 'unknown' },
          })
        ).statusCode,
      ).toBe(400);
      const response = await app.inject({
        method: 'POST',
        url,
        headers: { cookie, 'idempotency-key': 'option_123' },
        payload,
      });
      expect(response.body).toContain('draft.completed');
      expect(providerRequest).toContain(option.approach);
    } finally {
      await app.close();
    }
  });
  it('grounds completed items and demotes unsupported completion', () => {
    const thread = createCustomMail({
      subject: 'Review',
      senderName: 'Maya',
      senderEmail: 'maya@example.com',
      body: 'Please review this. The review is complete.',
    });
    const id = thread.messages[0].id;
    const request = [{ messageId: id, quote: 'Please review this.' }];
    const value = {
      summary: [{ text: 'Maya requested a review.', quotes: request }],
      actions: [
        {
          title: 'Review this',
          ownerId: 'p_alex',
          quotes: request,
          state: 'completed',
          doneQuotes: [{ messageId: id, quote: 'The review is complete.' }],
        },
      ],
      questions: [],
      commitments: [],
      decisions: [],
      dates: [],
      response: { state: 'no', reason: 'Review completed.', quotes: request },
      followUp: { state: 'not_needed', reason: 'Nothing pending.', ownerId: null, quotes: [] },
      warnings: [],
    };
    expect(groundedRouterBrief(thread, JSON.stringify(value)).extraction.actions[0].state).toBe(
      'completed',
    );
    value.actions[0].doneQuotes[0].quote = 'Not present';
    const result = groundedRouterBrief(thread, JSON.stringify(value));
    expect(result.extraction.actions[0].state).toBe('open');
    expect(result.extraction.warnings.join(' ')).toContain('completion');
  });
});
