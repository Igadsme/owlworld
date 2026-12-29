import './strictCsp';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import { App } from './App';
import './styles.css';

if (__TEST_HOOKS__) void import('./testing/hooks').then((hooks) => hooks.install());

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
