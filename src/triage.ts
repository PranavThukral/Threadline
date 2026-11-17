import type { Thread, Extraction, Evidence } from './domain.js';

export type ReplyOption = {
  id: string;
  label: string;
  intent: 'acknowledge' | 'answer' | 'clarify';
  approach: string;
  needs: string | null;
};
export type NextStep = {
  kind: 'reply' | 'do' | 'nudge' | 'wait' | 'read' | 'none';
  title: string;
  reason: string;
  evidenceIds: string[];
};
export type Triage = {
  version: 'triage.v1';
  band: 'act' | 'waiting' | 'clear';
  headline: string;
  nextStep: NextStep;
  dueDate: string | null;
  dueInstantUtc: string | null;
  dueAmbiguous: boolean;
  waitingOn: string | null;
  replyOptions: ReplyOption[];
  signals: string[];
  origin: 'model' | 'authored' | 'derived';
};
export type Rank = {
  urgency: 'overdue' | 'today' | 'soon' | 'later' | 'none';
  score: number;
  dueLabel: string | null;
};
export type BriefChange = {
  kind:
    | 'new_request'
    | 'resolved'
    | 'deadline_changed'
    | 'deadline_added'
    | 'now_needs_reply'
    | 'now_waiting'
    | 'now_clear'
    | 'new_decision'
    | 'decision_superseded';
  text: string;
};

type Brief = { extraction: Extraction; triage: Triage; evidence?: Evidence[] };
const clean = (s: string, max: number) => s.replace(/\s+/g, ' ').trim().slice(0, max);
const task = (s: string) =>
  clean(
    s
      .replace(/^(?:(?:also|and),?\s+)?(?:could|can|would|will) you\s+(?:please\s+)?/i, '')
      .replace(/^please\s+/i, '')
      .replace(/[?.!]+$/, ''),
    80,
  );
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const openActions = (x: Extraction) =>
  x.actions.filter((a) => a.state === 'open' && a.owner.kind === 'viewer');
const openQuestions = (x: Extraction) =>
  x.questions.filter((q) => q.state === 'open' && q.addressedTo.kind === 'viewer');
