// For tests that run a page script against a fake page in this process. The
// script's timers go on after the test. If one fires when the fake page is gone,
// Deno reports an uncaught error and the whole test file fails.
// Call trackTimers() before the script runs, and the function it returns before
// the fake page is taken away: it stops every timer started in between.
// Set sanitizeOps on the test too: then a timer left behind fails it every time.
export function trackTimers() {
  const saved = {
    setTimeout: globalThis.setTimeout,
    setInterval: globalThis.setInterval,
  };
  const ids = new Set();
  for (const name of Object.keys(saved)) {
    globalThis[name] = (...args) => {
      const id = saved[name](...args);
      ids.add(id);
      return id;
    };
  }
  return function stopTimers() {
    Object.assign(globalThis, saved);
    for (const id of ids) clearTimeout(id);
    ids.clear();
  };
}
