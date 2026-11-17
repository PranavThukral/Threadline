import { useState } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import type { BriefChange } from '../triage.js';
import { reminderChoices, notesFor, type Brief } from '../queue-model.js';
import { formatDate, recipientFor } from '../workflow.js';
import type { ComposerState } from '../state/composer.js';
import { Composer } from './composer.js';

export function Dock({
  brief: b,
  composer,
  done,
  toggleDone,
  reminder,
  remind,
  now,
  checked,
  changes,
  dismissChanges,
  reminderOpen,
  setReminderOpen,
}: {
  brief: Brief;
  composer: ComposerState;
  done: boolean;
  toggleDone: () => void;
  reminder?: string;
  remind: (date: string | null) => void;
  now: string;
  checked: (id: string) => boolean;
  changes: BriefChange[];
  dismissChanges: () => void;
  reminderOpen: boolean;
  setReminderOpen: (open: boolean) => void;
}) {
  const [showSignals, setShowSignals] = useState(false);
  const t = b.triage;
  const due = t.band === 'waiting' && !!reminder && reminder <= now;
  const allChecked = notesFor(b).filter((n) => n.checkable && !n.done);
  const ready = allChecked.length > 0 && allChecked.every((n) => checked(n.id));
  return (
    <footer className={`dock ${composer.isOpen ? 'is-composing' : ''}`} aria-label="Next step">
      {changes.length > 0 && (
        <div className="change-strip" role="status">
          <span>
            Updated after {b.thread.latestSender.split(' ')[0]}'s message.{' '}
            {changes.map((c) => c.text).join('. ')}
          </span>
          <button className="icon-btn" aria-label="Dismiss changes" onClick={dismissChanges}>
            <X size={15} />
          </button>
        </div>
      )}
      <div className="dock-inner col">
        <div className="knot" aria-hidden="true">
          {done ? <Check size={19} /> : <ArrowRight size={19} />}
        </div>
        <div className="dock-content">
          {composer.isOpen ? (
            <Composer
              composer={composer}
              name={
                recipientFor(b.thread)
                  .map((id) => b.thread.participants.find((p) => p.id === id)?.name)
                  .filter(Boolean)
                  .join(', ') || 'unknown recipient'
              }
            />
          ) : (
            <>
              <h2>
                {done
                  ? 'Done. It comes back if a new message arrives.'
                  : due
                    ? `Nudge ${t.waitingOn?.split(' ')[0] ?? 'the sender'} about ${b.thread.subject}`
                    : t.band === 'clear'
                      ? t.headline
                      : t.nextStep.title}
              </h2>
              {!done && (
                <p className="dock-reason">
                  {ready
                    ? 'Every ask is checked off. You can mark this thread done.'
                    : t.nextStep.reason}
                </p>
              )}
              <div className="dock-actions">
                {done ? (
                  <button className="btn primary" onClick={toggleDone}>
                    Reopen
                  </button>
                ) : (
                  <>
                    <div className="reply-options">
                      {t.replyOptions.map((option, i) => (
                        <button
                          key={option.id}
                          className={`btn ${i === 0 && t.band === 'act' ? 'primary' : ''}`}
                          onClick={() => composer.open(option)}
                          title={`${option.approach} (${i + 1})`}
                        >
                          {option.label}
                        </button>
                      ))}
                      {t.band === 'act' && (
                        <button className="text-btn" onClick={() => composer.open(null)}>
                          Write my own
                        </button>
                      )}
                    </div>
                    <div className="dock-secondary">
                      {t.band !== 'clear' && (
                        <div className="menu-anchor">
                          <button
                            className={`btn ${t.band === 'waiting' ? 'primary' : ''}`}
                            aria-expanded={reminderOpen}
                            onClick={() => setReminderOpen(!reminderOpen)}
                          >
                            {reminder ? `Reminder set for ${formatDate(reminder)}` : 'Remind me'}
                          </button>
                          {reminderOpen && (
                            <div className="popover reminder-menu">
                              <p>Remind me</p>
                              {reminderChoices(now).map((c) => (
                                <button
                                  key={c.label}
                                  onClick={() => {
                                    remind(c.date);
                                    setReminderOpen(false);
                                  }}
                                >
                                  <span>
                                    {c.label}
                                    {c.suggested && <small>Suggested</small>}
                                  </span>
                                  <time>{formatDate(c.date)}</time>
                                </button>
                              ))}
                              {reminder && (
                                <button
                                  onClick={() => {
                                    remind(null);
                                    setReminderOpen(false);
                                  }}
                                >
                                  Remove reminder
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      <button className="text-btn" onClick={toggleDone}>
                        {ready ? 'Mark thread done' : 'Done'}
                      </button>
                    </div>
                  </>
                )}
              </div>
              {!done && (
                <details
                  className="signals"
                  open={showSignals}
                  onToggle={(e) => setShowSignals(e.currentTarget.open)}
                >
                  <summary>Why this step</summary>
                  <p>{t.signals.join('. ')}</p>
                </details>
              )}
            </>
          )}
        </div>
      </div>
    </footer>
  );
}
