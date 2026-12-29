// Look of the app: classic (css/app.css alone) or technical (css/theme.css on top of it).
const KEY = 'habits.design', DESIGNS = ['classic', 'technical'];
const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const theme = document.querySelector('#theme'), color = document.querySelector('meta[name=theme-color]'), classic = color.content;

/** Charts draw square bars, steps and hatching in the technical look. */
export let technical = false;

/** Turns the look on and remembers it on this device, so that the login screen has it too. */
export function setDesign(name = 'classic') {
  if (!DESIGNS.includes(name)) return;
  technical = name === 'technical';
  theme.media = technical ? 'all' : 'not all';
  color.content = technical ? '#0d151e' : classic;
  if (stored() !== name) try { localStorage.setItem(KEY, name); } catch { /* no storage: the server still remembers it */ }
}
setDesign(stored() || 'classic');
