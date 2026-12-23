/* Runs once, when the first results arrive. */
function start() {
  // Keyboard scrolling works from the first key press only if this frame has the focus. Streamlit does not
  // let the frame take focus for itself, but the page that contains it may hand focus over.
  try { frameElement?.focus({ preventScroll: true }); } catch {}
  buildShell();
  history.replaceState({ page: 'overview', depth: 0, top: 0 }, '', '#overview');
  showPage('overview', 0);
  paintShell();
}
send('componentReady', { apiVersion: 1 });
reportHeight();
