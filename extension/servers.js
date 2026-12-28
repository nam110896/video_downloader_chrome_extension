const el = (id) => document.getElementById(id);
const sourceId = Number(location.hash.slice(1));
const hosts = ["DU", "DU #2", "HDX(ADS)"];
const rows = [];
let pageURL, episode;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function allowed(url) {
  const u = new URL(url);
  return (
    u.origin === "https://animevietsub.zone" &&
    u.pathname.startsWith("/phim/") &&
    !u.username &&
    !u.password
  );
}
function serverControl(expected, name, click) {
  if (location.href.split("#")[0] !== expected) return "changed";
  const links = [...document.querySelectorAll("a.btn3dsv")].filter(
    (a) =>
      a.textContent.trim().replace(/\s+/g, " ") === name &&
      a.getClientRects().length,
  );
  if (links.length !== 1) return "missing";
  const a = links[0];
  if (a.classList.contains("active")) return "active";
  if (!click) return "inactive";
  if (a.origin !== location.origin || a.target === "_blank") return "unsafe";
  a.click();
  return "requested";
}
async function control(row, click = false) {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId: row.tab },
    func: serverControl,
    args: [pageURL, row.name, click],
  });
  return result?.result;
}
async function message(row, action, props = {}) {
  const r = await chrome.runtime.sendMessage({
    action,
    tab: row.tab,
    ...props,
  });
  if (!r?.ok) throw Error(r?.error || "ERR_NETWORK");
  return r.data;
}
function enable() {
  el("saveAll").disabled = !rows.some(
    (r) => r.check.checked && !r.check.disabled,
  );
}
function status(row, text) {
  row.status.textContent = text;
}
async function sample(row) {
  if ((await control(row)) !== "active")
    return "Server chưa được chọn. Mở tab và chọn đúng tên server.";
  const result = await message(row, "scan");
  const key = "tab" + row.tab;
  const items = (await chrome.storage.session.get(key))[key]?.items || [];
  const matches = items
    .filter(
      (x) =>
        x.player &&
        x.player.area >= 320 * 160 &&
        x.player.duration >= 120 &&
        x.player.ready >= 1 &&
        !isSub(x) && !isAudio(x),
    )
    .sort((a, b) => b.player.duration - a.player.duration);
  if (!matches.length)
    return result.blob
      ? "Trình phát dùng blob. Xem Trợ giúp trong tab."
      : result.visible
        ? "Chưa khớp video dài với phản hồi mạng."
        : "Chưa thấy video hiển thị. Mở tab và kiểm tra nút Play.";
  if (matches.length > 1)
    return "Có nhiều video dài. Hãy chọn thủ công trong tab để tránh nhầm.";
  const x = matches[0];
  if (x.unverified || x.blockedByPlayer || stream(x))
    return "Cần kiểm tra nguồn hoặc phân tích riêng trong tab.";
  if ((await control(row)) !== "active") return "Server đã đổi. Hãy quét lại.";
  row.item = x;
  return "";
}
function describeSource(x) {
  const v = x.player;
  return [
    x.domain,
    x.type.toUpperCase(),
    v.width + " × " + v.height,
    Math.floor(v.duration / 60) + " phút " + (v.duration % 60) + " giây",
  ].join(" · ");
}
async function scan(row) {
  if (row.busy || row.running) return;
  row.busy = true;
  row.scan.disabled = true;
  row.check.disabled = true;
  row.check.checked = false;
  row.item = null;
  enable();
  try {
    status(row, "Đang kiểm tra…");
    if (row.tab != null) {
      const existing = await chrome.tabs.get(row.tab).catch(() => null);
      if (!existing || existing.url?.split("#")[0] !== pageURL) row.tab = null;
    }
    if (row.tab == null) {
      const t = await chrome.tabs.create({ url: pageURL, active: false });
      row.tab = t.id;
    }
    row.open.disabled = false;
    let clicked = false,
      last = "Mở tab để kiểm tra quyền hoặc xác minh trang.";
    for (let i = 0; i < 15; i++) {
      await wait(900);
      const t = await chrome.tabs.get(row.tab);
      if (t.status === "loading") continue;
      if (t.url?.split("#")[0] !== pageURL) break;
      const state = await control(row, !clicked);
      if (state === "requested") {
        clicked = true;
        continue;
      }
      if (state !== "active") {
        last = "Hãy mở tab và chọn " + row.name + " thủ công.";
        continue;
      }
      last = await sample(row);
      if (!last) break;
    }
    if (row.item) {
      status(row, describeSource(row.item));
      row.check.disabled = false;
    } else status(row, last);
  } catch (e) {
    status(
      row,
      e.message?.startsWith("ERR_")
        ? describe(problem(e))
        : "Không đọc được tab. Kiểm tra quyền hoặc mở lại trang.",
    );
  } finally {
    row.busy = false;
    row.scan.disabled = false;
    enable();
  }
}
async function launch(row) {
  const previous = row.item;
  row.running = true;
  row.check.checked = false;
  row.check.disabled = true;
  row.scan.disabled = true;
  try {
    status(row, "Kiểm tra lại nguồn…");
    const error = await sample(row);
    if (error || row.item?.id !== previous.id)
      throw Error("ERR_INVALID_MEDIA_URL");
    await message(row, "download", {
      id: previous.id,
      title: row.name + " - " + episode,
      batch: true,
    });
    const k = "job:" + previous.id;
    for (;;) {
      const job = (await chrome.storage.session.get(k))[k];
      if (!job) throw Error("ERR_DOWNLOAD_FAILED");
      if (!active(job.state)) {
        status(
          row,
          job.error
            ? describe(job.error)
            : labels[job.state] + " · " + describeSource(previous),
        );
        break;
      }
      let text = labels[job.state];
      if (job.downloadId) {
        const [d] = await chrome.downloads.search({ id: job.downloadId });
        if (d)
          text +=
            " · " +
            (d.bytesReceived / 1048576).toFixed(1) +
            " MB" +
            (d.totalBytes > 0
              ? " · " + Math.floor((100 * d.bytesReceived) / d.totalBytes) + "%"
              : "");
        row.cancel.hidden = false;
      }
      status(row, text);
      await wait(1000);
    }
  } catch (e) {
    status(row, describe(problem(e)));
  } finally {
    row.running = false;
    row.scan.disabled = false;
    row.cancel.hidden = true;
    enable();
  }
}
function createRow(name) {
  const node = document.createElement("article");
  const row = { name };
  const add = (tag, t, parent = node) => {
    const n = document.createElement(tag);
    n.textContent = t;
    parent.append(n);
    return n;
  };
  row.check = add("input", "");
  row.check.type = "checkbox";
  row.check.setAttribute("aria-label", "Chọn " + name);
  row.check.disabled = true;
  row.check.onchange = enable;
  add("strong", name);
  row.status = add("small", "Chưa quét");
  const buttons = add("div", "");
  buttons.className = "row";
  row.open = add("button", "Mở tab", buttons);
  row.open.disabled = true;
  row.open.onclick = () =>
    chrome.tabs
      .update(row.tab, { active: true })
      .catch(() => status(row, "Tab đã đóng. Quét lại để mở."));
  row.scan = add("button", "Quét lại", buttons);
  row.scan.onclick = () => scan(row);
  row.cancel = add("button", "Hủy tải", buttons);
  row.cancel.hidden = true;
  row.cancel.onclick = () =>
    message(row, "cancel", { id: row.item.id }).catch(() =>
      status(row, "Hãy hủy tại Lịch sử tải."),
    );
  el("servers").append(node);
  rows.push(row);
}
async function initialize() {
  el("scanAll").disabled = true;
  const t = await chrome.tabs.get(sourceId);
  if (!t.url || !allowed(t.url)) throw Error("ERR_INVALID_MEDIA_URL");
  pageURL = t.url.split("#")[0];
  episode = t.title || "Video";
  el("episode").textContent = episode;
  hosts.forEach(createRow);
  el("scanAll").disabled = false;
  el("scanAll").onclick = async () => {
    el("scanAll").disabled = true;
    await Promise.all(rows.map(scan));
    el("scanAll").disabled = false;
  };
  el("saveAll").onclick = async () => {
    const seen = new Set(),
      selected = [];
    for (const row of rows.filter(
      (r) => r.check.checked && !r.check.disabled,
    )) {
      if (seen.has(row.item.url)) {
        row.check.checked = false;
        status(row, "Bỏ qua URL trùng.");
        continue;
      }
      seen.add(row.item.url);
      selected.push(row);
    }
    el("message").textContent =
      "Đang xử lý " + selected.length + " nguồn đã chọn.";
    const tasks = selected.map(launch);
    enable();
    await Promise.all(tasks);
    el("message").textContent =
      "Đã xử lý yêu cầu. Kiểm tra kết quả từng server.";
  };
  el("history").onclick = () =>
    chrome.tabs.create({ url: "chrome://downloads/" }).catch(() => {
      el("message").textContent = "Không mở được lịch sử.";
    });
}
initialize().catch(() => {
  el("message").textContent =
    "Hãy mở công cụ từ trang tập phim trên animevietsub.zone.";
});
