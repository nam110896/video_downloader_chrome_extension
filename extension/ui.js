const $ = (id) => document.getElementById(id),
  L = chrome.storage.local,
  S = chrome.storage.session;
let tab,
  key,
  items = [],
  jobs = {},
  segments = [],
  limit = 15;
const choices = new Map(),
  speeds = new Map();
function notify(text, error = false) {
  $("alert").hidden = !text;
  $("alert").className = error ? "error" : "";
  $("alert").textContent = text;
}
function fail(e) {
  notify(describe(problem(e)), true);
}
function add(parent, tag, text = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  if (text) el.title = text;
  return el;
}
async function request(action, x, options = {}) {
  const r = await chrome.runtime.sendMessage({
    action,
    id: x?.id,
    tab: tab.id,
    ...options,
  });
  if (!r?.ok) throw Error(r?.error || "ERR_STORAGE_FAILED");
  return r.data;
}
function bind(b, fn) {
  b.onclick = async () => {
    b.disabled = true;
    b.setAttribute("aria-busy", "true");
    notify("");
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      b.disabled = false;
      b.removeAttribute("aria-busy");
    }
  };
  return b;
}
function btn(parent, label, fn, primary = false) {
  const b = bind(add(parent, "button", label), fn);
  if (primary) b.className = "primary";
  return b;
}
function mb(n) {
  return (n / 1048576).toFixed(2) + " MB";
}
function clock(seconds) {
  const p = (n) => String(n).padStart(2, "0");
  const h = Math.floor(seconds / 3600);
  return (
    (h ? h + ":" : "") +
    p(Math.floor(seconds / 60) % 60) +
    ":" +
    p(seconds % 60)
  );
}
function renderStatus(a, x) {
  const j = jobs[x.id];
  const box = a.querySelector(".status");
  box.replaceChildren();
  if (!j) return;
  add(box, "span", labels[j.state] + (j.size ? " · " + mb(j.size) : ""));
  if (j.error) add(box, "p", describe(j.error)).className = "error";
  const f = j.failure;
  if (f)
    add(
      box,
      "small",
      [
        PLACES[f.stage] && "Giai đoạn: " + PLACES[f.stage],
        { video: "track hình", audio: "track tiếng" }[f.track],
        f.part && "đoạn " + f.part,
        f.status && "HTTP " + f.status,
        f.chrome && "Chrome: " + f.chrome,
        f.exit && "FFmpeg mã " + f.exit,
        f.codec,
        REASONS[f.reason],
      ]
        .filter(Boolean)
        .join(" · "),
    );
  if (j.mediaQuality) {
    const q = j.mediaQuality;
    if (q.phase === "verified")
      add(
        box,
        "small",
        q.audio === true
          ? {
              separate: "Đã ghép hình + tiếng vào MP4",
              only: "Nguồn chỉ có tiếng · Đã lưu tệp M4A",
            }[q.audioMode] || "MP4 có track hình và tiếng"
          : q.audio === false
            ? "MP4 chỉ có hình, không tìm thấy track tiếng"
            : "",
      );
    else if (q.audioMode === "separate")
      add(box, "small", "Nguồn có video và audio riêng · Tự ghép MP4");
    if (q.audioMode !== "only")
      add(
        box,
        "small",
        q.height
          ? (q.phase === "verified"
              ? "Tệp đã kiểm tra: "
              : "Chất lượng nguồn: ") +
              q.height +
              "p" +
              (q.width ? " · " + q.width + " × " + q.height : "")
          : "Độ phân giải nguồn chưa rõ",
      );
  }
  if (j.mediaQuality?.drift)
    add(
      box,
      "p",
      "Hình và tiếng lệch khoảng " +
        j.mediaQuality.drift +
        " giây. Hãy xem thử tệp trước khi lưu trữ.",
    ).className = "error";
  if (!active(j.state)) return;
  if (j.native)
    add(box, "small", "Tự lưu Downloads · Tạm dừng hoặc hủy tại Companion.");
  const bar = add(box, "progress");
  bar.setAttribute("aria-label", "Tiến trình tải");
  if (j.progress != null) {
    bar.max = 100;
    bar.value = j.progress;
  }
  if (j.stats) {
    const s = j.stats;
    add(
      box,
      "small",
      [
        (j.progress || 0) + "%",
        s.total && s.done + "/" + s.total + " đoạn",
        s.paused ? "Đã tạm dừng" : s.speed > 0 && mb(s.speed) + "/s",
        !s.paused && s.eta != null && "còn " + clock(s.eta),
        !s.paused && s.threads && s.threads + " luồng",
      ]
        .filter(Boolean)
        .join(" · "),
    );
    if (j.tracks?.audio)
      add(
        box,
        "small",
        [
          ["Hình", j.tracks.video],
          ["Tiếng", j.tracks.audio],
        ]
          .map(([name, t]) => name + " " + t.done + "/" + t.total)
          .join(" · "),
      );
    if (s.resumed) add(box, "small", "Tải tiếp từ đoạn " + (s.resumed + 1));
  }
  if (j.downloadId) {
    const detail = add(box, "small");
    btn(box, "Hủy tải", () => request("cancel", x));
    const tick = async () => {
      if (!bar.isConnected) return;
      const [d] = await chrome.downloads.search({ id: j.downloadId });
      if (!d || d.state !== "in_progress") return;
      if (d.totalBytes > 0) {
        bar.max = d.totalBytes;
        bar.value = d.bytesReceived;
      }
      const now = Date.now(),
        old = speeds.get(j.downloadId);
      const speed = old
        ? ((d.bytesReceived - old.bytes) * 1000) / Math.max(1, now - old.time)
        : 0;
      speeds.set(j.downloadId, { bytes: d.bytesReceived, time: now });
      detail.textContent = [
        mb(d.bytesReceived),
        speed > 0 && mb(speed) + "/s",
        speed > 0 &&
          d.totalBytes > 0 &&
          "còn " +
            Math.ceil((d.totalBytes - d.bytesReceived) / speed) +
            " giây",
      ]
        .filter(Boolean)
        .join(" · ");
      setTimeout(() => tick().catch(fail), 1000);
    };
    tick().catch(fail);
  }
}
function card(x) {
  const a = add($("list"), "article");
  a.dataset.id = x.id;
  const line = add(a, "div");
  line.className = "line";
  add(line, "b", x.type.toUpperCase());
  const filename = new URL(x.url).pathname.split("/").pop() || x.domain;
  add(line, "strong", isSub(x) ? filename : tab.title || filename);
  const related = items.filter((y) => isSub(y) && y.frame === x.frame);
  const meta = [
    x.domain,
    x.frame && "iframe " + x.frame,
    x.size && !stream(x) && mb(x.size),
    isSub(x)
      ? x.vi && "Tiếng Việt"
      : related.length && related.length + " phụ đề cùng khung",
  ];
  add(a, "small", meta.filter(Boolean).join(" · "));
  if (x.player) {
    const v = x.player;
    add(
      a,
      "small",
      [
        v.playing ? "Đang phát" : "Có trong khung phát",
        v.width && v.width + " × " + v.height,
        v.duration &&
          Math.floor(v.duration / 60) + " phút " + (v.duration % 60) + " giây",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  const info = add(a, "details");
  add(info, "summary", x.analysis?.kind || filename);
  add(
    info,
    "small",
    [filename, x.mime, x.iframe && new URL(x.iframe).host]
      .filter(Boolean)
      .join(" · "),
  );
  const job = jobs[x.id];
  const box = add(a, "div");
  box.className = "status";
  renderStatus(a, x);
  const row = add(a, "div");
  row.className = "row";
  const busy = active(job?.state);
  if (x.blockedByPlayer) {
    add(a, "p", messages.ERR_DRM_PROTECTED);
    return;
  }
  if (x.unverified) {
    btn(row, "Tải xuống", () => {}, true).disabled = true;
    add(
      a,
      "p",
      "Thiếu IP phản hồi. Mở Chẩn đoán → Đo và tải lại để kiểm tra lại.",
    ).className = "error";
    return;
  }
  const retry = ["cancelled", "failed"].includes(job?.state);
  const start = async (options = {}) => {
    await request("download", x, { title: tab.title, ...options });
    await reload();
  };
  if (stream(x)) {
    const data = x.analysis;
    if (data?.tracks?.some((t) => t.startsWith("AUDIO")))
      add(
        a,
        "small",
        "Có track âm thanh khai báo · Ghép tự động nếu là nguồn riêng",
      );
    const hasChoices = !!data?.variants?.length;
    let selection = "auto";
    if (hasChoices) {
      const sel = document.createElement("select");
      a.insertBefore(sel, row);
      sel.setAttribute("aria-label", "Chất lượng video");
      const best = bestVariant(data.variants);
      const automatic = add(
        sel,
        "option",
        "Tự động · " +
          (best?.height ? best.height + "p (cao nhất)" : "Chất lượng cao nhất"),
      );
      automatic.value = "auto";
      for (const v of data.variants) {
        const opt = add(
          sel,
          "option",
          v.label + (v.disabled ? " · Không hỗ trợ" : ""),
        );
        opt.value = v.id;
        opt.disabled = !!v.disabled;
      }
      const wanted = choices.get(x.id);
      sel.value = data.variants.some((v) => v.id === wanted && !v.disabled)
        ? wanted
        : "auto";
      selection = sel.value;
      sel.onchange = () => {
        selection = sel.value;
        choices.set(x.id, sel.value);
      };
      sel.disabled = !!busy;
      if (data.tracks.length) add(info, "small", data.tracks.join(" • "));
      if (data.blocked) add(a, "p", data.blocked).className = "error";
    } else {
      add(a, "small", "Tự động · Chất lượng cao nhất có sẵn");
      if (data?.blocked) add(a, "p", data.blocked).className = "error";
    }
    btn(
      row,
      retry ? "Thử lại" : "Tải MP4",
      () => start({ quality: selection }),
      true,
    ).disabled = !!data?.blocked || busy;
    btn(
      row,
      data ? "Đọc lại" : "Phân tích",
      async () => {
        notify("Đang phân tích danh sách phát…");
        try {
          let parsed;
          if (x.type === "dash") {
            let status = 0,
              text;
            try {
              text = await readSource(x.url, (n) => {
                status = n;
              });
              await request("diagApp", x, {
                stage: "playlist",
                status,
                code: "ok",
              });
            } catch (e) {
              await request("diagApp", x, {
                stage: "playlist",
                status,
                code: problem(e),
              }).catch(() => {});
              throw e;
            }
            try {
              parsed = parseMedia("dash", text);
            } catch (e) {
              await request("diagApp", x, {
                stage: "format",
                code: problem(e),
              }).catch(() => {});
              throw e;
            }
          }
          await request("analyze", x, { parsed });
          choices.delete(x.id);
          await reload();
          notify("");
        } catch (e) {
          if (problem(e) === "ERR_DRM_PROTECTED") await request("block", x);
          await reload();
          throw e;
        }
      },
      !data,
    ).disabled = busy;
  } else {
    btn(
      row,
      retry ? "Thử lại" : "Tải " + x.type.toUpperCase(),
      () => start({ srt: retry && job.format === "srt" && x.type === "vtt" }),
      true,
    ).disabled = busy;
    if (x.type === "vtt")
      btn(row, "Lưu SRT", () => start({ srt: true })).disabled = busy;
  }
  btn(row, "Sao chép URL", async () => {
    try {
      await navigator.clipboard.writeText(x.url);
      notify("Đã sao chép. Không chia sẻ URL riêng tư.");
    } catch {
      throw Error("ERR_COPY");
    }
  });
}
function render() {
  const list = $("list"),
    top = list.scrollTop;
  const focus = document.activeElement,
    prev = focus?.closest("article")?.dataset.id;
  const index = prev
    ? [
        ...focus.closest("article").querySelectorAll("button,select,summary"),
      ].indexOf(focus)
    : -1;
  list.replaceChildren();
  const f = $("filter").value.toLowerCase();
  const visible = items.filter(
    (x) =>
      !x.group ||
      !items.some((y) => y.id === x.group) ||
      active(jobs[x.id]?.state),
  );
  visible.sort(
    (a, b) =>
      (b.player?.duration || 0) - (a.player?.duration || 0) ||
      (b.player?.area || 0) - (a.player?.area || 0),
  );
  const videos = visible.filter((x) => !isSub(x)).length;
  const filtered = visible.filter(
    (x) =>
      !f ||
      (f === "active"
        ? active(jobs[x.id]?.state)
        : f === "sub"
          ? isSub(x)
          : x.type === f),
  );
  $("state").textContent = $("enabled").checked
    ? "●  Đang theo dõi"
    : "○  Đã tạm dừng";
  $("count").textContent =
    videos + " nguồn video · " + (visible.length - videos) + " phụ đề";
  $("version").textContent = "v" + chrome.runtime.getManifest().version;
  if (!filtered.length) {
    const empty = add(list, "div");
    empty.className = "empty";
    add(empty, "b", "↓");
    add(empty, "strong", f ? "Không có nguồn phù hợp" : "Chưa phát hiện video");
    add(
      empty,
      "p",
      f
        ? "Thử chọn bộ lọc Tất cả."
        : $("enabled").checked
          ? "Phát video, bật phụ đề rồi chọn Quét lại. Nếu vẫn trống, hãy tải lại trang."
          : "Bật phát hiện trong Cài đặt để tiếp tục.",
    );
  }
  const unknown = segments.some(
    (s) => !items.some((x) => stream(x) && String(x.frame) === s.split("|")[0]),
  );
  if (unknown && !f)
    add(
      list,
      "p",
      "Có đoạn media chưa xác định được danh sách phát. Chưa thể tải riêng.",
    );
  filtered.slice(0, limit).forEach(card);
  if (filtered.length > limit)
    btn(list, "Xem thêm", () => {
      limit += 15;
      render();
    });
  if (videos && !visible.some(isSub) && !f)
    add(
      list,
      "p",
      "Không phát hiện phụ đề rời. Video có thể sử dụng hard-sub.",
    );
  list.scrollTop = top;
  if (prev)
    [...list.querySelectorAll("article")]
      .find((a) => a.dataset.id === prev)
      ?.querySelectorAll("button,select,summary")
      [index]?.focus({ preventScroll: true });
}
async function reload() {
  const data = (await S.get(key))[key] || {};
  items = data.items || [];
  segments = data.segments || [];
  const records = await S.get(items.map((x) => "job:" + x.id));
  jobs = Object.fromEntries(items.map((x) => [x.id, records["job:" + x.id]]));
  render();
}
async function sync() {
  await request("sync");
  await reload();
}
async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  key = "tab" + tab.id;
  setupPanel();
  bind($("record"), () =>
    chrome.tabs.create({
      url: chrome.runtime.getURL("recorder.html") + "#" + tab.id,
    }),
  );
  if (tab.url?.startsWith("https://animevietsub.zone/phim/")) {
    $("multi").hidden = false;
    bind($("multi"), () =>
      chrome.tabs.create({
        url: chrome.runtime.getURL("servers.html") + "#" + tab.id,
      }),
    );
  }
  for (const [id, value] of Object.entries(
    await L.get({
      enabled: true,
      ttl: 60,
      limit: 200,
      threads: 8,
      nameQuality: false,
    }),
  )) {
    const el = $(id),
      field = el.type === "checkbox" ? "checked" : "value";
    el[field] = value;
    el.onchange = async () => {
      try {
        if (!el.reportValidity()) {
          el[field] = (await L.get(id))[id] ?? value;
          return;
        }
        await L.set({
          [id]: field === "checked" ? el.checked : Number(el.value),
        });
        if (id === "enabled" && !el.checked) await request("disable");
        await reload();
      } catch {
        fail(Error("ERR_STORAGE_FAILED"));
      }
    };
  }
  $("settings").onclick = () => {
    $("prefs").hidden = !$("prefs").hidden;
    $("settings").setAttribute("aria-expanded", String(!$("prefs").hidden));
  };
  $("filter").onchange = () => {
    limit = 15;
    render();
  };
  bind($("connect"), async () => {
    await request("ping");
    notify("Companion đã kết nối.");
  });
  bind($("refresh"), async () => {
    await sync();
    const scan = await request("scan");
    await reload();
    notify(
      scan.matched
        ? "Khớp " + scan.matched + " nguồn với khung phát. Ưu tiên video dài."
        : scan.visible
          ? "Thấy video nhưng chưa khớp URL mạng. Xem Chẩn đoán."
          : "Chưa thấy thẻ video hiển thị trong khung có quyền.",
    );
  });
  bind($("history"), () => chrome.tabs.create({ url: "chrome://downloads/" }));
  bind($("clear"), async () => {
    await request("clear");
    await reload();
  });
  let timer;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "session") return;
    if (changes[key] && !$("list").hidden) {
      clearTimeout(timer);
      timer = setTimeout(() => reload().catch(fail), 180);
    }
    for (const x of items) {
      const j = changes["job:" + x.id]?.newValue;
      if (!j) continue;
      if (j.state === "completed") notify("Đã tải xong tệp.");
      clearTimeout(timer);
      timer = setTimeout(() => reload().catch(fail), 80);
    }
  });
  await sync();
}
init().catch(fail);
