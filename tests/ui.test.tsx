// @vitest-environment jsdom
import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, cleanup, act, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import axe from 'axe-core';
import App from '../src/app.js';
import { workspaceStorage } from '../src/local-state.js';
import {
  threads,
  recordedExtractions,
  recordedEvidence,
  recordedTriage,
  appendScenario,
} from '../src/fixtures.js';
import { createCustomMail, pendingBrief, appendCustomMessage } from '../src/custom-mail.js';
import { deriveTriage } from '../src/triage.js';
import type { Brief } from '../src/queue-model.js';
import type { StreamEvent } from '../src/transport.js';

const mocks = vi.hoisted(() => ({
  api: vi.fn(),
  request: vi.fn(),
  stream: vi.fn(),
  setOffline: vi.fn(),
  isOffline: vi.fn(() => false),
}));
vi.mock('../src/transport.js', () => mocks);
type Run = {
  path: string;
  body: { threadVersion: string; mode: 'live' | 'recorded'; optionId?: string; facts?: string[] };
  callback: (e: StreamEvent) => void;
  signal: AbortSignal;
};
let runs: Run[], live: boolean, custom: Brief | null, appended: boolean;
function recorded(id: string): Brief {
  if (custom?.thread.id === id) return custom;
  if (id === appendScenario.thread.id && appended)
    return {
      ...appendScenario,
      triage: recordedTriage(
        appendScenario.thread,
        appendScenario.extraction,
        appendScenario.evidence,
      ),
    };
  const thread = threads.find((t) => t.id === id)!;
  const extraction = recordedExtractions.get(id)!,
    evidence = recordedEvidence(id);
  return { thread, extraction, evidence, triage: recordedTriage(thread, extraction, evidence) };
}
function emit(run: Run, type: string, payload: Record<string, unknown>) {
  act(() =>
    run.callback({
      type,
      payload,
      runId: 'test',
      threadId: run.path.split('/')[4],
      threadVersion: run.body.threadVersion,
      mode: run.body.mode,
      sequence: 1,
    }),
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  for (const key of workspaceStorage.keys()) workspaceStorage.removeItem(key);
  history.replaceState(null, '', '/');
  runs = [];
  live = false;
  custom = null;
  appended = false;
  document.documentElement.lang = 'en';
  HTMLElement.prototype.scrollIntoView = vi.fn();
  mocks.isOffline.mockReturnValue(false);
  mocks.api.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path.endsWith('/session') || path.endsWith('/reset')) return {};
    if (path.endsWith('/bootstrap'))
      return {
        liveEnabled: live,
        userTimezoneDefault: 'America/New_York',
        scenarioClockBase: '2026-10-05T10:00:00-04:00',
      };
    if (path.endsWith('/threads') && options?.method === 'POST') {
      const thread = createCustomMail(JSON.parse(String(options.body)));
      const b = pendingBrief(thread);
      custom = { thread, ...b, triage: deriveTriage(thread, b.extraction, b.evidence) };
      return custom;
    }
    if (path.endsWith('/threads'))
      return {
        threads: [...(custom ? [custom] : []), ...threads.map((t) => recorded(t.id))].map((b) => ({
          ...b.thread,
          triage: b.triage,
          latestSentAt: b.thread.messages.at(-1)?.sentAt,
          messageCount: b.thread.messages.length,
        })),
      };
    const id = path.split('/')[4];
    if (path.endsWith('/messages')) {
      const input = JSON.parse(String(options?.body));
      const thread = appendCustomMessage(custom!.thread, input);
      const b = pendingBrief(thread);
      custom = { thread, ...b, triage: deriveTriage(thread, b.extraction, b.evidence) };
      return custom;
    }
    if (path.endsWith('/append')) {
      appended = true;
      return recorded(id);
    }
    if (path.includes('/intelligence')) return { state: 'ready', ...recorded(id) };
    return recorded(id);
  });
  mocks.request.mockImplementation((path: string, options?: RequestInit) =>
    mocks.api(path, options),
  );
  mocks.stream.mockImplementation(async (path, body, callback, signal) => {
    runs.push({ path, body, callback, signal });
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function open() {
  const user = userEvent.setup();
  const view = render(<App />);
  await screen.findByRole('heading', { name: threads[0].subject });
  return { user, ...view };
}
async function choose(id: string, user: ReturnType<typeof userEvent.setup>) {
  await user.click(document.querySelector(`[data-thread-id="${id}"]`)!);
  await screen.findByRole('heading', { name: recorded(id).thread.subject });
}

describe('Decision queue workflows', () => {
  it('groups by the cited next step, sets the title and deep link, and moves with the keyboard', async () => {
    const { user } = await open();
    expect(
      screen.getByRole('heading', {
        name: 'Eight threads need you. The most urgent is due tomorrow.',
      }),
    ).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Waiting on others' })).toBeTruthy();
    expect(document.title).toBe('(8) Threadline');
    expect(location.search).toContain('recruiter-coordination');
    await user.keyboard('j');
    await screen.findByRole('heading', { name: recorded('waiting-on-reply').thread.subject });
    expect(document.activeElement?.getAttribute('data-thread-id')).toBe('waiting-on-reply');
  });
  it('expands the conversation and keeps the latest message open when collapsing', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Expand all messages' }));
    expect(document.querySelectorAll('.msg.is-collapsed')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Collapse older messages' }));
    expect(document.querySelectorAll('.msg:not(.is-collapsed)')).toHaveLength(1);
    expect(document.querySelector('.msg:last-child .body')).toBeTruthy();
  });
  it('marks done, undoes, and persists versioned decisions without mail text', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Reopen' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByRole('button', { name: 'Reopen' })).toBeNull();
    expect(workspaceStorage.getItem('threadline.disposition.v1')).not.toContain('Taylor');
  });
  it('saves a waiting reminder, promotes it on the next day, removes and undoes it', async () => {
    const { user } = await open();
    await choose('waiting-on-reply', user);
    await user.click(screen.getByRole('button', { name: 'Remind me' }));
    await user.click(screen.getByRole('button', { name: /Tomorrow morning/ }));
    expect(screen.getByRole('button', { name: /Reminder set for Oct 6/ })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next day' }));
    expect(
      screen.getByRole('button', {
        name: /Nudge Maya about Waiting on the revised numbers.*Nudge now/,
      }),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Reminder set for Oct 6/ }));
    await user.click(screen.getByRole('button', { name: 'Remove reminder' }));
    expect(screen.getByRole('button', { name: 'Remind me' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: /Reminder set for Oct 6/ })).toBeTruthy();
  });
  it('links citations, marks and margin notes and checks off asks', async () => {
    const { user, container } = await open();
    await user.click(screen.getByRole('button', { name: 'View source e_windows' }));
    expect(container.querySelector('mark.is-hot')?.textContent).toContain(
      'Could you share two windows',
    );
    const mark = container.querySelector<HTMLElement>('[data-source="e_windows"]')!;
    await user.click(mark);
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-note')).toBe('a_windows'),
    );
    await user.click(
      screen.getByRole('checkbox', { name: 'Complete Share two interview windows' }),
    );
    expect(
      screen
        .getByRole('checkbox', { name: 'Complete Share two interview windows' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(screen.getByText('1 of 2 checked')).toBeTruthy();
    expect(
      JSON.parse(
        workspaceStorage.getItem(`threadline.done.${threads[0].id}.${threads[0].version}`)!,
      ),
    ).toContain('a_windows');
  });
  it('undoes the first checked item in storage and on reopening the app', async () => {
    const { user, unmount } = await open();
    const checkbox = () =>
      screen.getByRole('checkbox', { name: 'Complete Share two interview windows' });
    await user.click(checkbox());
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(checkbox().getAttribute('aria-checked')).toBe('false');
    unmount();
    await open();
    expect(checkbox().getAttribute('aria-checked')).toBe('false');
  });
  it('offers retry after leaving an in-flight read and ignores its late completion', async () => {
    live = true;
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Read again with AI' }));
    await choose('project-status', user);
    emit(runs[0], 'analysis.completed', recorded('recruiter-coordination'));
    await choose('recruiter-coordination', user);
    expect(screen.getByText('AI read failed')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(runs).toHaveLength(2);
  });
  it('focuses the needed facts and streams the chosen strategy with those facts', async () => {
    live = true;
    const { user } = await open();
    expect(mocks.stream).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Offer two times' }));
    const input = screen.getByLabelText('Two 45-minute windows and any accommodation needs');
    expect(document.activeElement).toBe(input);
    await user.type(input, 'Tuesday at 10 am works for me.');
    await user.click(screen.getByRole('button', { name: 'Draft reply' }));
    expect(runs[0].body).toMatchObject({
      optionId: 'auth_1',
      facts: ['Tuesday at 10 am works for me.'],
      mode: 'live',
    });
    emit(runs[0], 'draft.delta', { text: 'Hi Taylor,' });
    expect(
      (screen.getByRole('textbox', { name: 'Reply draft' }) as HTMLTextAreaElement).value,
    ).toBe('Hi Taylor,');
    emit(runs[0], 'draft.completed', {
      text: 'Hi Taylor,\nTuesday at 10 am works for me.\nAlex',
      lintFlags: [],
    });
    await user.type(input, ' Actually, Wednesday.');
    expect((screen.getByRole('button', { name: 'Copy reply' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(/Notes changed/)).toBeTruthy();
  });
  it('drafts a no-input option immediately and preserves partial text on failure', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Ask about accommodations' }));
    expect(runs).toHaveLength(1);
    expect(runs[0].body.optionId).toBe('auth_3');
    emit(runs[0], 'draft.delta', { text: 'Hi Taylor,\nCould you clarify' });
    emit(runs[0], 'run.failed', { message: 'The provider is busy. Retry shortly.' });
    expect(screen.getByRole('alert').textContent).toContain('provider is busy');
    expect((screen.getByLabelText('Reply draft') as HTMLTextAreaElement).value).toContain(
      'Could you clarify',
    );
    await user.click(screen.getByRole('button', { name: 'Copy reply' }));
    expect(screen.getByRole('alert').textContent).toContain('incomplete');
    await user.click(screen.getByRole('button', { name: 'Retry draft' }));
    expect(runs).toHaveLength(2);
  });
  it('blocks unsupported promises on copy, then allows a clean edited reply', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Write my own' }));
    const draft = screen.getByLabelText('Reply draft');
    await user.type(draft, 'I will deliver the report tomorrow.');
    await user.click(screen.getByRole('button', { name: 'Copy reply' }));
    expect(screen.getByRole('alert').textContent).toContain('commitments');
    await user.clear(draft);
    await user.type(draft, 'Thank you for the update.');
    await user.click(screen.getByRole('button', { name: 'Copy reply' }));
    expect(screen.getByText('Reply copied')).toBeTruthy();
    expect(mocks.stream).not.toHaveBeenCalled();
  });
  it('keeps notes and drafts in memory across thread switches and rejects late events', async () => {
    live = true;
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Offer two times' }));
    await user.type(
      screen.getByLabelText('Two 45-minute windows and any accommodation needs'),
      'Private note: video preferred',
    );
    await user.click(screen.getByRole('button', { name: 'Draft reply' }));
    await choose('project-status', user);
    emit(runs[0], 'draft.completed', { text: 'WRONG THREAD', lintFlags: [] });
    expect(screen.queryByDisplayValue('WRONG THREAD')).toBeNull();
    await choose('recruiter-coordination', user);
    expect(
      (
        screen.getByLabelText(
          'Two 45-minute windows and any accommodation needs',
        ) as HTMLTextAreaElement
      ).value,
    ).toContain('Private note');
    expect(
      workspaceStorage
        .keys()
        .map((k) => workspaceStorage.getItem(k))
        .join(' '),
    ).not.toContain('Private note');
  });
  it('adds mail, starts exactly one automatic read, and retains the quick read on failure', async () => {
    live = true;
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Add mail' }));
    await user.click(screen.getByRole('button', { name: 'Scheduling' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add mail' }));
    await screen.findByRole('heading', { name: 'A time to talk' });
    await waitFor(() => expect(runs).toHaveLength(1));
    expect(runs[0].path).toContain('/analyze');
    emit(runs[0], 'run.failed', { message: 'Model busy. Try again.' });
    expect(screen.getByText('AI read failed')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Model busy');
    expect(screen.getByRole('heading', { name: 'A time to talk' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(runs).toHaveLength(2);
    const next = structuredClone(custom!);
    next.extraction.source = 'live';
    next.extraction.validationStatus = 'valid';
    emit(runs[1], 'analysis.completed', next);
    expect(screen.getByText(/AI read, just now/)).toBeTruthy();
    await choose('project-status', user);
    await choose(custom!.thread.id, user);
    expect(runs).toHaveLength(2);
  });
  it('copies a reply and records it as outgoing mail without sending mail', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Add mail' }));
    await user.click(screen.getByRole('button', { name: 'Scheduling' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add mail' }));
    await screen.findByRole('heading', { name: 'A time to talk' });
    await user.click(screen.getByRole('button', { name: 'Write my own' }));
    await user.type(
      screen.getByLabelText('Reply draft'),
      'Could you confirm whether a video call works?',
    );
    await user.click(screen.getByRole('button', { name: 'Copy reply' }));
    await user.click(screen.getByRole('button', { name: 'Mark as sent' }));
    await waitFor(() => expect(custom!.thread.messages).toHaveLength(2));
    expect(custom!.triage.band).toBe('waiting');
    await screen.findByText(/Updated after Alex/);
    expect(
      workspaceStorage
        .keys()
        .map((k) => workspaceStorage.getItem(k))
        .join(' '),
    ).not.toContain('video call');
  });
  it('appends the reviewed example reply and shows what changed', async () => {
    const { user } = await open();
    await choose('waiting-on-reply', user);
    await user.click(screen.getByRole('button', { name: 'Thread options' }));
    await user.click(screen.getByRole('button', { name: "Add Maya's reply" }));
    await screen.findByText(/Updated after Maya/);
    expect(screen.getByRole('heading', { name: 'Finish the report for Maya' })).toBeTruthy();
  });
  it('searches threads and commands, traps focus and restores it', async () => {
    const { user } = await open();
    const trigger = screen.getByRole('button', { name: /Search or jump to/ });
    await user.click(trigger);
    const input = screen.getByRole('combobox');
    expect(document.activeElement).toBe(input);
    await user.type(input, 'Sam');
    expect(screen.queryByRole('option', { name: /Send Taylor/ })).toBeNull();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(trigger);
    await user.keyboard('/');
    await user.type(screen.getByRole('combobox'), 'Add mail');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: 'Add mail' })).toBeTruthy();
    const close = screen.getByRole('button', { name: 'Close Add mail' });
    close.focus();
    await user.tab({ shift: true });
    expect(document.activeElement?.textContent).toBe('Add mail');
  });
  it('uses the offline bundle when bootstrap fails, without triggering AI', async () => {
    mocks.request.mockRejectedValue(new Error('Offline'));
    mocks.isOffline.mockReturnValue(true);
    await open();
    expect(await screen.findByText(/Offline example queue/)).toBeTruthy();
    expect(mocks.setOffline).toHaveBeenLastCalledWith(true);
    expect(mocks.stream).not.toHaveBeenCalled();
  });
  it('shows the examples while the server starts, then keeps your place when it answers', async () => {
    let wake!: () => void;
    const asleep = new Promise<void>((resolve) => {
      wake = resolve;
    });
    mocks.request.mockImplementation(async (path: string, options?: RequestInit) => {
      await asleep;
      return mocks.api(path, options);
    });
    const { user } = await open();
    expect(screen.getByText(/Connecting/)).toBeTruthy();
    expect(mocks.setOffline).toHaveBeenLastCalledWith(true);
    await choose('project-status', user);
    await act(async () => wake());
    await waitFor(() => expect(screen.queryByText(/Connecting/)).toBeNull());
    expect(mocks.setOffline).toHaveBeenLastCalledWith(false);
    expect(
      screen.getByRole('heading', { name: recorded('project-status').thread.subject }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add mail' }).hasAttribute('disabled')).toBe(false);
  });
  it('picks up a reply added on an earlier visit without calling it a change', async () => {
    let wake!: () => void;
    const asleep = new Promise<void>((resolve) => {
      wake = resolve;
    });
    let online = false;
    const { api } = mocks;
    const answer = api.getMockImplementation()!;
    api.mockImplementation(async (path: string, options?: RequestInit) => {
      // The bundled examples know nothing of the reply the server saved last time.
      appended = online;
      return answer(path, options);
    });
    mocks.request.mockImplementation(async (path: string, options?: RequestInit) => {
      await asleep;
      online = true;
      return api(path, options);
    });
    history.replaceState(null, '', `/?t=${appendScenario.thread.id}`);
    render(<App />);
    const { subject } = appendScenario.thread;
    await screen.findByRole('heading', { name: subject });
    await act(async () => wake());
    const reply = appendScenario.thread.messages.at(-1)!.body.split('\n')[0].slice(0, 30);
    await waitFor(() => expect(document.body.textContent).toContain(reply));
    expect(screen.queryByText(/New request:|Resolved:|Now needs|Now waiting|Deadline/)).toBeNull();
  });
  it('gives mail you added its own two weeks, on the real clock', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Due' }));
    expect(document.querySelectorAll('.agenda-weeks')).toHaveLength(1);
    await user.keyboard('{Escape}');
    const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const thread = createCustomMail({
      subject: 'Lease',
      senderName: 'Ana',
      senderEmail: 'ana@example.com',
      body: `Please send the signed lease by ${day}.`,
    });
    const base = recorded('project-status');
    custom = {
      ...base,
      thread,
      triage: { ...base.triage, band: 'act', dueDate: day, dueInstantUtc: null },
    };
    cleanup();
    await open();
    await user.click(screen.getByRole('button', { name: 'Due' }));
    const weeks = document.querySelectorAll('.agenda-weeks');
    expect(weeks).toHaveLength(2);
    expect(weeks[0].querySelectorAll('.has-items')).toHaveLength(1);
    expect(screen.getByText('Mail you added')).toBeTruthy();
  });
  it('lists what is due and opens a thread from it', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Due' }));
    const dialog = screen.getByRole('dialog', { name: 'What’s due' });
    expect(within(dialog).getByRole('region', { name: /Friday, Oct 9/ })).toBeTruthy();
    expect(within(dialog).getByText(/Confirm this date/)).toBeTruthy();
    await user.click(within(dialog).getByText('Send Sam the API review'));
    expect(screen.queryByRole('dialog')).toBeNull();
    await screen.findByRole('heading', { name: recorded('project-status').thread.subject });
  });
  it('has no automated semantic accessibility violations in the main view and overlays', async () => {
    const { user, container } = await open();
    const check = async () =>
      expect(
        (
          await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })
        ).violations.map((v) => `${v.id}: ${v.help}`),
      ).toEqual([]);
    await check();
    for (const action of [
      () => user.click(screen.getByRole('button', { name: 'Add mail' })),
      () => user.keyboard('?'),
      () => user.keyboard('/'),
    ]) {
      await action();
      await check();
      await user.keyboard('{Escape}');
    }
  });
});
