import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './app.js';
import { ErrorBoundary } from './error-boundary.js';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/newsreader';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
