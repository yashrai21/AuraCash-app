import { lazy, type ComponentType } from 'react';

const KEY = 'auracash:reloaded-for-update';

/**
 * After a new version is deployed, a tab that is still open asks for page files that no longer
 * exist. Reload once to pick up the new version instead of failing silently; the timestamp
 * guard stops a reload loop if the file is really missing.
 */
export function reloadForNewVersion(): boolean {
  const last = Number(sessionStorage.getItem(KEY) ?? 0);
  if (Date.now() - last < 30_000) return false;
  sessionStorage.setItem(KEY, String(Date.now()));
  window.location.reload();
  return true;
}

export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().catch((err) => {
      if (reloadForNewVersion()) return new Promise<never>(() => {}); // page is reloading
      throw err;
    }),
  );
}
