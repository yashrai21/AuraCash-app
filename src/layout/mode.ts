import { useCallback, useSyncExternalStore } from 'react';
import type { Mode } from '../lib/types';

// Remembers which side of the account (borrow / lend / cash) the user last worked in. UI preference only.
const KEY = 'auracash.mode';
const listeners = new Set<() => void>();
const read = (): Mode => {
  const v = localStorage.getItem(KEY);
  return v === 'lend' || v === 'cash' ? v : 'borrow';
};

export function useLastMode(): [Mode, (m: Mode) => void] {
  const mode = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, read, () => 'borrow' as Mode);
  const set = useCallback((m: Mode) => {
    localStorage.setItem(KEY, m);
    listeners.forEach((l) => l());
  }, []);
  return [mode, set];
}

export const modeFromPath = (path: string): Mode | null =>
  path.startsWith('/app/lend') ? 'lend' : path.startsWith('/app/borrow') ? 'borrow' : path.startsWith('/app/cash') ? 'cash' : null;
