import { useState } from 'react';
export default function ThemeToggle() {
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem('sole.theme') === 'dark';
    } catch {
      return false;
    }
  });
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    try {
      localStorage.setItem('sole.theme', next ? 'dark' : 'light');
    } catch {
      /* Optional visual preference. */
    }
  };
  return (
    <button type="button" className="theme-toggle" aria-pressed={dark} onClick={toggle}>
      {dark ? 'Light mode' : 'Dark mode'}
    </button>
  );
}
