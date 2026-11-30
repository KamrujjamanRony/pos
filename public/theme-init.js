// Paints the stored theme before first render so there is no flash. Loaded as a
// file (not inline) so the Content-Security-Policy can allow scripts from 'self' only.
try {
  var s = localStorage.getItem('biopro-pos.theme') || 'system';
  var d = s === 'dark' || (s !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', d);
} catch (e) {}
