const el = (id) => document.getElementById(id),
  id = Number(location.hash.slice(1));
let doc,
  title,
  rect,
  busy = false,
  locked = false;
function pick() {
  return new Promise((resolve) => {
    const layer = document.createElement("canvas");
    layer.width = innerWidth;
    layer.height = innerHeight;
    layer.style.cssText =
      "position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483647!important;cursor:crosshair!important;background:#00172855!important;";
    document.documentElement.append(layer);
    const ctx = layer.getContext("2d");
    ctx.strokeStyle = "#58ffcc";
    ctx.lineWidth = 3;
    ctx.fillStyle = "white";
    ctx.font = "18px sans-serif";
    ctx.fillText("Kéo chọn vùng • Esc để hủy", 25, 40);
    let x, y;
    const timer = setTimeout(() => exit(), 30000);
    function escape(e) {
      if (e.key === "Escape") exit();
    }
    function exit(result = null) {
      clearTimeout(timer);
      layer.remove();
      removeEventListener("keydown", escape, true);
      resolve(result);
    }
    addEventListener("keydown", escape, true);
    layer.onpointerdown = (e) => {
      layer.setPointerCapture(e.pointerId);
      x = e.clientX;
      y = e.clientY;
    };
    layer.onpointermove = (e) => {
      if (x !== undefined) {
        ctx.clearRect(0, 0, innerWidth, innerHeight);
        ctx.strokeRect(x, y, e.clientX - x, e.clientY - y);
      }
    };
    layer.onpointerup = (e) => {
      const a = Math.max(0, Math.min(e.clientX, innerWidth)),
        b = Math.max(0, Math.min(e.clientY, innerHeight));
      if (Math.abs(x - a) < 8 || Math.abs(y - b) < 8) return exit();
      exit([
        Math.min(x, a) / innerWidth,
        Math.min(y, b) / innerHeight,
        Math.abs(x - a) / innerWidth,
        Math.abs(y - b) / innerHeight,
      ]);
    };
  });
}
const names = {
  idle: "Sẵn sàng",
  starting: "Đang kết nối",
  recording: "Đang ghi",
  stopping: "Đang kiểm tra WebM",
  saving: "Đang lưu",
  saved: "Đã lưu WebM",
  partial: "Đã lưu phần ghi trước khi gián đoạn",
  cancelled: "Đã hủy",
  error: "Lỗi",
};
async function command(rec) {
  if (busy && rec === "status") return;
  busy = true;
  try {
    if (rec !== "status") el("error").textContent = "";
    const { value: s, error } = await chrome.runtime.sendMessage({
      rec,
      options: {
        doc,
        title,
        mode: el("mode").value,
        height: +el("quality").value,
        fps: +el("fps").value,
        rect: el("mode").value === "region" ? rect : null,
      },
    });
    if (error) throw Error(error);
    locked = ["starting", "recording", "stopping", "saving"].includes(s.state);
    const own = s.id === id;
    el("target").textContent =
      locked || s.id
        ? s.title +
          " • Tab " +
          s.id +
          (own ? "" : " | Tab đã chọn: " + title + " #" + id)
        : title + " • Tab " + id;
    el("status").textContent = names[s.state] + (s.mode ? " • " + s.mode : "");
    el("time").textContent = [3600, 60, 1]
      .map((n, i) =>
        String(Math.floor(s.elapsed / (1000 * n)) % (i ? 60 : 1e6)).padStart(
          2,
          "0",
        ),
      )
      .join(":");
    el("stats").textContent =
      "Thu " +
      (s.capture?.join(" × ") || "—") +
      "   →   Xuất " +
      (s.output?.join(" × ") || "—") +
      "\nFPS nguồn " +
      (s.sourceFPS || "—") +
      " • Mục tiêu " +
      (s.fps || el("fps").value) +
      " • Vẽ/giây " +
      (s.rate || "—") +
      "\nÂm thanh: " +
      (s.audio || "—") +
      " • " +
      (locked ? "≈ " : "") +
      ((s.bytes || 0) / 1048576).toFixed(2) +
      " MiB";
    if (s.error) el("error").textContent = s.error;
    el("stop").disabled = !own || s.state !== "recording";
    el("cancel").disabled =
      !own || !["starting", "recording"].includes(s.state);
    for (const key of ["mode", "quality", "fps", "choose"])
      el(key).disabled = locked;
    el("start").disabled =
      locked || !doc || (el("mode").value === "region" && !rect);
  } catch (e) {
    el("error").textContent = e.message;
  } finally {
    busy = false;
  }
}
el("mode").onchange = () => {
  el("choose").hidden = el("mode").value !== "region";
  command("status");
};
el("choose").onclick = async () => {
  const self = await chrome.tabs.getCurrent();
  try {
    await chrome.tabs.update(id, { active: true });
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: id, documentIds: [doc] },
      func: pick,
    });
    rect = result.result;
    el("choose").textContent = rect
      ? "Đã chọn • Vẽ lại"
      : "Chọn vùng bằng chuột";
  } catch (e) {
    el("error").textContent = e.message;
  } finally {
    await chrome.tabs.update(self.id, { active: true });
    command("status");
  }
};
for (const key of ["start", "cancel", "stop"])
  el(key).onclick = () => command(key);
async function initRecorder() {
  try {
    title = (await chrome.tabs.get(id)).title;
    doc = (
      await chrome.scripting.executeScript({
        target: { tabId: id },
        func: () => true,
      })
    )[0].documentId;
  } catch {
    el("error").textContent =
      "Tab đã đóng hoặc thiếu quyền. Mở lại từ tab video HTTP(S).";
  }
  await command("status");
  setInterval(() => command("status"), 500);
}
initRecorder();
