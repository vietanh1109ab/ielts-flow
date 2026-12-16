import React from 'react';
import ReactDOM from 'react-dom/client';
import '../design-system/fonts.css';
import '../design-system/tokens.css';
import '../design-system/frame-themes.css';
import { ReviewOverlayApp } from '../features/overlays/ReviewOverlayApp';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ReviewOverlayApp />
  </React.StrictMode>,
);
