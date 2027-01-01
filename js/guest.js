// A public dashboard (public.html) uses the same code as the app, but only shows: no login, no saving and nothing kept in the browser.
export const GUEST = document.documentElement.hasAttribute('data-guest');
/** The secret part of the link. */
export const KEY = new URLSearchParams(location.search).get('d') || '';