const pendingOther = (x: Extraction) => [
  ...x.actions
    .filter((a) => a.state === 'open' && a.owner.kind !== 'viewer' && a.owner.kind !== 'unknown')
    .map((a) => a.title),
  ...x.questions
    .filter(
      (q) =>
        q.state === 'open' && q.addressedTo.kind !== 'viewer' && q.addressedTo.kind !== 'unknown',
    )
    .map((q) => q.text),
];
function bandFor(thread: Thread, x: Extraction): Triage['band'] {
  if (
    x.response.state === 'yes' ||
    openActions(x).length ||
    x.actions.some((a) => a.owner.kind === 'viewer' && a.state === 'unclear') ||
    openQuestions(x).length
  )
    return 'act';
  const latest = thread.messages.at(-1);
  if (
    x.followUp.state === 'recommended' ||
    (thread.participants.some((p) => p.isViewer && p.id === latest?.senderId) &&
      pendingOther(x).length)
  )
    return 'waiting';
  return x.commitments.some((c) => c.state === 'pending' && c.owner.kind === 'viewer')
    ? 'act'
    : 'clear';
}
export function deriveTriage(thread: Thread, extraction: Extraction, evidence: Evidence[]): Triage {
  const band = bandFor(thread, extraction),
    actions = openActions(extraction),
    questions = openQuestions(extraction);
  const latest = thread.messages.at(-1);
  const person =
    thread.participants.find((p) => p.id === extraction.followUp.waitingOn.participantIds[0]) ??
    thread.participants.find((p) => p.id === latest?.senderId && !p.isViewer) ??
    thread.participants.find((p) => !p.isViewer);
  const name = person?.name.split(' ')[0] ?? 'the sender';
  const promise = extraction.commitments.find(
    (c) => c.state === 'pending' && c.owner.kind === 'viewer',
  );
  const relevant = extraction.deadlines.filter(
    (d) =>
      extraction.actions.some(
        (a) =>
          a.owner.kind === 'viewer' &&
          a.state !== 'completed' &&
          a.state !== 'cancelled' &&
          a.deadlineIds.includes(d.id),
      ) ||
      d.evidenceIds.some((id) => {
        const span = evidence.find((e) => e.id === id);
        return [
          ...(extraction.response.state === 'yes' ? extraction.response.evidenceIds : []),
          ...(promise?.evidenceIds ?? []),
          ...questions.flatMap((q) => q.evidenceIds),
        ].some((other) => {
          const ask = evidence.find((e) => e.id === other);
          return (
            span &&
            ask &&
            span.messageId === ask.messageId &&
            span.start < ask.end &&
            ask.start < span.end
          );
        });
      }),
  );
  const dates = relevant
    .filter((d) => d.localDate || d.instantUtc)
    .sort((a, b) => (a.localDate ?? a.instantUtc!).localeCompare(b.localDate ?? b.instantUtc!));
  const due = dates[0];
  const ambiguous = relevant.some((d) => !d.localDate && !d.instantUtc);
  const ask = actions[0]?.title ?? questions[0]?.text ?? `Reply to ${name}`;
  const needsReview =
    !actions.length &&
    !questions.length &&
    !promise &&
    extraction.actions.some((a) => a.owner.kind === 'viewer' && a.state === 'unclear');
  const isReply = extraction.response.state === 'yes' || !!questions.length;
  const title =
    band === 'act'
      ? needsReview
        ? 'Review the request and confirm its sender'
        : questions[0] && !actions[0]
          ? `Answer ${name}'s question`
          : promise && !actions.length && !questions.length
            ? cap(task(promise.text.replace(/^(?:I(?: will|['’]ll)|Alex will)\s+/i, '')))
            : cap(task(ask) || `Reply to ${name}`)
      : band === 'waiting'
        ? `Wait for ${name} to respond`
        : 'Nothing to do';
  const ids =
    band === 'act'
      ? (actions[0]?.evidenceIds ??
        questions[0]?.evidenceIds ??
        promise?.evidenceIds ??
        extraction.response.evidenceIds)
      : band === 'waiting'
        ? extraction.followUp.evidenceIds
        : [];
  const validIds = ids.filter((id) => evidence.some((e) => e.id === id));
  const options: ReplyOption[] = [];
  if (band === 'act' && !needsReview && (isReply || actions.length)) {
    const asks = [...questions.map((q) => q.text), ...actions.map((a) => a.title)];
    for (const item of [...new Set(asks)].slice(0, 2))
      options.push({
        id: `opt_${options.length + 1}`,
        label: clean(`Answer: ${task(item)}`, 60),
        intent: 'answer',
        approach: clean(`Respond to the request: ${task(item)}.`, 240),
        needs: clean(`Your answer to: ${task(item)}`, 120),
      });
    if ((ambiguous || extraction.response.state === 'unclear') && options.length < 2)
      options.push({
        id: `opt_${options.length + 1}`,
        label: 'Ask for clarification',
        intent: 'clarify',
        approach: 'Ask for clarification about the unresolved request or deadline.',
        needs: null,
      });
    options.push({
      id: `opt_${options.length + 1}`,
      label: 'Confirm receipt',
      intent: 'acknowledge',
      approach: 'Confirm receipt without making a commitment.',
      needs: null,
    });
  } else if (band === 'waiting')
    options.push({
      id: 'opt_1',
      label: `Nudge ${name}`,
      intent: 'clarify',
      approach: clean(
        `Politely ask for a status update on ${task(pendingOther(extraction)[0] ?? extraction.followUp.reason)}.`,
        240,
      ),
      needs: null,
    });
  const signals: string[] = [];
  if (band === 'act')
    signals.push(
      promise && !actions.length && !questions.length
        ? 'Your outstanding commitment'
        : `Request from ${name}`,
    );
  if (band === 'waiting') signals.push(`Waiting on ${name}`);
  if (band === 'clear') signals.push('Informational');
  if (due?.localDate)
    signals.push(
      `Due ${new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${due.localDate}T12:00:00Z`))}`,
    );
  if (ambiguous) signals.push('Ambiguous deadline');
  if (extraction.warnings.some((w) => /inject|instruction.like|instructions.*ai/i.test(w)))
    signals.push('Contains instructions aimed at an AI, treated as plain text');
  return {
    version: 'triage.v1',
    band,
    headline:
      band === 'act'
        ? clean(title, 90)
        : band === 'waiting'
          ? `Waiting on ${name}`
          : clean(extraction.summary[0]?.text ?? 'Informational', 90),
    nextStep: {
      kind:
        band === 'act'
          ? needsReview
            ? 'read'
            : isReply
              ? 'reply'
              : 'do'
          : band === 'waiting'
            ? 'wait'
            : 'none',
      title: clean(title, 90),
      reason: clean(
        band === 'act'
          ? promise && !actions.length && !questions.length
            ? promise.text
            : extraction.response.reason || 'This request needs your attention.'
          : band === 'waiting'
            ? extraction.followUp.reason || 'A response is pending.'
            : 'No action is currently needed.',
        200,
      ),
      evidenceIds: validIds,
    },
    dueDate: due?.localDate ?? null,
    dueInstantUtc: due?.instantUtc ?? null,
    dueAmbiguous: ambiguous,
    waitingOn: band === 'waiting' ? (person?.name ?? null) : null,
    replyOptions: options.slice(0, 3),
    signals: signals.slice(0, 4),
    origin: 'derived',
  };
}
export function sanitizeTriage(
  candidate: unknown,
  thread: Thread,
  extraction: Extraction,
  evidence: Evidence[],
): Triage | null {
  if (!candidate || typeof candidate !== 'object') return null;
  const t = candidate as Triage,
    s = t.nextStep;
  const str = (v: unknown, n: number) => typeof v === 'string' && !!v.trim() && v.length <= n;
  if (
    t.version !== 'triage.v1' ||
    t.band !== bandFor(thread, extraction) ||
    !str(t.headline, 90) ||
    !s ||
    !['reply', 'do', 'nudge', 'wait', 'read', 'none'].includes(s.kind) ||
    !str(s.title, 90) ||
    !str(s.reason, 200) ||
    !Array.isArray(s.evidenceIds) ||
    s.evidenceIds.some((id) => !evidence.some((e) => e.id === id)) ||
    !Array.isArray(t.replyOptions) ||
    t.replyOptions.length > 3 ||
    !Array.isArray(t.signals) ||
    t.signals.length < 1 ||
    t.signals.length > 4 ||
    t.signals.some((v) => !str(v, 200)) ||
    !['model', 'authored', 'derived'].includes(t.origin)
  )
    return null;
  if (
    (t.band === 'clear' && (s.kind !== 'none' || t.replyOptions.length)) ||
    (t.band === 'waiting' && s.kind !== 'wait') ||
    (t.band === 'act' && !['reply', 'do', 'read'].includes(s.kind))
  )
    return null;
  if (
    !(
      t.dueDate === null ||
      (typeof t.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.dueDate))
    ) ||
    !(
      t.dueInstantUtc === null ||
      (typeof t.dueInstantUtc === 'string' && Number.isFinite(Date.parse(t.dueInstantUtc)))
    ) ||
    typeof t.dueAmbiguous !== 'boolean' ||
    !(t.waitingOn === null || str(t.waitingOn, 120))
  )
    return null;
  if (
    t.replyOptions.some(
      (o) =>
        !o ||
        !str(o.id, 40) ||
        !str(o.label, 80) ||
        !['acknowledge', 'answer', 'clarify'].includes(o.intent) ||
        !str(o.approach, 240) ||
        !(o.needs === null || (o.intent === 'answer' && str(o.needs, 120))),
    )
  )
    return null;
  const base = deriveTriage(thread, extraction, evidence);
  // Deadlines come from grounded claims, never from a model's queue metadata.
  if (
    t.dueDate !== base.dueDate ||
    t.dueInstantUtc !== base.dueInstantUtc ||
    t.dueAmbiguous !== base.dueAmbiguous ||
    (t.band !== 'waiting' && t.waitingOn !== null) ||
    (t.waitingOn !== null &&
      !thread.participants.some((p) => !p.isViewer && p.name === t.waitingOn)) ||
    (t.band === 'act' && /\?\s*$/.test(s.title)) ||
    (base.nextStep.evidenceIds.length > 0 && t.band !== 'clear' && !s.evidenceIds.length) ||
    s.evidenceIds.some((id) => evidence.find((e) => e.id === id)?.location !== 'authored') ||
    new Set(t.replyOptions.map((o) => o?.id)).size !== t.replyOptions.length ||
    new Set(t.replyOptions.map((o) => o?.label?.toLowerCase())).size !== t.replyOptions.length
  )
    return null;
  return t;
}
const wallDate = (instant: string, timezone: string) => {
  try {
    const p = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(instant));
    return ['year', 'month', 'day'].map((k) => p.find((v) => v.type === k)?.value).join('-');
  } catch {
    return '';
  }
};
export function rankTriage(
  triage: Triage,
  opts: { now: string; timezone: string; unread?: boolean; followUpDue?: string | null },
): Rank {
  const now = wallDate(opts.now, opts.timezone),
    followDue =
      triage.band === 'waiting' &&
      !!opts.followUpDue &&
      Date.parse(opts.followUpDue) <= Date.parse(opts.now);
  const target = followDue
    ? now
    : (triage.dueDate ??
      (triage.dueInstantUtc ? wallDate(triage.dueInstantUtc, opts.timezone) : null));
  const delta =
    target && now
      ? Math.round((Date.parse(`${target}T00:00:00Z`) - Date.parse(`${now}T00:00:00Z`)) / 86400000)
      : null;
  const passedInstant =
    !followDue && !!triage.dueInstantUtc && Date.parse(triage.dueInstantUtc) < Date.parse(opts.now);
  const urgency: Rank['urgency'] = passedInstant
    ? 'overdue'
    : delta === null
      ? 'none'
      : delta < 0
        ? 'overdue'
        : delta === 0
          ? 'today'
          : delta <= 3
            ? 'soon'
            : 'later';
  const dueLabel =
    passedInstant && delta === 0
      ? 'Overdue today'
      : delta === null
        ? null
        : delta < 0
          ? `Overdue ${-delta}d`
          : delta === 0
            ? 'Today'
            : delta === 1
              ? 'Tomorrow'
              : new Intl.DateTimeFormat('en-US', {
                  timeZone: 'UTC',
                  ...(delta <= 6 ? { weekday: 'short' } : { month: 'short', day: 'numeric' }),
                }).format(new Date(`${target}T12:00:00Z`));
  const base = triage.band === 'act' ? 70 : triage.band === 'waiting' ? (followDue ? 32 : 15) : 0;
  return {
    urgency,
    score: Math.min(
      100,
      base +
        { overdue: 30, today: 24, soon: 16, later: 8, none: 0 }[urgency] +
        (opts.unread ? 2 : 0),
    ),
    dueLabel,
  };
}
export function diffBriefs(previous: Brief, next: Brief): BriefChange[] {
  const changes: BriefChange[] = [];
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  type Item = { text: string; state: string; evidenceIds: string[]; owner: string };
  const items = (x: Extraction): Item[] => [
    ...x.actions.map((a) => ({ ...a, text: a.title, owner: JSON.stringify(a.owner) })),
    ...x.questions.map((q) => ({ ...q, owner: JSON.stringify(q.addressedTo) })),
    ...x.commitments.map((c) => ({ ...c, owner: JSON.stringify(c.owner) })),
  ];
  const quotes = (b: Brief, ids: string[]) =>
    ids.map((id) => norm(b.evidence?.find((e) => e.id === id)?.quote ?? '')).filter(Boolean);
  const match = (
    a: { text: string; evidenceIds: string[] },
    b: { text: string; evidenceIds: string[] },
  ) =>
    norm(a.text) === norm(b.text) ||
    quotes(previous, a.evidenceIds).some((q) => quotes(next, b.evidenceIds).includes(q));
  const old = items(previous.extraction);
  for (const item of items(next.extraction)) {
    const found = old.find((o) => o.owner === item.owner && match(o, item));
    if (!found && ['open', 'pending'].includes(item.state))
      changes.push({ kind: 'new_request', text: `New request: ${task(item.text)}` });
    else if (
      found &&
      ['open', 'pending'].includes(found.state) &&
      ['completed', 'answered', 'fulfilled', 'cancelled'].includes(item.state)
    )
      changes.push({ kind: 'resolved', text: `Resolved: ${task(item.text)}` });
  }
  const oldDate = previous.triage.dueDate,
    newDate = next.triage.dueDate;
  const fmt = (s: string) =>
    new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${s}T12:00:00Z`),
    );
  if (newDate && oldDate && newDate !== oldDate)
    changes.push({
      kind: 'deadline_changed',
      text: `Deadline moved from ${fmt(oldDate)} to ${fmt(newDate)}`,
    });
  else if (newDate && !oldDate)
    changes.push({ kind: 'deadline_added', text: `Deadline added: ${fmt(newDate)}` });
  if (previous.triage.band !== next.triage.band) {
    const band = next.triage.band;
    changes.push({
      kind: band === 'act' ? 'now_needs_reply' : band === 'waiting' ? 'now_waiting' : 'now_clear',
      text:
        band === 'act'
          ? 'Now needs your attention'
          : band === 'waiting'
            ? 'Now waiting for a response'
            : 'Nothing remains to do',
    });
  }
  for (const decision of next.extraction.decisions) {
    const found = previous.extraction.decisions.find((o) => match(o, decision));
    if (!found && decision.state === 'current')
      changes.push({ kind: 'new_decision', text: `New decision: ${clean(decision.text, 120)}` });
    else if (found?.state === 'current' && decision.state === 'superseded')
      changes.push({
        kind: 'decision_superseded',
        text: `Decision superseded: ${clean(decision.text, 120)}`,
      });
  }
  return changes.slice(0, 6);
}
