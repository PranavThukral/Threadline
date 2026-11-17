import { useEffect, useRef } from 'react';
import type { ComposerState } from '../state/composer.js';

export function Composer({ composer: c, name }: { composer: ComposerState; name: string }) {
  const notes = useRef<HTMLTextAreaElement>(null),
    editor = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    (c.option?.needs || !c.option ? notes.current : editor.current)?.focus();
  }, [c.option?.id]);
  useEffect(() => {
    const el = editor.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(300, Math.max(110, el.scrollHeight))}px`;
    }
  }, [c.text]);
  const canGenerate = c.live || (!!c.option && c.option.intent !== 'answer');
  return (
    <section
      className="composer"
      aria-label="Reply composer"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          if (e.target === editor.current) void c.copy();
          else void c.generate();
        }
      }}
    >
      <div className="composer-head">
        <strong>{c.option?.label ?? 'Write my own'}</strong>
        <span>Reply to {name}</span>
        <button className="text-btn" onClick={c.close}>
          Close
        </button>
      </div>
      {(c.option?.needs || !c.option) && (
        <label className="field">
          {c.option?.needs ?? 'What should it say?'}
          <textarea
            ref={notes}
            aria-label={c.option?.needs ?? 'What should it say?'}
            rows={2}
            value={c.notes}
            onChange={(e) => c.setNotes(e.target.value)}
            placeholder="Only facts you want included. One per line."
          />
          {canGenerate && !c.text && !c.error && (
            <button
              className="btn"
              disabled={c.state === 'streaming'}
              onClick={() => void c.generate()}
            >
              Draft reply
            </button>
          )}
        </label>
      )}
      {!canGenerate && (
        <p className="quiet">
          Live AI is unavailable. Write your reply below; your notes stay here for reference.
        </p>
      )}
      <label className="field draft-field">
        <span className="sr-only">Reply draft</span>
        <textarea
          ref={editor}
          className="draft"
          aria-label="Reply draft"
          value={c.text}
          onChange={(e) => c.edit(e.target.value)}
          readOnly={c.state === 'streaming'}
          placeholder="Write your reply here..."
        />
      </label>
      {c.state === 'streaming' && (
        <p className="quiet" role="status">
          Drafting
          <span className="streaming-caret" />{' '}
          <button className="text-btn" onClick={c.stop}>
            Stop
          </button>
        </p>
      )}
      {c.stale && (
        <p className="warning">Notes changed. Redraft to apply them, or edit the draft.</p>
      )}
      {c.error && (
        <p role="alert" className="error">
          {c.error}
        </p>
      )}
      <div className="composer-foot">
        <span className={c.flags.length && c.text ? 'warning' : 'quiet'}>
          {c.text
            ? c.flags.length
              ? c.flags.join(' ')
              : 'No drafting warnings'
            : 'Review the reply before copying.'}
        </span>
        <div className="actions">
          <button className="btn" onClick={c.discard}>
            Discard
          </button>
          {canGenerate && (!!c.text || !!c.error || (!c.option?.needs && !!c.option)) && (
            <button
              className="btn"
              disabled={c.state === 'streaming'}
              onClick={() => void c.generate()}
            >
              {c.error ? 'Retry draft' : 'Redraft'}
            </button>
          )}
          <button
            className="btn primary"
            disabled={!c.text.trim() || c.state === 'streaming' || c.stale}
            onClick={() => void c.copy()}
          >
            Copy reply
          </button>
        </div>
      </div>
    </section>
  );
}
