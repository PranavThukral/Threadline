import { useState } from 'react';
import {
  ArrowLeft,
  Mail,
  CircleCheck,
  CalendarDays,
  Clock,
  MessagesSquare,
  ChevronsDownUp,
  ChevronsUpDown,
  MoreHorizontal,
  RefreshCcw,
  Sparkles,
} from 'lucide-react';
import type { Brief, Note } from '../queue-model.js';
import { notesFor, relativeTime } from '../queue-model.js';
import { deadlineOverdue } from '../workflow.js';
import { Message } from './message.js';

export function ThreadView({
  brief: b,
  now,
  state,
  error,
  read,
  canRead,
  dismissed,
  checked,
  check,
  back,
  addMessage,
  appendExample,
  copyLink,
}: {
  brief: Brief;
  now: string;
  state: string;
  error?: string;
  read: () => void;
  canRead: boolean;
  dismissed: string[];
  checked: (id: string) => boolean;
  check: (id: string) => void;
  back: () => void;
  addMessage: () => void;
  appendExample: () => void;
  copyLink: () => void;
}) {
  const notes = notesFor(b).map((n): Note => {
    const d = b.extraction.deadlines.find((d) => d.id === n.id);
    const message = b.thread.messages.find((m) => m.id === n.messageId);
    return d && deadlineOverdue(d, now, message?.timezone ?? null)
      ? { ...n, overdue: true, label: 'Overdue' }
      : n;
  });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const messages = b.thread.messages;
  const isExpanded = (id: string) =>
    expanded[id] ??
    (id === messages.at(-1)?.id || notes.some((n) => n.messageId === id && n.checkable && !n.done));
  const allOpen = messages.every((m) => isExpanded(m.id));
  const [hot, setHot] = useState<string | null>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const navigate = (id: string, target: 'mark' | 'note' = 'mark') => {
    const e = b.evidence.find((e) => e.id === id);
    if (!e) return;
    const note = notes.find((n) => n.evidenceIds.includes(id));
    setExpanded((s) => ({
      ...s,
      [e.messageId]: true,
      ...(target === 'note' && note ? { [note.messageId]: true } : {}),
    }));
    setReveal(e.messageId);
    setHot(target === 'note' && note ? note.id : id);
    requestAnimationFrame(() => {
      const el =
        target === 'note' && note
          ? Array.from(document.querySelectorAll<HTMLElement>('[data-note]')).find(
              (el) => el.dataset.note === note.id,
            )
          : Array.from(document.querySelectorAll<HTMLElement>('[data-source]')).find(
              (el) => el.dataset.source === e.id,
            );
      el?.scrollIntoView({
        block: 'center',
        behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
      el?.focus({ preventScroll: true });
    });
  };
  const cite = (ids: string[]) =>
    ids.map((id) => {
      const e = b.evidence.find((e) => e.id === id);
      if (!e) return null;
      const name =
        b.thread.participants.find(
          (p) => p.id === b.thread.messages.find((m) => m.id === e.messageId)?.senderId,
        )?.name ?? 'Unknown sender';
      return (
        <button
          key={id}
          className="cite"
          aria-label={`View source ${id}`}
          title={`${name}: “${e.quote}”`}
          onClick={() => navigate(id)}
        >
          [{b.evidence.indexOf(e) + 1}]
        </button>
      );
    });
  const warnings = [
    ...(b.extraction.coverage.mode === 'partial'
      ? [`Read ${b.extraction.coverage.included.length} of ${b.thread.messages.length} messages.`]
      : []),
    ...b.extraction.warnings.filter(
      (s) => !/pattern-based overview|^Quick read based on patterns/i.test(s),
    ),
  ];
  const pill =
    state === 'running'
      ? 'Reading...'
      : state === 'failed'
        ? 'AI read failed'
        : b.extraction.source !== 'live' && b.extraction.validationStatus === 'degraded'
          ? 'Quick read'
          : b.extraction.source === 'live'
            ? `AI read, ${relativeTime(b.extraction.createdAt, new Date().toISOString())}`
            : 'Reviewed example';
  return (
    <div className="thread-scroll">
      <div className="col">
        <header className="thread-head">
          <div className="thread-toolbar">
            <button className="mobile-back btn" onClick={back}>
              <ArrowLeft size={16} />
              Queue
            </button>
            <span className="message-count">
              <Mail size={16} /> {messages.length} {messages.length === 1 ? 'message' : 'messages'}
            </span>
            <div className="head-tools">
              <span className={`read-state ${state === 'running' ? 'reading' : ''}`} role="status">
                <Sparkles size={13} />
                {pill}
              </span>
              {messages.length > 1 && (
                <button
                  className="icon-btn"
                  title={allOpen ? 'Collapse older messages' : 'Expand all messages'}
                  aria-label={allOpen ? 'Collapse older messages' : 'Expand all messages'}
                  onClick={() =>
                    setExpanded(
                      Object.fromEntries(
                        messages.map((m, i) => [m.id, !allOpen || i === messages.length - 1]),
                      ),
                    )
                  }
                >
                  {allOpen ? <ChevronsDownUp size={17} /> : <ChevronsUpDown size={17} />}
                </button>
              )}
              <button
                className="icon-btn"
                aria-label="Read again with AI"
                title={canRead ? 'Read again with AI' : 'Live AI is unavailable'}
                disabled={!canRead || state === 'running'}
                onClick={read}
              >
                <RefreshCcw size={17} />
              </button>
              <div className="menu-anchor">
                <button
                  className="icon-btn"
                  aria-label="Thread options"
                  aria-expanded={menu}
                  onClick={() => setMenu(!menu)}
                >
                  <MoreHorizontal size={19} />
                </button>
                {menu && (
                  <div className="popover">
                    <button
                      onClick={() => {
                        copyLink();
                        setMenu(false);
                      }}
                    >
                      Copy link
                    </button>
                    {b.thread.id.startsWith('mail-') && (
                      <button
                        onClick={() => {
                          addMessage();
                          setMenu(false);
                        }}
                      >
                        Add a message to this thread
                      </button>
                    )}
                    {b.thread.id === 'waiting-on-reply' && b.thread.messages.length === 1 && (
                      <button
                        onClick={() => {
                          appendExample();
                          setMenu(false);
                        }}
                      >
                        Add Maya's reply
                      </button>
                    )}
                    <button
                      disabled={!canRead || state === 'running'}
                      onClick={() => {
                        read();
                        setMenu(false);
                      }}
                    >
                      Read again with AI
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
          <h1>{b.thread.subject}</h1>
          <p className="gist">
            {b.extraction.summary[0]?.text}
            {cite(b.extraction.summary[0]?.evidenceIds ?? [])}
          </p>
          {b.extraction.summary.length > 1 && (
            <details className="more-context">
              <summary>More context</summary>
              {b.extraction.summary.slice(1).map((s, i) => (
                <p key={i}>
                  {s.text}
                  {cite(s.evidenceIds)}
                </p>
              ))}
            </details>
          )}
          <div className="tally">
            {(
              [
                ['ask', 'asks for you'],
                ['date', 'dates'],
                ['them', 'on others'],
                ['decision', 'decisions'],
              ] as const
            ).map(([kind, label]) => {
              const items = notes.filter((n) => n.kind === kind && !n.done && !checked(n.id));
              if (!items.length) return null;
              return (
                <button
                  className="chip"
                  key={kind}
                  onClick={() => navigate(items[0].evidenceIds[0], 'note')}
                >
                  {kind === 'ask' ? (
                    <CircleCheck className="ask" size={15} />
                  ) : kind === 'date' ? (
                    <CalendarDays size={15} />
                  ) : kind === 'them' ? (
                    <Clock size={15} />
                  ) : (
                    <MessagesSquare size={15} />
                  )}
                  {items.length}{' '}
                  {items.length === 1
                    ? { ask: 'ask for you', date: 'date', them: 'on others', decision: 'decision' }[
                        kind
                      ]
                    : label}
                </button>
              );
            })}
          </div>
          {warnings.length > 0 && <div className="heads-up">{warnings.join(' ')}</div>}
          {error && (
            <div role="alert" className="error">
              {error}{' '}
              <button className="btn" disabled={!canRead} onClick={read}>
                Retry
              </button>
            </div>
          )}
        </header>
        <div className="line">
          {messages.map((m) => {
            return (
              <Message
                key={m.id}
                message={m}
                thread={b.thread}
                evidence={b.evidence}
                notes={notes}
                expanded={isExpanded(m.id)}
                toggle={() => setExpanded({ ...expanded, [m.id]: !isExpanded(m.id) })}
                hot={hot}
                setHot={setHot}
                navigate={navigate}
                dismissed={dismissed}
                checked={checked}
                check={check}
                reveal={reveal === m.id}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
