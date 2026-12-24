import { useController } from './state/controller.js';
import { Queue } from './ui/queue.js';
import { ThreadView } from './ui/thread.js';
import { Dock } from './ui/dock.js';
import { Overlays } from './ui/overlays.js';
import { ToastView } from './ui/toasts.js';
export default function App() {
  const c = useController();
  const {
    w,
    d,
    mobileThread,
    setMobileThread,
    setOverlay,
    brief,
    key,
    live,
    reading,
    composer,
    rows,
    select,
    toggleDone,
    remind,
    checked,
    reminderOpen,
    setReminderOpen,
    notify,
    copyLink,
    toast,
    clearToast,
  } = c;
  return (
    <div className={`app ${mobileThread ? 'show-thread' : ''}`}>
      <a className="skip-link" href="#thread-main">
        Skip to thread
      </a>
      {!w.ready && !w.error ? (
        <aside className="queue queue-skeleton" aria-label="Loading queue">
          <h2>Threadline</h2>
          {Array.from({ length: 7 }, (_, i) => (
            <div className="skeleton" key={i} />
          ))}
        </aside>
      ) : (
        <Queue
          rows={rows}
          workspace={w}
          select={select}
          add={() => setOverlay('mail')}
          palette={() => setOverlay('palette')}
          agenda={() => setOverlay('agenda')}
          shortcuts={() => setOverlay('shortcuts')}
        />
      )}
      <main className="main" id="thread-main" tabIndex={-1} aria-label="Selected thread">
        {w.error && (
          <div className="error load-error" role="alert">
            {w.error}
            <button className="btn" onClick={w.retry}>
              Retry loading
            </button>
          </div>
        )}
        {w.loading && !brief ? (
          <div className="thread-skeleton" aria-label="Loading thread">
            {Array.from({ length: 6 }, (_, i) => (
              <div className="skeleton" key={i} />
            ))}
          </div>
        ) : (
          brief && (
            <>
              <ThreadView
                key={key}
                brief={brief}
                now={w.now(brief.thread.id)}
                state={reading.state}
                error={reading.error}
                read={() => void reading.analyze()}
                canRead={live}
                dismissed={d.dismissed[key] ?? []}
                checked={checked}
                check={(id) => {
                  d.toggleItem(key, id);
                  notify('Item updated', 'Undo', d.undo);
                }}
                back={() => setMobileThread(false)}
                addMessage={() => setOverlay('message')}
                appendExample={() => {
                  void w.appendExample().catch((e) => notify(String(e)));
                }}
                copyLink={copyLink}
              />
              <Dock
                brief={brief}
                composer={composer}
                done={!!d.done[key]}
                toggleDone={toggleDone}
                reminder={d.reminders[brief.thread.id]}
                remind={remind}
                now={w.now(brief.thread.id)}
                checked={checked}
                changes={w.changes}
                dismissChanges={w.dismissChanges}
                reminderOpen={reminderOpen}
                setReminderOpen={setReminderOpen}
              />
            </>
          )
        )}
      </main>
      <Overlays controller={c} />
      <ToastView toast={toast} clear={clearToast} />
    </div>
  );
}
