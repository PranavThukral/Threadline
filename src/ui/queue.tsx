import { Check, Plus, Search, GitCommitVertical } from 'lucide-react';
import { useState } from 'react';
import { digest, relativeTime, type QueueRow } from '../queue-model.js';
import type { Workspace } from '../state/workspace.js';
const groups = [
  ['act', 'Needs you'],
  ['waiting', 'Waiting on others'],
  ['clear', 'Nothing to do'],
  ['done', 'Done'],
] as const;
export function Queue({
  rows,
  workspace: w,
  select,
  add,
  palette,
  shortcuts,
}: {
  rows: QueueRow[];
  workspace: Workspace;
  select: (id: string) => void;
  add: () => void;
  palette: () => void;
  shortcuts: () => void;
}) {
  const [showDone, setShowDone] = useState(false);
  const visibleRows = rows.filter((r) => r.group !== 'done' || showDone);
  const focusId = visibleRows.some((r) => r.id === w.selected) ? w.selected : visibleRows[0]?.id;
  const summary = digest(rows);
  return (
    <aside className="queue" aria-label="Decision queue">
      <div className="queue-top">
        <div className="brand-row">
          <div className="brand">
            <GitCommitVertical size={23} strokeWidth={2} />
            threadline
          </div>
          <button
            className="add-mail-trigger"
            aria-label="Add mail"
            title="Add mail (N)"
            onClick={add}
            disabled={w.offline}
          >
            <Plus size={15} /> Add mail
          </button>
        </div>
        <h2 className="digest">
          {summary.title}
          <br /> <span>{summary.detail}</span>
        </h2>
        <button className="search" onClick={palette}>
          <Search size={15} />
          <span>Search or jump to...</span>
          <kbd>Ctrl K</kbd>
        </button>
      </div>
      <nav className="queue-scroll" aria-label="Threads">
        {!rows.some((r) => r.group === 'act') && (
          <div className="empty-queue">
            <p>Nothing needs you.</p>
            <button className="btn" onClick={add} disabled={w.offline}>
              Add mail
            </button>
          </div>
        )}
        {groups.map(([key, title]) => {
          const items = rows.filter((r) => r.group === key);
          if (!items.length) return null;
          return (
            <section key={key} aria-label={title}>
              <h3 className="group-head">
                {key === 'done' ? (
                  <button onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
                    {title}
                  </button>
                ) : (
                  title
                )}
                <b>{items.length}</b>
              </h3>
              {(key !== 'done' || showDone) && (
                <ul className="rows">
                  {items.map((r) => {
                    const due = r.nudge
                      ? 'Nudge now'
                      : r.group === 'waiting' &&
                          r.reminder &&
                          Number.isFinite(Date.parse(r.reminder))
                        ? `Nudge ${new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: w.bootstrap?.userTimezoneDefault ?? 'America/New_York' }).format(new Date(r.reminder))}`
                        : r.rank.dueLabel;
                    const title = r.nudge
                      ? `Nudge ${r.triage.waitingOn?.split(' ')[0] ?? 'the sender'} about ${r.subject}`
                      : r.triage.headline;
                    return (
                      <li key={r.id}>
                        <button
                          data-thread-id={r.id}
                          className={`row ${w.selected === r.id ? 'is-selected' : ''} ${r.unread ? 'unread' : ''} ${key}`}
                          tabIndex={focusId === r.id ? 0 : -1}
                          aria-current={w.selected === r.id ? 'true' : undefined}
                          aria-label={`${title}. ${r.latestSender}: ${r.subject}${due ? `. ${due}` : ''}${r.unread ? '. Unread' : ''}`}
                          onClick={() => select(r.id)}
                        >
                          <span className={`node ${r.unread ? 'filled' : ''}`} aria-hidden="true">
                            {key === 'done' && <Check size={11} />}
                          </span>
                          <span className="row-copy">
                            <span className="row-title">{title}</span>
                            <span className="row-meta">
                              <b>{r.latestSender}</b> <span>{r.subject}</span>
                            </span>
                          </span>
                          <span
                            className={`due ${r.rank.urgency === 'overdue' ? 'over' : ['today', 'soon'].includes(r.rank.urgency) ? 'today' : due ? '' : 'plain'}`}
                          >
                            {due ?? relativeTime(r.latestSentAt, w.now(r.id))}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </nav>
      <footer className="queue-footer">
        <div>
          <button onClick={shortcuts}>
            <kbd>J</kbd> <kbd>K</kbd> move <kbd>?</kbd> shortcuts
          </button>
        </div>
        <div className="scenario">
          Example mail, set on{' '}
          {new Intl.DateTimeFormat('en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            timeZone: 'America/New_York',
          }).format(new Date(w.now('example')))}
          <button onClick={w.advance}>Next day</button>
        </div>
        <p>
          {w.offline
            ? 'Offline example queue. Reconnect to add mail or use AI.'
            : 'Threadline does not send mail. Copy replies into your mail app.'}
        </p>
        {w.offline && (
          <button className="text-btn" onClick={w.retry}>
            Reconnect
          </button>
        )}
      </footer>
    </aside>
  );
}
