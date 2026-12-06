import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { TravelStyle } from '../lib/planner';
import type { SavedProfile } from '../lib/research';
export default function ProfileManager({
  style,
  onChange,
  onClear,
}: {
  style: TravelStyle;
  onChange: (profile: SavedProfile, recovered: boolean) => void;
  onClear: () => void;
}) {
  const [profile, setProfile] = useState<SavedProfile | null>(null),
    [name, setName] = useState(''),
    [email, setEmail] = useState('');
  const [challenge, setChallenge] = useState(''),
    [code, setCode] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  const [consent, setConsent] = useState(false),
    [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    let active = true;
    void api
      .profile()
      .then((p) => {
        if (active) {
          setProfile(p);
          setName(p.name || '');
          setEmail(p.email || '');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const saved = (p: SavedProfile, recovered = false) => {
    setProfile(p);
    setName(p.name || '');
    setEmail(p.email || '');
    onChange(p, recovered);
  };
  return (
    <section className="profile-manager" aria-labelledby="email-profile-title">
      <h3 id="email-profile-title">Save or retrieve your travel style</h3>
      <p>
        No password or account. Saving is optional. Email ownership is checked with a one-time code.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const current = profile || (await api.profile());
            saved(
              await api.saveProfile({
                name: name.trim() || null,
                preferences: style,
                consent: true,
                version: current.version,
              }),
            );
            setMessage('Your travel style is saved. Your email is optional.');
          });
        }}
      >
        <label>
          Optional name
          <input
            value={name}
            maxLength={100}
            autoComplete="given-name"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="remember-option">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>Save my name and current preferences on the server so I can reuse them.</span>
        </label>
        <button className="button button-primary" type="submit" disabled={busy || !consent}>
          Save my preferences
        </button>
      </form>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const result = await api.requestEmail(email, 'recover');
            setChallenge(result.challengeId);
            setMessage(result.message);
          });
        }}
      >
        <label>
          Email address
          <input
            type="email"
            value={email}
            maxLength={254}
            required
            autoComplete="email"
            onChange={(e) => {
              setEmail(e.target.value);
              setChallenge('');
              setCode('');
            }}
          />
        </label>
        <p>
          Retrieving a profile switches this browser to that profile and its saved trips. Current
          browser trips are not automatically merged.
        </p>
        <div className="profile-actions">
          <button className="button button-ghost" type="submit" disabled={busy}>
            Retrieve saved profile
          </button>
          <button
            className="button button-ghost"
            type="button"
            disabled={busy || !profile?.preferences || !email.trim()}
            onClick={() =>
              void run(async () => {
                const result = await api.requestEmail(email, 'link');
                setChallenge(result.challengeId);
                setMessage(result.message);
              })
            }
          >
            Link this email
          </button>
        </div>
      </form>
      {challenge && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              saved(await api.confirmEmail(email, challenge, code), true);
              setChallenge('');
              setCode('');
              setMessage('Your saved profile is attached to this browser.');
            });
          }}
        >
          <label>
            Six-digit code
            <input
              value={code}
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <button className="button button-primary" disabled={busy || code.length !== 6}>
            Use code
          </button>
          <p>The code expires in 10 minutes and permits five attempts.</p>
        </form>
      )}
      <div className="delete-data">
        <h3>Delete my data</h3>
        <p>
          Delete this profile, its email, preferences and all its trips. Other browsers using this
          profile will lose access.
        </p>
        <label>
          <input
            type="checkbox"
            checked={confirmDelete}
            onChange={(e) => setConfirmDelete(e.target.checked)}
          />{' '}
          I want to permanently delete my data.
        </label>
        <button
          type="button"
          className="button button-ghost"
          disabled={busy || !confirmDelete}
          onClick={() =>
            void run(async () => {
              await api.deleteMyData();
              setProfile(null);
              setName('');
              setEmail('');
              setChallenge('');
              setCode('');
              setConsent(false);
              setConfirmDelete(false);
              onClear();
              setMessage('Your profile and trips have been deleted.');
            })
          }
        >
          Delete my data
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <p>
        <a href="/privacy" target="_blank" rel="noreferrer">
          Privacy draft
        </a>{' '}
        ·{' '}
        <a href="/terms" target="_blank" rel="noreferrer">
          Terms draft
        </a>
      </p>
    </section>
  );
}
