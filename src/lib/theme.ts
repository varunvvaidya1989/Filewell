/**
 * Dashboard colour theme: "light", "dark" or "system" (follow the device), saved in localStorage.
 * THEME_SCRIPT runs inline in <head> before the first paint, so a saved dark theme never flashes
 * white (see node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md).
 * Only the signed-in app is themed: the customer-facing widget keeps the business's own branding.
 */
export const THEME_KEY = "hh-theme";
export type ThemePref = "light" | "dark" | "system";

export const THEME_SCRIPT = `(function(){try{var d=document.documentElement,m=window.matchMedia("(prefers-color-scheme: dark)");function a(){var t=localStorage.getItem("${THEME_KEY}");d.classList.toggle("dark",t==="dark"||(t!=="light"&&m.matches))}a();m.addEventListener("change",a);window.addEventListener("storage",function(e){if(e.key==="${THEME_KEY}")a()})}catch(e){}})()`;

export function readThemePref(): ThemePref {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

export function applyThemePref(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {}
  const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}
