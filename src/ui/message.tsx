import type { Evidence, Message as MailMessage, Thread } from '../domain.js';
import type { Note } from '../queue-model.js';
import { sourceRegions } from '../source-map.js';
import { formatTimestamp } from '../workflow.js';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { Avatar } from '../avatar.js';

export function Message({
  message: m,
  thread,
  evidence,
  notes,
  expanded,
  toggle,
  hot,
  setHot,
  navigate,
  dismissed,
  checked,
  check,
  reveal,
}: {
  message: MailMessage;
  thread: Thread;
  evidence: Evidence[];
  notes: Note[];
  expanded: boolean;
  toggle: () => void;
  hot: string | null;
  setHot: (id: string | null) => void;
  navigate: (id: string, target?: 'mark' | 'note') => void;
  dismissed: string[];
  checked: (id: string) => boolean;
  check: (id: string) => void;
  reveal: boolean;
}) {
  const sender = thread.participants.find((p) => p.id === m.senderId);
  const name = sender?.isViewer ? 'You' : (sender?.name ?? 'Unknown sender');
  const marginNotes = notes.filter((n) => n.messageId === m.id);
  const spans = evidence.filter(
    (e) =>
      e.messageId === m.id && (notes.some((n) => n.evidenceIds.includes(e.id)) || hot === e.id),
  );
  const renderPart = (start: number, end: number) => {
    const points = [
      ...new Set([
        start,
        end,
        ...spans
          .flatMap((s) => [Math.max(start, s.start), Math.min(end, s.end)])
          .filter((s) => s >= start && s <= end),
      ]),
    ].sort((a, b) => a - b);
    return points.slice(0, -1).map((a, i) => {
      const b = points[i + 1];
      const covering = spans.filter((s) => s.start <= a && s.end >= b);
      const activeNote = notes.find((n) => n.id === hot);
      const span =
        covering.find((s) => s.id === hot) ??
        covering.find((s) => activeNote?.evidenceIds.includes(s.id)) ??
        covering.sort((first, second) => first.end - first.start - (second.end - second.start))[0];
      if (!span) return m.body.slice(a, b);
      const note = notes.find((n) => n.evidenceIds.includes(span.id));
      const isHot =
        hot === span.id ||
        hot === note?.id ||
        notes.some((n) => n.id === hot && n.evidenceIds.includes(span.id));
      return (
        <mark
          key={a}
          data-source={span.id}
          tabIndex={0}
          role="button"
          aria-label={`View note for: ${m.body.slice(a, b)}`}
          className={`${note?.kind ?? ''} ${isHot ? 'is-hot' : ''}`}
          onMouseEnter={() => setHot(note?.id ?? span.id)}
          onMouseLeave={() => setHot(null)}
          onFocus={() => setHot(note?.id ?? span.id)}
          onClick={() => navigate(span.id, 'note')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              navigate(span.id, 'note');
            }
          }}
        >
          {m.body.slice(a, b)}
        </mark>
      );
    });
  };
  const regions = sourceRegions(m.body).reduce<{ start: number; end: number; kind: string }[]>(
    (all, r) => {
      const last = all.at(-1);
      if (last?.kind === r.kind) last.end = r.end;
      else all.push({ ...r });
      return all;
    },
    [],
  );
  return (
    <article
      className={`msg ${expanded ? '' : 'is-collapsed'}`}
      id={m.id}
      aria-label={`Mail from ${name}`}
    >
      <Avatar name={name} className={sender?.isViewer ? 'avatar you' : 'avatar'} />
      <div className="message-content">
        <button
          className="msg-head"
          onClick={toggle}
          aria-expanded={expanded}
          aria-controls={`body-${m.id}`}
          aria-label={`${expanded ? 'Collapse' : 'Expand'} message from ${name}`}
        >
          <span className="name">{name}</span>
          {expanded ? (
            <span className="to">{sender?.isViewer ? 'to the thread' : 'to you'}</span>
          ) : (
            <span className="excerpt">{m.body.replace(/\s+/g, ' ').slice(0, 100)}</span>
          )}
          <time dateTime={m.sentAt ?? undefined}>{formatTimestamp(m.sentAt)}</time>
          {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
        {expanded && (
          <div className="body" id={`body-${m.id}`}>
            {regions.map((r) =>
              r.kind === 'quoted' ? (
                <details key={r.start} open={reveal || undefined}>
                  <summary>Show quoted text</summary>
                  <div className="sig">{renderPart(r.start, r.end)}</div>
                </details>
              ) : (
                <span key={r.start} className={r.kind === 'signature' ? 'sig' : ''}>
                  {renderPart(r.start, r.end)}
                </span>
              ),
            )}
          </div>
        )}
      </div>
      {expanded && (
        <aside className="notes" aria-label={`Notes on ${name}'s message`}>
          {marginNotes.map((n) => {
            const done = n.done || checked(n.id);
            return (
              <div
                key={n.id}
                data-note={n.id}
                tabIndex={-1}
                className={`note ${n.kind} ${done ? 'is-done' : ''} ${hot === n.id || n.evidenceIds.includes(hot ?? '') ? 'is-hot' : ''}`}
                onMouseEnter={() => setHot(n.id)}
                onMouseLeave={() => setHot(null)}
                onFocus={() => setHot(n.id)}
              >
                {n.checkable && (
                  <button
                    className="check"
                    role="checkbox"
                    aria-checked={done}
                    disabled={n.done}
                    aria-label={`Complete ${n.text}`}
                    onClick={() => check(n.id)}
                  >
                    {done && <Check size={13} />}
                  </button>
                )}
                <button
                  className={`note-link ${n.overdue ? 'overdue' : ''}`}
                  onClick={() => navigate(n.evidenceIds[0])}
                >
                  <span className="kind">
                    {n.done
                      ? n.label
                      : dismissed.includes(n.id)
                        ? 'Dismissed'
                        : done
                          ? 'Done'
                          : n.label}
                  </span>
                  <span className="text">{n.text}</span>
                </button>
              </div>
            );
          })}
        </aside>
      )}
    </article>
  );
}
