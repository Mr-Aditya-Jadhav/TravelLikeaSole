import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import './readability.css';
import './research.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

import './tokens.css';
try {
  document.documentElement.dataset.theme =
    localStorage.getItem('sole.theme') === 'dark' ? 'dark' : 'light';
} catch {}
