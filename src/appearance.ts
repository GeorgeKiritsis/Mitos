// Appearance (from Scribe): the theme, an accent of one's own, and custom themes. Kept on this
// computer (localStorage), not with the project, so the app looks the same whatever is open.
import { store, stored } from "./core";
import { applyTheme, BUILT_IN, type Theme } from "./themes";

export interface Appearance {
  /** A theme id, or "system" to follow the system's light or dark setting. */
  theme: string;
  /** The themes "system" uses. */
  light: string;
  dark: string;
  /** Replaces the theme's accent colour. */
  accent: string | null;
  custom: Theme[];
}

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "system", light: "mitos-light", dark: "mitos-dark", accent: null, custom: [],
};

const KEY = "mitos.appearance";
export const appearance: Appearance = { ...DEFAULT_APPEARANCE, ...stored<Partial<Appearance>>(KEY, {}) };
/** Run whenever the look changes: the canvas redraws with the new colours. */
export const appearanceListeners: (() => void)[] = [];

export const allThemes = (): Theme[] => [...BUILT_IN, ...appearance.custom];
export const themeById = (id: string): Theme | undefined => allThemes().find((x) => x.id === id);

const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

/** The theme in use now. */
export function currentTheme(): Theme {
  const id = appearance.theme === "system" ? (systemDark.matches ? appearance.dark : appearance.light) : appearance.theme;
  return themeById(id) ?? BUILT_IN[0];
}

export function applyAppearance() {
  const theme = currentTheme();
  applyTheme(theme, appearance.accent);
  // read by the inline script in index.html, so the first paint is already light or dark
  try { localStorage.setItem("mitos.themeBase", theme.base); } catch { /* no storage */ }
  for (const fn of appearanceListeners) fn();
}

/** Change the appearance, apply it and keep it. */
export function updateAppearance(change: Partial<Appearance>) {
  Object.assign(appearance, change);
  store(KEY, appearance);
  applyAppearance();
}

systemDark.addEventListener("change", () => {
  if (appearance.theme === "system") applyAppearance();
});
