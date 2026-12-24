// The browser can report the worker before Chrome has run its script. Wait
// until the last imported file is there, so no test talks to an empty worker.
exports.workerOf = async (ctx) => {
  const sw =
    ctx.serviceWorkers()[0] ||
    (await ctx.waitForEvent("serviceworker", { timeout: 12000 }));
  for (const end = Date.now() + 12000; ; ) {
    const ready = await sw.evaluate(
      () =>
        !!globalThis.chrome?.webRequest && typeof collectLinks === "function",
    );
    if (ready) return sw;
    if (Date.now() > end) throw Error("The extension worker did not start");
    await new Promise((r) => setTimeout(r, 50));
  }
};
