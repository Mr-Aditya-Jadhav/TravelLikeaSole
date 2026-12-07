import type { TravelStyle } from '../lib/planner';
const empty = {
  maxWalkingMinutesPerDay: null,
  maxContinuousWalkingMinutes: null,
  stairs: 'unknown' as const,
  stepFreeRequired: false,
  hikingDifficulty: null,
  maxHikingMinutes: null,
};
export default function AdvancedStyle({
  value,
  onChange,
}: {
  value: TravelStyle;
  onChange: (value: TravelStyle) => void;
}) {
  const mobility = value.mobility || empty;
  const number = (s: string) => (s === '' ? null : Number(s)),
    list = (s: string) =>
      s
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
  const set = (key: string, next: unknown) =>
    onChange({ ...value, mobility: { ...mobility, [key]: next } });
  return (
    <details className="advanced-style">
      <summary>Explicit comfort, food and stay requirements</summary>
      <div className="advanced-grid">
        <label>
          Maximum walking minutes per day
          <input
            type="number"
            min="1"
            max="720"
            value={mobility.maxWalkingMinutesPerDay ?? ''}
            placeholder="Unspecified"
            onChange={(e) => set('maxWalkingMinutesPerDay', number(e.target.value))}
          />
        </label>
        <label>
          Maximum continuous walking minutes
          <input
            type="number"
            min="1"
            max="720"
            value={mobility.maxContinuousWalkingMinutes ?? ''}
            placeholder="Unspecified"
            onChange={(e) => set('maxContinuousWalkingMinutes', number(e.target.value))}
          />
        </label>
        <label>
          Stairs
          <select value={mobility.stairs} onChange={(e) => set('stairs', e.target.value)}>
            <option value="unknown">Unspecified</option>
            <option value="avoid">Avoid stairs</option>
            <option value="okay">Stairs are okay</option>
          </select>
        </label>
        <label className="remember-option">
          <input
            type="checkbox"
            checked={mobility.stepFreeRequired}
            onChange={(e) => set('stepFreeRequired', e.target.checked)}
          />{' '}
          Step-free access is required
        </label>
        <label>
          Maximum hiking difficulty
          <select
            value={mobility.hikingDifficulty ?? ''}
            onChange={(e) => set('hikingDifficulty', e.target.value || null)}
          >
            <option value="">Unspecified</option>
            <option value="easy">Easy</option>
            <option value="moderate">Moderate</option>
            <option value="hard">Hard</option>
          </select>
        </label>
        <label>
          Maximum hiking minutes
          <input
            type="number"
            min="1"
            max="720"
            value={mobility.maxHikingMinutes ?? ''}
            onChange={(e) => set('maxHikingMinutes', number(e.target.value))}
          />
        </label>
        <label>
          Allergies, separated by commas
          <input
            value={value.foodSafety?.allergies.join(', ') || ''}
            onChange={(e) =>
              onChange({
                ...value,
                foodSafety: {
                  allergies: list(e.target.value),
                  exclusions: value.foodSafety?.exclusions || [],
                },
              })
            }
          />
        </label>
        <label>
          Food exclusions, separated by commas
          <input
            value={value.foodSafety?.exclusions.join(', ') || ''}
            onChange={(e) =>
              onChange({
                ...value,
                foodSafety: {
                  exclusions: list(e.target.value),
                  allergies: value.foodSafety?.allergies || [],
                },
              })
            }
          />
        </label>
        <label>
          Required stay amenities, separated by commas
          <input
            value={value.stayRequirements?.join(', ') || ''}
            placeholder="Private bathroom, workspace..."
            onChange={(e) => onChange({ ...value, stayRequirements: list(e.target.value) })}
          />
        </label>
        <label>
          Excluded experiences, separated by commas
          <input
            value={value.excludedExperiences?.join(', ') || ''}
            onChange={(e) => onChange({ ...value, excludedExperiences: list(e.target.value) })}
          />
        </label>
      </div>
      <p className="field-note">
        Unknown access and effort cannot satisfy an explicit requirement. Allergy safety and
        arbitrary food exclusions need direct venue confirmation; unverified meals stay out of
        confirmed slots.
      </p>
    </details>
  );
}
