"use strict";

/** Resolves to whether `child` exited within `timeoutMs`. */
function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      child.off("exit", onExit);
      resolve(false);
    }, timeoutMs);
    child.once("exit", onExit);
  });
}

/** Stops `child` and waits until it is gone: SIGTERM first, SIGKILL if that takes over `graceMs`. */
async function terminate(child, graceMs = 1000) {
  if (await waitForExit(child, 0)) return;
  child.kill();
  if (await waitForExit(child, graceMs)) return;
  child.kill("SIGKILL");
  await waitForExit(child, graceMs);
}

module.exports = { terminate };
