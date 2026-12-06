import type { TripInput } from '../lib/planner';
export default function AdvancedTrip({
  value,
  onChange,
}: {
  value: TripInput;
  onChange: (value: TripInput) => void;
}) {
  const commitments = value.fixedCommitments || [];
  return (
    <details className="advanced-trip">
      <summary>Party details, fixed commitments and contingency</summary>
      <div className="advanced-grid">
        <label>
          Children included in your traveler count
          <input
            type="number"
            min="0"
            max={Math.max(0, value.travelers - 1)}
            value={value.children || 0}
            onChange={(e) => {
              const children = Number(e.target.value);
              onChange({ ...value, children, adults: value.travelers - children });
            }}
          />
        </label>
        <p>
          {value.travelers - (value.children || 0)} adults · {value.children || 0} children ·{' '}
          {value.rooms || 1} rooms. Child rates and age restrictions require direct provider
          confirmation.
        </p>
        <label>
          Planning contingency on known costs (%)
          <input
            type="number"
            min="0"
            max="30"
            value={value.contingencyPercent ?? 10}
            onChange={(e) => onChange({ ...value, contingencyPercent: Number(e.target.value) })}
          />
        </label>
      </div>
      <h4>Fixed commitments</h4>
      <p>Use destination-local times. These blocks remain locked during replanning.</p>
      {commitments.map((c, index) => (
        <div key={c.id} className="commitment-row">
          <label>
            Title
            <input
              value={c.title}
              maxLength={150}
              onChange={(e) =>
                onChange({
                  ...value,
                  fixedCommitments: commitments.map((i) =>
                    i.id === c.id ? { ...i, title: e.target.value } : i,
                  ),
                })
              }
            />
          </label>
          <label>
            Day
            <input
              type="number"
              min="1"
              max="30"
              value={c.day}
              onChange={(e) =>
                onChange({
                  ...value,
                  fixedCommitments: commitments.map((i) =>
                    i.id === c.id ? { ...i, day: Number(e.target.value) } : i,
                  ),
                })
              }
            />
          </label>
          <label>
            Start
            <input
              type="time"
              value={c.startTime}
              onChange={(e) =>
                onChange({
                  ...value,
                  fixedCommitments: commitments.map((i) =>
                    i.id === c.id ? { ...i, startTime: e.target.value } : i,
                  ),
                })
              }
            />
          </label>
          <label>
            End
            <input
              type="time"
              value={c.endTime}
              onChange={(e) =>
                onChange({
                  ...value,
                  fixedCommitments: commitments.map((i) =>
                    i.id === c.id ? { ...i, endTime: e.target.value } : i,
                  ),
                })
              }
            />
          </label>
          <button
            type="button"
            className="text-button"
            aria-label={'Remove fixed commitment ' + (index + 1)}
            onClick={() =>
              onChange({ ...value, fixedCommitments: commitments.filter((i) => i.id !== c.id) })
            }
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button button-ghost"
        onClick={() =>
          onChange({
            ...value,
            fixedCommitments: [
              ...commitments,
              { id: crypto.randomUUID(), title: '', day: 1, startTime: '10:00', endTime: '11:00' },
            ],
          })
        }
      >
        Add a fixed commitment
      </button>
    </details>
  );
}
