import { useState } from 'react';
import type { Trip } from '../lib/planner';
export default function KnowBefore({ trip }: { trip: Trip }) {
  const [kind, setKind] = useState<'event' | 'advisory' | 'news'>('event');
  const entries = trip.research?.knowBefore || [];
  return (
    <section className="know-before" aria-labelledby="know-before-heading">
      <div className="section-heading">
        <div>
          <span className="eyebrow">SOURCED DESTINATION UPDATES</span>
          <h2 id="know-before-heading">Know before you go</h2>
        </div>
      </div>
      <p>
        News and organization-only discoveries. A post date is not an event date. Social discoveries
        are not used for dated slots without a matching non-social source.
      </p>
      <div className="segmented" role="group" aria-label="Update category">
        {(['event', 'advisory', 'news'] as const).map((k) => (
          <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
            {k === 'event' ? 'Upcoming events' : k === 'advisory' ? 'Advisories' : 'Latest news'}
          </button>
        ))}
      </div>
      {!entries.filter((i) => i.kind === kind).length ? (
        <p role="status">
          No sourced{' '}
          {kind === 'event'
            ? 'event discoveries'
            : kind === 'advisory'
              ? 'advisories'
              : 'news items'}{' '}
          available yet. Missing coverage does not establish that there are none.
        </p>
      ) : (
        <div className="know-grid">
          {entries
            .filter((i) => i.kind === kind)
            .map((item) => (
              <article key={item.id} className="know-card">
                <p className="eyebrow">
                  {item.sourceType === 'social'
                    ? item.verification === 'corroborated'
                      ? 'Social discovery · corroborated elsewhere'
                      : 'Social · discovered, not verified'
                    : 'News · source-reported'}
                </p>
                <h3>{item.title}</h3>
                <p>{item.summary}</p>
                {item.eventDate && (
                  <p>
                    Event: {item.eventDate}
                    {item.eventTime ? ' at ' + item.eventTime : ' · time unknown'}
                  </p>
                )}
                {item.priceText && <p>Reported price: {item.priceText}</p>}
                <p>
                  <small>
                    {item.postDate
                      ? 'Posted: ' + new Date(item.postDate).toLocaleDateString()
                      : 'Post date unknown'}{' '}
                    · Retrieved {new Date(item.retrievedAt).toLocaleString()}
                  </small>
                </p>
                {item.originalText && (
                  <details>
                    <summary>
                      Original source text {item.language ? '(' + item.language + ')' : ''}
                    </summary>
                    <p lang={item.language || undefined}>{item.originalText}</p>
                  </details>
                )}
                <a href={item.sourceUrl} target="_blank" rel="noreferrer">
                  Inspect original source ↗
                </a>
                {item.corroboratingUrls.map((url) => (
                  <p key={url}>
                    <a href={url} target="_blank" rel="noreferrer">
                      Non-social corroboration ↗
                    </a>
                  </p>
                ))}
              </article>
            ))}
        </div>
      )}
    </section>
  );
}
