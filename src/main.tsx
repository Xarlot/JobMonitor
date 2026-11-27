/*
 * Primer's design tokens, as CSS custom properties.
 *
 * Primer 36 carried these in a JavaScript theme object that styled-components read; 38 ships plain
 * CSS and expects the application to load them. Two separate things are needed and it is not
 * obvious: `primitives.css` defines the sizes, radii, typography and font stacks, while the colours
 * live only in the per-theme files. Importing the themes alone leaves every `--base-size-*` and
 * `--text-*-size-*` undefined — the app renders in the right colours with no spacing at all.
 *
 * Only the two schemes this app actually offers are loaded. Each theme is scoped to the
 * `data-light-theme` / `data-dark-theme` value it belongs to, so importing `dark.css` while the
 * provider asks for `dark_dimmed` matches nothing and the dark mode silently renders light.
 */
import '@primer/primitives/dist/css/primitives.css';
import '@primer/primitives/dist/css/functional/themes/light.css';
import '@primer/primitives/dist/css/functional/themes/dark-dimmed.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AppThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { ConfigProvider } from './context/ConfigContext';
import { DownloadsProvider } from './context/DownloadsContext';
import { isMockMode } from './mocks/mockMode';
import { setFetchImpl } from './api/githubClient';
import { ErrorBoundary } from './components/ErrorBoundary';
import { devLog, installDevLogControls } from './lib/devLog';
import { forwardClaudeLogsToConsole } from './storage/desktopClaude';

// Clickjacking guard: GitHub Pages can't send frame-ancestors/X-Frame-Options,
// and a <meta> CSP frame-ancestors is ignored. Bust out of any framing.
if (window.self !== window.top) {
  try {
    window.top!.location.href = window.self.location.href;
  } catch {
    document.documentElement.style.display = 'none';
  }
}

async function bootstrap() {
  // Before anything else, so the console says how to turn diagnostics on and the
  // main process's own lines land there too (DevTools: F12).
  installDevLogControls();
  forwardClaudeLogsToConsole((message, detail) => devLog('desktop', message, detail));

  // In mock mode, route the GitHub client through fixtures instead of the network.
  if (isMockMode()) {
    const { mockFetch } = await import('./mocks/mockFetch');
    setFetchImpl(mockFetch);
  }

  const root = document.getElementById('root');
  if (!root) throw new Error('#root not found');

  createRoot(root).render(
    <React.StrictMode>
      <ErrorBoundary>
        <AppThemeProvider>
          <ConfigProvider>
            <AuthProvider>
              <DownloadsProvider>
                <App />
              </DownloadsProvider>
            </AuthProvider>
          </ConfigProvider>
        </AppThemeProvider>
      </ErrorBoundary>
    </React.StrictMode>,
  );
}

void bootstrap();
