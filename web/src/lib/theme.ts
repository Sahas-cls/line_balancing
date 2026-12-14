/**
 * Light / dark / system theme. The choice is kept in this browser only; index.html applies it before the first paint
 * so the page never flashes the wrong colours.
 */
import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'light' | 'dark' | 'system';
const KEY = 'lineiq.theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function read(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

let choice: ThemeChoice = typeof window === 'undefined' ? 'system' : read();
const listeners = new Set<() => void>();

const isDark = (c: ThemeChoice) => c === 'dark' || (c === 'system' && media().matches);

function apply(animate: boolean) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add('theme-switching');
    window.setTimeout(() => root.classList.remove('theme-switching'), 400);
  }
  root.classList.toggle('dark', isDark(choice));
}

export function setTheme(next: ThemeChoice) {
  choice = next;
  try {
    if (next === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    /* private window: the choice lasts until reload */
  }
  apply(true);
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  apply(false);
  media().addEventListener('change', () => {
    if (choice !== 'system') return;
    apply(true);
    listeners.forEach((l) => l());
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The saved choice and whether the page is dark right now. */
export function useTheme() {
  const c = useSyncExternalStore(subscribe, () => choice);
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.classList.contains('dark'));
  return { choice: c, dark, setTheme };
}
