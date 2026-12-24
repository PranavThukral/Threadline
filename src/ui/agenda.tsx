import { CalendarDays, Download } from 'lucide-react';
import { agendaFor, calendarFile, twoWeeks, type AgendaItem } from '../agenda.js';
import type { QueueRow } from '../queue-model.js';
import { Dialog } from './dialog.js';

function download(items: AgendaItem[]) {
  const url = URL.createObjectURL(
    new Blob([calendarFile(items, new Date().toISOString())], { type: 'text/calendar' }),
  );
  const link = Object.assign(document.createElement('a'), {
    href: url,
    download: 'threadline.ics',
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const clock = (instant: string, timezone: string) =>
  new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone,
  }).format(new Date(instant));

const ownMail = (id: string) => id.startsWith('mail-');

function Weeks({ items, now, timezone }: { items: AgendaItem[]; now: string; timezone: string }) {
  const calendar = twoWeeks(now, timezone);
  return (
    <div className="agenda-weeks" aria-hidden="true">
      {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((letter, i) => (
        <small key={i}>{letter}</small>
      ))}
      {calendar.days.map((date) => {
        const here = items.filter((item) => item.date === date);
        return (
          <span
            key={date}
            className={`agenda-cell ${date === calendar.today ? 'is-today' : ''} ${date < calendar.today ? 'is-past' : ''} ${here.length ? 'has-items' : ''}`}
          >
            {Number(date.slice(8))}
            <i>
              {here.map((item) => (
                <b key={`${item.kind}-${item.threadId}`} className={`dot-${item.kind}`} />
              ))}
            </i>
          </span>
        );
      })}
    </div>
  );
}

export function Agenda({
  rows,
  now,
  timezone,
  select,
  close,
}: {
  rows: QueueRow[];
  now: (id: string) => string;
  timezone: string;
  select: (id: string) => void;
  close: () => void;
}) {
  const { days, undated } = agendaFor(rows, now, timezone);
  const items = days.flatMap((day) => day.items);
  // The examples have a clock of their own; mail you added runs on the real one.
  const own = items.filter((item) => ownMail(item.threadId));
  const examples = items.filter((item) => !ownMail(item.threadId));
  const open = (id: string) => {
    close();
    select(id);
  };
  return (
    <Dialog title="What’s due" close={close} className="agenda">
      {own.length > 0 && (
        <>
          <p className="agenda-clock">Mail you added</p>
          <Weeks items={own} now={now(own[0].threadId)} timezone={timezone} />
        </>
      )}
      {(examples.length > 0 || !own.length) && (
        <>
          {own.length > 0 && <p className="agenda-clock">Example mail, on its own clock</p>}
          <Weeks items={examples} now={now('example')} timezone={timezone} />
        </>
      )}
      {!days.length && (
        <p className="agenda-empty">
          Nothing in the queue has a date. When a message sets one, or you save a reminder, it
          appears here.
        </p>
      )}
      {days.map((day) => (
        <section key={day.date} aria-label={day.label}>
          <h3 className={day.late ? 'over' : ''}>{day.label}</h3>
          <ul>
            {day.items.map((item) => (
              <li key={`${item.kind}-${item.threadId}`}>
                <button onClick={() => open(item.threadId)}>
                  <i className={`dot-${item.kind}`} aria-hidden="true" />
                  <span>
                    <strong>{item.title}</strong>
                    <small>
                      {item.from}
                      {item.instant ? `, ${clock(item.instant, timezone)}` : ''}
                      {item.unsure ? '. Confirm this date: the thread mentions more than one.' : ''}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {undated.length > 0 && (
        <section aria-label="No date given">
          <h3>No date given</h3>
          <ul>
            {undated.map((row) => (
              <li key={row.id}>
                <button onClick={() => open(row.id)}>
                  <i aria-hidden="true" />
                  <span>
                    <strong>{row.triage.headline}</strong>
                    <small>{row.latestSender}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {items.length > 0 && (
        <footer>
          <p className="quiet">
            <CalendarDays size={14} aria-hidden="true" /> {items.length} dated{' '}
            {items.length === 1 ? 'item' : 'items'}
          </p>
          <button className="btn primary" onClick={() => download(items)}>
            <Download size={15} /> Add to calendar (.ics)
          </button>
        </footer>
      )}
    </Dialog>
  );
}
