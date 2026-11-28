import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { AppState, Platform } from 'react-native';

/**
 * Over-the-air updates applied sooner.
 *
 * By default expo-updates downloads a new update on launch and only runs it on
 * the *next* cold start, so a change could take two full restarts to appear.
 * Here the app also checks when it comes back to the foreground, and:
 *  - if the new update is ready while the launch screen is still up, it
 *    restarts right away (nobody notices);
 *  - otherwise it restarts when the app returns after at least 5 minutes in
 *    the background. A quick trip to another app (e.g. to copy a meeting link
 *    while editing) never restarts it, so nothing being typed is lost.
 */
const LAUNCH_WINDOW_MS = 4000;
const AWAY_BEFORE_RELOAD_MS = 5 * 60_000;
const startedAt = Date.now();
let pendingReload = false;
let checking = false;
let backgroundAt = 0;

async function checkAndFetch() {
  if (checking) return;
  checking = true;
  try {
    const { isAvailable } = await Updates.checkForUpdateAsync();
    if (!isAvailable) return;
    const { isNew } = await Updates.fetchUpdateAsync();
    if (!isNew) return;
    if (Date.now() - startedAt < LAUNCH_WINDOW_MS) await Updates.reloadAsync();
    else pendingReload = true;
  } catch {
    // Offline or server hiccup: the next check will try again.
  } finally {
    checking = false;
  }
}

export function startUpdateWatcher() {
  if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) return () => {};
  void checkAndFetch();
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'background') { backgroundAt = Date.now(); return; }
    if (state !== 'active') return;
    const away = backgroundAt ? Date.now() - backgroundAt : 0;
    if (pendingReload && away >= AWAY_BEFORE_RELOAD_MS) { void Updates.reloadAsync().catch(() => {}); return; }
    void checkAndFetch();
  });
  return () => sub.remove();
}

/** "Versión 1.0.0 · actualización 28 nov 2026, 21:40" for the footer of Más. */
export function versionLabel() {
  const version = Constants.expoConfig?.version ?? '';
  const created = Updates.isEnabled && !Updates.isEmbeddedLaunch ? Updates.createdAt : null;
  if (!created) return `Versión ${version}`;
  const when = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(created).replace('.', '');
  return `Versión ${version} · actualización ${when}`;
}
