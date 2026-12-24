// Shared by the offscreen document and the isolated video-element world.
globalThis.encodeCapture = async function (
  stream,
  { height, fps, rect },
  sink,
) {
  const audio = stream.getAudioTracks()[0],
    video = stream.getVideoTracks()[0];
  if (!audio || audio.readyState !== "live")
    throw Error("Thiếu track âm thanh");
  if (!video || video.readyState !== "live")
    throw Error("Thiếu track hình ảnh");
  const preview = document.createElement("video");
  preview.muted = true;
  preview.srcObject = new MediaStream([video]);
  await preview.play();
  const w = preview.videoWidth,
    h = preview.videoHeight;
  const [x, y, rw, rh] = rect || [0, 0, 1, 1],
    sw = w * rw,
    sh = h * rh;
  const scale = height ? Math.min(1, height / sh, (height * 16) / 9 / sw) : 1;
  const width = 2 * Math.floor((sw * scale) / 2),
    high = 2 * Math.floor((sh * scale) / 2);
  if (!width || !high) throw Error("Vùng ghi quá nhỏ");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = high;
  const ctx = canvas.getContext("2d", { alpha: false });
  const output = canvas.captureStream(fps);
  output.addTrack(audio);
  const mimeType = [
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=vp9,opus",
  ].find((t) => MediaRecorder.isTypeSupported(t));
  if (!mimeType) throw Error("Trình duyệt thiếu bộ mã WebM + Opus");
  const recorder = new MediaRecorder(output, {
    mimeType,
    videoBitsPerSecond: Math.min(
      32000000,
      Math.max(1500000, Math.round(width * high * fps * 0.125)),
    ),
    audioBitsPerSecond: 128000,
  });
  let timer,
    frames = 0,
    last = performance.now(),
    stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    if (recorder.state !== "inactive") recorder.stop();
    output.getTracks().forEach((t) => t.stop());
    stream.getTracks().forEach((t) => t.stop());
    preview.srcObject = null;
  };
  function fail(reason) {
    sink.fail(reason);
    stop();
  }
  video.onended = audio.onended = () => fail("Track đã ngắt");
  recorder.onerror = (e) => fail(e.error?.message || "Lỗi MediaRecorder");
  recorder.ondataavailable = (e) => {
    if (e.data.size) sink.write(e.data);
  };
  recorder.onstop = () => {
    if (!stopping) fail("MediaRecorder dừng bất thường");
    sink.done();
  };
  function draw() {
    if (preview.videoWidth !== w || preview.videoHeight !== h)
      return fail("Kích thước nguồn đã thay đổi");
    try {
      ctx.drawImage(preview, w * x, h * y, sw, sh, 0, 0, width, high);
    } catch (e) {
      return fail(e.message);
    }
    frames++;
    const now = performance.now();
    if (now - last >= 1000) {
      sink.rate(Math.round((frames * 1000) / (now - last)));
      frames = 0;
      last = now;
    }
  }
  recorder.start(1000);
  timer = setInterval(draw, 1000 / fps);
  draw();
  sink.ready({
    capture: [w, h],
    output: [width, high],
    sourceFPS: video.getSettings().frameRate,
    bitrate: recorder.videoBitsPerSecond,
  });
  return stop;
};
