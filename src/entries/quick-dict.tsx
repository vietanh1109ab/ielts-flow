import React from 'react';
import ReactDOM from 'react-dom/client';
import '../design-system/fonts.css';
import '../design-system/tokens.css';
import { QuickDictApp } from '../features/quick-dict/QuickDictApp';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <QuickDictApp />
  </React.StrictMode>,
);
