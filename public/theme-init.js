// Runs before the app so the page never flashes the wrong theme.
(function () {
  var saved = null;
  try { saved = localStorage.getItem('auracash:theme'); } catch (e) {}
  var theme = saved === 'light' || saved === 'dark'
    ? saved
    : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f4f4f5' : '#141414');
})();
