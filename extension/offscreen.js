const rt = chrome.runtime;
let current,
  summary = { state: "idle" };
async function bridge(rec, data = {}) {
  const response = await rt.sendMessage({ rec, ...data });
  if (!response || response.error)
    throw Error(response?.error || "Mất kết nối với service worker");
  return response.value;
}
function deadline(p, ms) {
  let timer;
  return Promise.race([
    p,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(Error("Quá thời gian chờ thiết bị hoặc tệp")),
        ms,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}
async function inspect(url) {
  const v = document.createElement("video");
  v.muted = true;
  v.src = url;
  let tracks = [];
  try {
    await deadline(v.play(), 10000);
    tracks = v.captureStream().getTracks();
    if (!tracks.some((t) => t.kind === "audio") || !v.videoWidth)
      throw Error("WebM thiếu hình hoặc track âm thanh");
    return [v.videoWidth, v.videoHeight];
  } finally {
    v.pause();
    tracks.forEach((t) => t.stop());
    v.removeAttribute("src");
    v.load();
  }
}
function snapshot() {
  return {
    ...summary,
    elapsed:
      summary.elapsed ?? (summary.start ? Date.now() - summary.start : 0),
  };
}
function requestEnd(s, error, cancel = false) {
  if (current !== s || !["starting", "recording"].includes(summary.state))
    return;
  summary.elapsed = snapshot().elapsed;
  summary.state = "stopping";
  summary.error = error;
  s.cancel = cancel;
  if (s.stop) {
    s.timer = setTimeout(() => {
      s.cancel = true;
      summary.error = "Không nhận được dữ liệu cuối";
      finalize(s);
    }, 8000);
    s.stop();
  } else if (s.port || s.waiting || s.timedOut) finalize(s);
}
function dispose(s) {
  s.stream?.getTracks().forEach((t) => t.stop());
  s.port?.disconnect();
}
async function finalize(s) {
  if (s.finished || current !== s) return;
  s.finished = true;
  if (summary.audio) summary.audio = "Đã dừng thu";
  clearTimeout(s.timer);
  dispose(s);
  try {
    await bridge("release", { token: s.token });
    await s.queue;
    if (s.diskError) throw s.diskError;
    if (s.cancel || !summary.bytes) {
      await s.writer?.abort();
      summary.state = s.cancel && !summary.error ? "cancelled" : "error";
      summary.error ||= s.cancel ? "" : "Chưa có dữ liệu, hãy ghi lâu hơn.";
      return;
    }
    await s.writer.close();
    const file = await s.handle.getFile();
    summary.bytes = file.size;
    s.url = URL.createObjectURL(file);
    summary.output = await inspect(s.url);
    summary.audio = "Đã kiểm tra track WebM";
    summary.state = "saving";
    const id = await bridge("save", { url: s.url });
    let result;
    do {
      await new Promise((resolve) => setTimeout(resolve, 500));
      result = await bridge("progress", { id });
    } while (result === "in_progress");
    if (result !== "complete")
      throw Error("Không lưu được WebM. Kiểm tra dung lượng và mục Tải xuống.");
    summary.state = summary.error ? "partial" : "saved";
  } catch (e) {
    summary.error = e.message;
    summary.state = "error";
    await s.writer?.abort().catch(() => {});
  } finally {
    if (s.url) URL.revokeObjectURL(s.url);
    await s.dir?.removeEntry("capture.webm").catch(() => {});
    current = null;
  }
}
function sinkFor(s) {
  return {
    ready(info) {
      if (s.finished || current !== s || summary.state !== "starting") return;
      clearTimeout(s.timer);
      Object.assign(summary, info, {
        state: "recording",
        start: Date.now(),
        audio: "Đang thu • 1 track",
      });
    },
    rate(rate) {
      if (!s.finished) summary.rate = rate;
    },
    write(blob) {
      if (s.cancel || s.finished || s.diskError) return;
      if ((s.pending += blob.size) > 33554432) {
        requestEnd(s, "Bộ đệm đầy", true);
        return;
      }
      s.queue = s.queue
        .then(async () => {
          if (s.diskError) return;
          await s.writer.write(blob);
          summary.bytes += blob.size;
          s.pending -= blob.size;
        })
        .catch((e) => {
          s.diskError = Error(
            "Không ghi được đĩa, kiểm tra dung lượng. " + e.message,
          );
          requestEnd(s, s.diskError.message, true);
        });
    },
    fail(reason) {
      requestEnd(s, reason);
    },
    done() {
      finalize(s);
    },
  };
}
rt.onConnect.addListener((p) => {
  const s = current;
  if (
    p.name !== "record-element" ||
    !s ||
    s.options.mode !== "element" ||
    p.sender?.documentId !== s.options.doc ||
    p.sender?.tab?.id !== s.id ||
    s.port
  )
    return;
  s.port = p;
  const sink = sinkFor(s);
  p.onDisconnect.addListener(() => {
    if (!s.finished) {
      requestEnd(s, "Đã mất phần tử video");
      finalize(s);
    }
  });
  p.onMessage.addListener((m) => {
    if (s.finished) return;
    if (m.info) {
      s.stop = () => {
        try {
          p.postMessage({ stop: true });
        } catch {
          finalize(s);
        }
      };
      sink.ready(m.info);
    } else if (m.chunk)
      sink.write(
        new Blob([Uint8Array.from(atob(m.chunk), (c) => c.charCodeAt(0))]),
      );
    else if (m.rate) sink.rate(m.rate);
    else if (m.error) sink.fail(m.error);
    else if (m.done) sink.done();
  });
  p.postMessage({ options: s.options });
});
async function begin(s) {
  try {
    const { options: o, id, token } = s;
    const { quota, usage } = await navigator.storage.estimate();
    if (quota - usage < 32 * 1024 * 1024)
      throw Error("Thiếu dung lượng lưu tạm");
    s.dir = await navigator.storage.getDirectory();
    s.handle = await s.dir.getFileHandle("capture.webm", { create: true });
    s.writer = await s.handle.createWritable();
    if (s.finished) {
      await s.writer.abort();
      return;
    }
    if (summary.state !== "starting") return finalize(s);
    const element = o.mode === "element";
    const src = await bridge("source", { id, token, doc: o.doc, element });
    if (s.finished) return bridge("release", { token: s.token });
    if (summary.state === "stopping") return finalize(s);
    s.waiting = true;
    if (element) return;
    const mandatory = {
      chromeMediaSource: "tab",
      chromeMediaSourceId: src.streamId,
    };
    const pendingStream = navigator.mediaDevices.getUserMedia({
      audio: { mandatory },
      video: {
        mandatory: {
          ...mandatory,
          maxWidth: src.size[0],
          maxHeight: src.size[1],
          maxFrameRate: o.fps,
        },
      },
    });
    s.stream = await pendingStream;
    if (s.finished) return dispose(s);
    s.stop = await globalThis.encodeCapture(s.stream, o, sinkFor(s));
    if (s.finished) s.stop();
  } catch (e) {
    if (s.finished) return;
    summary.error =
      e.message + " • Mở tiện ích từ tab video và kiểm tra quyền ghi.";
    s.cancel = true;
    await finalize(s);
  }
}
rt.onMessage.addListener((m, sender, reply) => {
  if (!m.engine || sender.id !== rt.id || sender.tab) return false;
  const { id, engine: action, options: o } = m;
  if (action === "start") {
    if (current) return reply({ error: "Đã có một phiên ghi." });
    if (
      !o?.doc ||
      ![0, 720, 1080].includes(o.height) ||
      ![30, 60].includes(o.fps) ||
      !["tab", "region", "element"].includes(o.mode) ||
      (o.mode === "region" && !o.rect)
    )
      return reply({ error: "Kiểm tra lựa chọn vùng và chất lượng" });
    summary = {
      state: "starting",
      id,
      bytes: 0,
      mode: o.mode,
      fps: o.fps,
      title: o.title,
    };
    const s = (current = {
      id,
      token: crypto.randomUUID(),
      options: o,
      queue: Promise.resolve(),
      pending: 0,
    });
    s.timer = setTimeout(() => {
      s.timedOut = true;
      if (summary.state === "stopping") finalize(s);
      else requestEnd(s, "Hết thời gian chờ nguồn", true);
    }, 15000);
    begin(s);
  } else if (action === "interrupt" && m.token === current?.token && current)
    requestEnd(current, m.reason);
  else if (current && id === current.id && ["cancel", "stop"].includes(action))
    requestEnd(current, "", action === "cancel");
  reply(snapshot());
  return false;
});
