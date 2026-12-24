// Offscreen page: reads a file in parts with the standard Range header.
// Chrome keeps finished parts on disk. The browser adds its own sign-in,
// exactly as for a normal download. No cookie is read here.
(() => {
  const CHUNK = 4 * 1024 * 1024,
    LINES = 6,
    STALL = 30000;
  const tasks = new Map();
  const report = (m) => chrome.runtime.sendMessage(m).catch(() => null);
  const failure = (code, more) => Object.assign(Error(code), { more });
  const rest = (ms) => new Promise((r) => setTimeout(r, ms));

  async function part(file, from, to, task) {
    const stop = new AbortController();
    let timer;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), STALL);
    };
    const quit = () => stop.abort();
    task.life.signal.addEventListener("abort", quit);
    let got = 0;
    let reader;
    try {
      alive();
      const res = await fetch(file.url, {
        headers: { Range: `bytes=${from}-${to}` },
        // Only Google Drive needs the sign-in of the browser.
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: stop.signal,
      });
      const { status } = res;
      if (!res.ok)
        throw failure(
          [401, 403].includes(status) ? "ERR_ACCESS_DENIED" : file.lost,
          { status, final: [401, 403, 404, 410].includes(status) },
        );
      if (/^text\/|json/.test(res.headers.get("content-type") || ""))
        throw failure(file.lost, { reason: "not_media", final: true });
      // A server without Range sends everything. That is fine for part one.
      if (status === 200 && from)
        throw failure(file.lost, { status, final: true });
      const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(
        res.headers.get("content-range") || "",
      );
      const total = range ? Number(range[3]) : 0;
      if (
        status === 206 &&
        (!range ||
          !Number.isSafeInteger(total) ||
          Number(range[1]) !== from ||
          Number(range[2]) !== Math.min(to, total - 1) ||
          (file.size && total !== file.size))
      ) {
        await res.body?.cancel();
        throw failure(file.lost, { reason: "not_media", status, final: true });
      }
      if (!res.body)
        throw failure(file.lost, { reason: "not_media", status, final: true });
      reader = res.body.getReader();
      let list = [];
      const held = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        alive();
        got += value.length;
        task.bytes += value.length;
        list.push(value);
        if (status === 200 && got % (CHUNK * 4) < value.length) {
          held.push(new Blob(list));
          list = [];
        }
      }
      const blob = new Blob([...held, ...list]);
      const want = Math.min(to + 1, total || Infinity) - from;
      if (
        (status === 206 && blob.size !== want) ||
        (status === 200 &&
          Number(res.headers.get("content-length")) > 0 &&
          blob.size !== Number(res.headers.get("content-length")))
      )
        throw failure(file.lost, { bytes: blob.size, total: want });
      return { blob, total: total || blob.size, all: status === 200 };
    } catch (e) {
      task.bytes -= got;
      await reader?.cancel().catch(() => {});
      throw e.more ? e : failure(file.lost, { reason: "network" });
    } finally {
      clearTimeout(timer);
      stop.abort();
      task.life.signal.removeEventListener("abort", quit);
    }
  }
  async function steady(file, from, to, task) {
    for (let i = 0; ; i++) {
      if (task.life.signal.aborted) throw failure("ERR_CANCELLED", {});
      try {
        return await part(file, from, to, task);
      } catch (e) {
        if (task.life.signal.aborted) throw failure("ERR_CANCELLED", {});
        Object.assign(e.more, {
          track: file.track,
          part: Math.floor(from / CHUNK) + 1,
        });
        if (e.more.final || i === 4) throw e;
        await rest(500 * 2 ** i);
      }
    }
  }
  const isMedia = (b) =>
    String.fromCharCode(...b.slice(4, 8)) === "ftyp" ||
    (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3);

  async function run(task) {
    const { files } = task;
    // The first part tells the real size, so a missing size is no problem.
    await Promise.all(
      files.map(async (f) => {
        const first = await steady(f, 0, CHUNK - 1, task);
        const head = await first.blob.slice(0, 8).arrayBuffer();
        if (!isMedia(new Uint8Array(head)))
          throw failure(f.lost, { reason: "not_media", track: f.track });
        f.size = first.total;
        f.parts = [first.blob];
        f.count = first.all ? 1 : Math.ceil(f.size / CHUNK);
        f.done = 1;
      }),
    );
    task.known = true;
    const queue = [];
    for (let i = 1; i < Math.max(...files.map((f) => f.count)); i++)
      for (const f of files) if (i < f.count) queue.push([f, i]);
    let next = 0;
    await Promise.all(
      Array.from({ length: LINES }, async () => {
        while (next < queue.length) {
          const [f, i] = queue[next++];
          const from = i * CHUNK;
          const to = Math.min(f.size, from + CHUNK) - 1;
          f.parts[i] = (await steady(f, from, to, task)).blob;
          f.done++;
        }
      }),
    );
    return files.map((f) => {
      const blob = new Blob(f.parts, { type: "application/octet-stream" });
      if (blob.size !== f.size)
        throw failure(f.lost, { bytes: blob.size, total: f.size });
      f.parts = null;
      const url = URL.createObjectURL(blob);
      task.urls.push(url);
      return { url, size: blob.size };
    });
  }
  function begin({ task: id, files }) {
    const task = {
      life: new AbortController(),
      urls: [],
      bytes: 0,
      known: false,
      files: files.map((f) => ({
        ...f,
        done: 0,
        count: 0,
        lost: f.track === "audio" ? "ERR_AUDIO_DOWNLOAD" : "ERR_VIDEO_DOWNLOAD",
      })),
    };
    tasks.set(id, task);
    let last = 0,
      speed = 0;
    // Also keeps the worker awake while a server is slow.
    const beat = setInterval(async () => {
      const now = task.bytes;
      speed = speed ? speed * 0.7 + (now - last) * 0.3 : now - last;
      last = now;
      const total = task.known ? task.files.reduce((n, f) => n + f.size, 0) : 0;
      const r = await report({
        pieces: "progress",
        task: id,
        bytes: now,
        total,
        speed: Math.max(0, Math.round(speed)),
        tracks: task.files.map((f) => [f.done, f.count]),
      });
      // The worker was restarted and no longer knows this task.
      if (r && !r.ok) task.life.abort();
    }, 1000);
    run(task)
      .then(
        (done) => report({ pieces: "done", task: id, files: done }),
        (e) => {
          task.life.abort();
          const { final, ...more } = e.more || {};
          return report({
            pieces: "failed",
            task: id,
            code: e.more ? e.message : "ERR_FILE_WRITE",
            failure: more,
          });
        },
      )
      .finally(() => clearInterval(beat));
  }
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (!m.pieces || sender.id !== chrome.runtime.id || sender.tab)
      return false;
    if (m.pieces === "start") begin(m);
    if (["cancel", "release"].includes(m.pieces)) {
      const task = tasks.get(m.task);
      task?.life.abort();
      for (const url of task?.urls || []) URL.revokeObjectURL(url);
      tasks.delete(m.task);
    }
    reply({ ok: true });
    return false;
  });
})();
