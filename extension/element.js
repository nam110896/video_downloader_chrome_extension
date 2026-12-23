(() => {
  const port = chrome.runtime.connect({ name: "record-element" });
  let stream,
    stop,
    monitor,
    closed = false,
    queue = Promise.resolve(),
    pending = 0;
  const send = (data) => {
    if (!closed) port.postMessage(data);
  };
  function finish() {
    clearInterval(monitor);
    stop?.();
    stream?.getTracks().forEach((t) => t.stop());
  }
  port.onDisconnect.addListener(() => {
    closed = true;
    finish();
  });
  port.onMessage.addListener(async (m) => {
    if (m.stop) {
      finish();
      return;
    }
    try {
      const videos = [...document.querySelectorAll("video")].filter(
        (v) =>
          !v.paused && v.readyState >= 2 && v.clientWidth && v.clientHeight,
      );
      const v = videos[0];
      if (
        videos.length !== 1 ||
        !v.captureStream ||
        v.mediaKeys ||
        !v.currentSrc ||
        new URL(v.currentSrc).origin !== location.origin ||
        v.muted ||
        !v.volume
      )
        throw Error(
          "Cần đúng một video cùng nguồn đang phát có tiếng, hỗ trợ captureStream và không có DRM.",
        );
      const src = v.currentSrc;
      stream = v.captureStream();
      if (stream.getTracks().some((t) => t.muted))
        throw Error("Track bị giới hạn");
      stop = await globalThis.encodeCapture(stream, m.options, {
        ready: (info) => send({ info }),
        rate: (rate) => send({ rate }),
        fail: (error) => send({ error }),
        write(blob) {
          if ((pending += blob.size) > 16777216) {
            send({ error: "Ghi đĩa quá chậm" });
            finish();
            return;
          }
          queue = queue
            .then(async () => {
              for (let i = 0; i < blob.size; i += 196608) {
                const bytes = new Uint8Array(
                  await blob.slice(i, i + 196608).arrayBuffer(),
                );
                let raw = "";
                for (let j = 0; j < bytes.length; j += 16384)
                  raw += String.fromCharCode(...bytes.subarray(j, j + 16384));
                send({ chunk: btoa(raw) });
              }
              pending -= blob.size;
            })
            .catch((e) => send({ error: e.message }));
        },
        done: () => queue.then(() => send({ done: true })),
      });
      if (closed) return finish();
      monitor = setInterval(() => {
        if (v.mediaKeys || !v.isConnected || v.currentSrc !== src || v.ended) {
          send({ error: "Video đã kết thúc hoặc đổi nguồn" });
          finish();
        }
      }, 300);
    } catch (e) {
      finish();
      send({ error: e.message });
    }
  });
})();
