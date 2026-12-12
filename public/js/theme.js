// The site is night everywhere: one set of colours on every page. Loaded in <head> so they are there before
// anything is drawn. (There used to be a day/night key in the bar; it was taken out, and what a browser remembered
// of it is no longer read.)
(() => {
  document.documentElement.dataset.theme = 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', '#05061A');      // the browser's own top bar on phones
})();
