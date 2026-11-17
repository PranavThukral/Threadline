import { useState } from 'react';
import { parsePastedMail } from '../queue-model.js';
import { Dialog } from './dialog.js';

const samples = [
  {
    label: 'Scheduling',
    subject: 'A time to talk',
    senderName: 'Taylor Morgan',
    senderEmail: 'taylor@example.com',
    body: 'Hi Alex,\n\nCould you share two 45-minute windows next week for a conversation about your project? Also, do you need any accommodations?\n\nBest,\nTaylor',
  },
  {
    label: 'Invoice reminder',
    subject: 'Invoice 1042 is overdue',
    senderName: 'Maya Chen',
    senderEmail: 'maya@example.com',
    body: 'Hi Alex,\n\nInvoice 1042 was due November 10, 2026. Could you confirm the payment status and send the receipt by tomorrow?\n\nThank you,\nMaya',
  },
  {
    label: 'Newsletter',
    subject: 'This week at the studio',
    senderName: 'Studio News',
    senderEmail: 'news@example.com',
    body: 'Hello team,\n\nThe studio will be closed on Monday. Our next newsletter arrives next month. No reply is needed.\n\nEnjoy the week.',
  },
];
export function AddMail({
  close,
  submit,
  liveModel,
}: {
  close: () => void;
  liveModel: string | null;
  submit: (input: Omit<(typeof samples)[number], 'label'>) => Promise<void>;
}) {
  const [values, setValues] = useState({ subject: '', senderName: '', senderEmail: '', body: '' });
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const paste = (body: string) => {
    const parsed = parsePastedMail(body);
    setValues((s) => ({
      ...s,
      ...Object.fromEntries(Object.entries(parsed).filter(([key, v]) => key === 'body' || v)),
    }));
  };
  return (
    <Dialog title="Add mail" close={close} className="add-mail">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await submit(values);
            close();
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not add this mail.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="field">
          Paste an email
          <textarea
            data-autofocus
            required
            maxLength={10000}
            rows={7}
            value={values.body}
            onChange={(e) => setValues({ ...values, body: e.target.value })}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text');
              if (/^(?:From|Subject):/im.test(text)) {
                e.preventDefault();
                paste(text);
              }
            }}
            placeholder="Paste the message, including From and Subject headers if you have them."
          />
        </label>
        <div className="examples">
          <span>Try an example</span>
          {samples.map((s) => (
            <button
              className="btn"
              type="button"
              key={s.label}
              onClick={() => {
                const { label: _label, ...input } = s;
                setValues(input);
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="form-grid">
          <label className="field">
            Sender name
            <input
              required
              maxLength={80}
              value={values.senderName}
              onChange={(e) => setValues({ ...values, senderName: e.target.value })}
            />
          </label>
          <label className="field">
            Sender email
            <input
              type="email"
              required
              maxLength={160}
              value={values.senderEmail}
              onChange={(e) => setValues({ ...values, senderEmail: e.target.value })}
            />
          </label>
        </div>
        <label className="field">
          Subject
          <input
            required
            maxLength={160}
            value={values.subject}
            onChange={(e) => setValues({ ...values, subject: e.target.value })}
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <footer className="dialog-foot">
          <span className="quiet">
            {liveModel
              ? `Adding mail sends its text to ${liveModel} for an automatic read.`
              : 'A quick read identifies requests and dates in your message.'}
          </span>
          <button className="btn primary" disabled={busy}>
            {busy ? 'Adding...' : 'Add mail'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
export function AddMessage({
  close,
  submit,
  name,
  liveModel,
}: {
  close: () => void;
  submit: (body: string, direction: 'incoming' | 'outgoing') => Promise<void>;
  name: string;
  liveModel: string | null;
}) {
  const [body, setBody] = useState(''),
    [direction, setDirection] = useState<'incoming' | 'outgoing'>('incoming');
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  return (
    <Dialog title="Add a message" close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await submit(body, direction);
            close();
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not add this message.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="field">
          From
          <select
            aria-label="From"
            value={direction}
            onChange={(e) => setDirection(e.target.value as typeof direction)}
          >
            <option value="incoming">{name}</option>
            <option value="outgoing">You</option>
          </select>
        </label>
        <label className="field">
          Message
          <textarea
            data-autofocus
            rows={8}
            required
            maxLength={10000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <footer className="dialog-foot">
          {liveModel && (
            <span className="quiet">
              Adding a message sends the updated thread to {liveModel} for an automatic read.
            </span>
          )}
          <button className="btn primary" disabled={busy}>
            {busy ? 'Adding...' : 'Add message'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
