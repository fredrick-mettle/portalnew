import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import App from './App.jsx';
import { applyTheme, usePrefs } from './ui/usePrefs.js';

function ThemeWatcher() {
  const prefs = usePrefs();
  applyTheme(prefs.theme);
  return null;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeWatcher />
      <App />
    </BrowserRouter>
  </StrictMode>,
);
