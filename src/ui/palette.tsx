import { useState } from 'react';
import type { QueueRow } from '../queue-model.js';
import { Dialog } from './dialog.js';
export type Command = { label: string; action: () => void };
export function Palette({
  rows,
  commands,
  select,
  close,
}: {
  rows: QueueRow[];
  commands: Command[];
  select: (id: string) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState(''),
    [index, setIndex] = useState(0);
  const q = query.toLowerCase().trim();
  const options = [
    ...rows
      .filter((r) =>
        `${r.triage.headline} ${r.latestSender} ${r.subject} ${r.preview}`
          .toLowerCase()
          .includes(q),
      )
      .map((r) => ({
        label: r.triage.headline,
        detail: `${r.latestSender}: ${r.subject}`,
        action: () => select(r.id),
      })),
    ...commands
      .filter((c) => c.label.toLowerCase().includes(q))
      .map((c) => ({ ...c, detail: 'Command' })),
  ];
  return (
    <Dialog title="Search or jump to" close={close} className="palette">
      <input
        data-autofocus
        aria-label="Search threads and commands"
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-results"
        aria-activedescendant={options[index] ? `palette-${index}` : undefined}
        value={query}
        placeholder="A person, a decision, or a command..."
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault();
            setIndex(
              (i) =>
                (i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) %
                Math.max(1, options.length),
            );
          }
          if (e.key === 'Enter' && options[index]) {
            e.preventDefault();
            close();
            options[index].action();
          }
        }}
      />
      <ul role="listbox" id="palette-results" aria-label="Threads and commands">
        {options.map((o, i) => (
          <li
            key={`${o.label}-${i}`}
            id={`palette-${i}`}
            role="option"
            aria-selected={i === index}
            onMouseEnter={() => setIndex(i)}
            onClick={() => {
              close();
              o.action();
            }}
          >
            <span>{o.label}</span>
            <small>{o.detail}</small>
          </li>
        ))}
      </ul>
      {!options.length && <p>No results. Try a person, subject, or “Add mail”.</p>}
    </Dialog>
  );
}
