import type { Controller } from '../state/controller.js';
import { AddMail, AddMessage } from './add-mail.js';
import { Palette } from './palette.js';
import { Agenda } from './agenda.js';
import { Dialog } from './dialog.js';
export function Overlays({ controller: c }: { controller: Controller }) {
  const { overlay, setOverlay, brief, w, setMobileThread, rows, commands, select, live } = c;
  return (
    <>
      {overlay === 'mail' && (
        <AddMail
          liveModel={live ? (w.bootstrap?.modelSnapshot ?? 'the configured AI provider') : null}
          close={() => setOverlay(null)}
          submit={async (input) => {
            await w.addMail(input);
            setMobileThread(true);
          }}
        />
      )}
      {overlay === 'message' && brief && (
        <AddMessage
          liveModel={live ? (w.bootstrap?.modelSnapshot ?? 'the configured AI provider') : null}
          close={() => setOverlay(null)}
          submit={w.append}
          name={brief.thread.participants.find((p) => !p.isViewer)?.name ?? 'The sender'}
        />
      )}
      {overlay === 'palette' && (
        <Palette
          close={() => setOverlay(null)}
          rows={rows}
          commands={commands.filter((command) => {
            if (command.label === 'Add mail') return !w.offline;
            if (command.label === 'Read again with AI')
              return live && c.reading.state !== 'running';
            if (command.label === 'Remind me')
              return brief && brief.triage.band !== 'clear' && !c.d.done[c.key];
            return true;
          })}
          select={select}
        />
      )}
      {overlay === 'agenda' && (
        <Agenda
          rows={rows}
          now={w.now}
          timezone={c.timezone}
          select={select}
          close={() => setOverlay(null)}
        />
      )}
      {overlay === 'shortcuts' && (
        <Dialog title="Keyboard shortcuts" close={() => setOverlay(null)}>
          <dl className="shortcuts">
            {[
              ['J / K or arrows', 'Move between threads'],
              ['N', 'Add mail'],
              ['D', 'See what’s due'],
              ['R or 1 / 2 / 3', 'Choose a reply'],
              ['E', 'Done or reopen'],
              ['U', 'Undo the last local change'],
              ['Ctrl / Cmd K or /', 'Search and commands'],
              ['Ctrl / Cmd Enter', 'Draft, or copy from the reply editor'],
              ['Escape', 'Close the current view'],
            ].map(([key, text]) => (
              <div key={key}>
                <dt>
                  <kbd>{key}</kbd>
                </dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </Dialog>
      )}
      {overlay === 'diagnostics' && (
        <Dialog title="Diagnostics" close={() => setOverlay(null)}>
          <p>
            {w.offline ? 'Offline bundle' : 'Connected API'}. Live AI{' '}
            {live ? 'enabled' : 'unavailable'}.
          </p>
          <p className="quiet">{w.bootstrap?.disabledReason}</p>
          <ul>
            {w.metrics.map((m, i) => (
              <li key={i}>
                {m.operation}: {Math.round(m.durationMs)} ms
              </li>
            ))}
          </ul>
          <p className="quiet">
            Only operation timings are recorded here. Mail and drafts stay out of diagnostics.
          </p>
        </Dialog>
      )}
    </>
  );
}
