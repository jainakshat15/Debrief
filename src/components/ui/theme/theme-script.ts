import { BRAND_COOKIE, BRAND_PRESETS, THEME_COOKIE } from "./brand-presets";

/**
 * Inline script for <head>: applies the saved theme (light/dark/system) and brand preset to <html>
 * before first paint, so there is no flash. Reads cookies (not localStorage) so the server could also
 * read the preference later without changing the storage format.
 */
export const themeScript = `(function(){try{var d=document.documentElement;function c(n){var m=document.cookie.match(new RegExp("(?:^|; )"+n+"=([^;]*)"));return m?decodeURIComponent(m[1]):null}var t=c(${JSON.stringify(THEME_COOKIE)});if(t!=="light"&&t!=="dark")t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";d.setAttribute("data-theme",t);var b=c(${JSON.stringify(BRAND_COOKIE)});if(b&&b!=="teal"&&${JSON.stringify(BRAND_PRESETS)}.indexOf(b)>-1)d.setAttribute("data-brand",b)}catch(e){}})();`;
