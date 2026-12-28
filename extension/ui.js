const $ = (id) => document.getElementById(id),
  L = chrome.storage.local,
  S = chrome.storage.session;
let tab,
  key,
  items = [],
  jobs = {},
  exportsBy = {},
  segments = [],
  limit = 15,
  moreOpen = false,
  prefs = {},
  focused = "", playback = null;
const titles = new Map();
let names = {};
// Video files playing inside the popup, so the user sees what a source is.
const previews = new Map();
const PLAIN = /^(facebook|instagram|tiktok|watch|reels?|x|twitter|reddit)?$/i;
// The post, the file, or the page. A page that only says "Facebook" does not
// tell videos apart, so length and id are added.
function titleOf(x) {
  const tag = mediaTag(x.url);
  const known = titles.get(x.id) || x.title || names[tag?.video] || x.name;
  if (known) return known;
  const page = String(tab.title || "")
    .replace(/^\(\d+\+?\)\s*/, "")
    .replace(/\s+[-|·]\s+Facebook$/i, "")
    .trim();
  if (!PLAIN.test(page) || (!tag && !page)) return page || tab.title;
  const id = tag?.video || "";
  return ["Video " + (page || "Facebook"), lasting(tag?.seconds), id.slice(-4)]
    .filter(Boolean)
    .join(" - ");
}
function lasting(seconds) {
  if (!seconds) return "";
  return seconds >= 60
    ? Math.floor(seconds / 60) +
        " phút" +
        (seconds % 60 ? " " + (seconds % 60) + " giây" : "")
    : seconds + " giây";
}
const opened = new Set(),
  choices = new Map(),
  voices = new Map(),
  captions = new Map(),
  speeds = new Map();
function notify(text, error = false) {
  $("alert").hidden = !text;
  $("alert").className = error ? "error" : "";
  $("alert").textContent = text;
}
function fail(e) {
  const facts = e?.failure && failureFacts(e.failure);
  notify(
    [describe(problem(e), e?.failure), facts].filter(Boolean).join(" · "),
    true,
  );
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
  if (!r?.ok)
    throw Object.assign(Error(r?.error || "ERR_STORAGE_FAILED"), {
      failure: r?.failure?.stage && r.failure,
    });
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
  add(
    box,
    "strong",
    (j.state === "completed" ? "✓ " : "") +
      labels[j.state] +
      (j.size ? " · " + mb(j.size) : ""),
  );
  if (Number.isSafeInteger(j.receivedBytes) && j.totalBytes > 0)
    add(box, "small", "Đã nhận " + j.receivedBytes.toLocaleString("vi-VN") + "/" + j.totalBytes.toLocaleString("vi-VN") + " byte");
  const f = j.failure;
  if (j.error) add(box, "p", describe(j.error, f)).className = "error";
  if (f) {
    const backend = j.native ? "companion" : "chrome";
    const { task } = j;
    const facts = failureFacts(f, { type: x.type, backend, task });
    add(box, "small", facts).className = "facts";
  }
  if (j.integrity === "verified") add(box, "small", "Tệp đã được kiểm tra ở bản trước");
  if (j.integrity === "bytes_verified") add(box, "small", "Đủ byte theo kích thước dự kiến · Chưa kiểm tra nội dung");
  if (j.integrity === "unverified") add(box, "small", "Đã lưu · Chưa xác minh tính toàn vẹn nội dung");
  if (j.mediaQuality) {
    const q = j.mediaQuality;
    if (q.phase === "verified")
      add(
        box,
        "small",
        q.audio === true
          ? {
              separate: "Đã ghép hình + tiếng vào MP4",
              only: "Nguồn chỉ có tiếng · Đã lưu tệp âm thanh",
            }[q.audioMode] || "Tệp có track hình và tiếng"
          : q.audio === false
            ? "Tệp chỉ có hình, không tìm thấy track tiếng"
            : "",
      );
    else if (q.audioMode === "separate")
      add(box, "small", "Nguồn có video và audio riêng");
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
  if (j.apart)
    add(
      box,
      "p",
      "Tệp hình và tiếng đã được lưu riêng ở bản trước.",
    );
  if (j.mediaQuality?.declared)
    add(
      box,
      "p",
      "Playlist ghi " +
        j.mediaQuality.declared +
        "p nhưng tệp thật là " +
        j.mediaQuality.height +
        "p.",
    ).className = "error";
  if (j.mediaQuality?.converted)
    add(box, "small", "Tiếng đã chuyển sang AAC để lưu được trong MP4.");
  if (j.mediaQuality?.drift)
    add(
      box,
      "p",
      "Hình và tiếng lệch khoảng " +
        j.mediaQuality.drift +
        " giây. Hãy xem thử tệp trước khi lưu trữ.",
    ).className = "error";
  if (!active(j.state)) {
    const row = add(box, "div");
    row.className = "row";
    if (/^ERR_COMPANION/.test(j.error || ""))
      btn(row, "Xem cách cài", openGuide);
    else if (j.state === "failed") btn(row, "Lưu báo cáo lỗi", exportReport);
    else if (j.state === "completed")
      btn(
        row,
        "Mở thư mục",
        () =>
          j.downloadId
            ? chrome.downloads.show(j.downloadId)
            : chrome.downloads.showDefaultFolder(),
        true,
      );
    else row.remove();
    return;
  }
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
  const row = add(box, "div");
  row.className = "row";
  if (j.downloadId) {
    const hold = btn(row, "Tạm dừng", async () => {
      const [d] = await chrome.downloads.search({ id: j.downloadId });
      await request(d?.paused ? "resume" : "pause", x);
      hold.textContent = d?.paused ? "Tạm dừng" : "Tiếp tục";
    });
    hold.dataset.hold = "";
  }
  btn(row, "Hủy tải", () => request("cancel", x));
  if (j.downloadId) {
    const detail = document.createElement("small");
    row.before(detail);
    const tick = async () => {
      if (!bar.isConnected) return;
      const [d] = await chrome.downloads.search({ id: j.downloadId });
      if (!d || d.state !== "in_progress") return;
      row.querySelector("[data-hold]").textContent = d.paused
        ? "Tiếp tục"
        : "Tạm dừng";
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
function subtitleTracks(x) {
  const found = (x.analysis?.subtitles || []).map((t, sub) => ({
    ...t,
    ref: { sub },
  }));
  for (const y of items)
    if (
      isSub(y) &&
      y.frame === x.frame &&
      (x === y || !found.some((t) => t.url === y.url))
    )
      found.push({
        format: y.type,
        name: y.track?.name || (y.vi ? "có thể là tiếng Việt" : ""),
        lang: y.track?.lang || y.lang || "",
        kind: trackKind(y.track?.name),
        disabled: y.unverified,
        ref: { item: y.id },
      });
  return found;
}
function trackLabel(t) {
  const language = t.lang && languageName(t.lang);
  return [
    language || "Chưa rõ ngôn ngữ",
    t.name !== language && t.name,
    { hls: "VTT (HLS)", mp4: "MP4" }[t.format] || t.format.toUpperCase(),
    TRACK_KINDS[t.kind],
    t.disabled && "chưa hỗ trợ",
  ]
    .filter(Boolean)
    .join(" · ");
}
function subtitleSection(a, x) {
  const found = subtitleTracks(x);
  if (!found.length) return;
  const name = (t) => JSON.stringify(t.ref);
  if (!captions.has(x.id))
    captions.set(x.id, {
      open: false,
      with: false,
      format: "srt",
      picked: new Set(),
      asked: false,
    });
  const c = captions.get(x.id);
  // Mark the preferred language once. The user can still change it.
  const liked = found.find(
    (t) =>
      !t.disabled &&
      prefs.preferSubs &&
      t.lang?.split("-")[0] === prefs.preferSubs,
  );
  if (liked && !c.asked) {
    c.asked = true;
    c.picked.add(name(liked));
  }
  const box = add(a, "details");
  box.className = "subs";
  box.open = c.open;
  box.ontoggle = () => (c.open = box.open);
  add(box, "summary", "Phụ đề (" + found.length + ")");
  const check = (text, value, change) => {
    const label = add(box, "label", text);
    const input = add(label, "input");
    input.type = "checkbox";
    input.checked = value;
    input.onchange = () => change(input.checked);
    return input;
  };
  const row = document.createElement("div");
  const chosen = () =>
    found.filter((t) => !t.disabled && c.picked.has(name(t)));
  const refresh = () => (save.disabled = !chosen().length);
  for (const t of found)
    check(trackLabel(t), !t.disabled && c.picked.has(name(t)), (on) => {
      c.picked[on ? "add" : "delete"](name(t));
      refresh();
    }).disabled = !!t.disabled;
  check("Bao gồm phụ đề khi tải video", c.with, (on) => (c.with = on));
  row.className = "row";
  box.append(row);
  const sel = add(row, "select");
  sel.setAttribute("aria-label", "Định dạng phụ đề");
  for (const [id, f] of Object.entries(SUB_FORMATS))
    add(sel, "option", f.label).value = id;
  sel.value = c.format;
  sel.onchange = () => (c.format = sel.value);
  const save = btn(row, "Tải phụ đề", async () => {
    await request("subtitles", x, {
      title: titleOf(x),
      subtitles: { refs: chosen().map((t) => t.ref), format: c.format },
    });
    await reload();
  });
  // bind() enables the button again after a click, so keep it in step here.
  refresh();
}
function subtitleResults(a, x) {
  for (const r of exportsBy[x.id]?.rows || []) {
    const label = trackLabel({ format: r.output, ...r, disabled: false });
    if (r.error)
      add(a, "p", label + ": " + describe(r.error)).className = "error";
    else if (r.state === "completed")
      add(
        a,
        "small",
        "Đã lưu phụ đề " +
          label +
          " · " +
          r.cues +
          " câu" +
          (r.skipped ? " · Bỏ qua " + r.skipped + " câu sai mốc giờ" : "") +
          (r.damaged ? " · Có ký tự không đọc được" : ""),
      );
    else add(a, "small", "Đang tải phụ đề " + label);
  }
}
function subtitleOption(x) {
  const c = captions.get(x.id);
  const refs = subtitleTracks(x)
    .filter((t) => !t.disabled && c?.picked.has(JSON.stringify(t.ref)))
    .map((t) => t.ref);
  if (!c?.with) return {};
  if (!refs.length) throw Error("ERR_SUBTITLE_NOT_FOUND");
  return { subtitles: { refs, format: c.format } };
}
// The highest quality that is not above the wish. Only listed qualities count.
function preferred(x) {
  const wish = Number(prefs.preferQuality) || 0;
  const list = (x.analysis?.variants || []).filter((v) => !v.disabled);
  const fits = list.filter((v) => linesOf(v) && linesOf(v) <= wish);
  const pick = fits.length
    ? bestVariant(fits)
    : list.filter(linesOf).sort((a, b) => linesOf(a) - linesOf(b))[0];
  return {
    wanted: !!wish,
    quality: (wish && pick?.id) || "auto",
  };
}
const CAPABILITY = {
  AVAILABLE: "Tải được",
  REQUIRES_MUXING: "Hình và tiếng riêng",
  PLAYLIST_INFO_ONLY: "Playlist · Xem chất lượng",
  UNSUPPORTED: "Chưa hỗ trợ nguồn này",
  DRM_PROTECTED: "Có dấu hiệu bảo vệ, không tải",
  ACCESS_DENIED: "Máy chủ từ chối",
  UNKNOWN: "Chưa kiểm tra",
};
async function readQualities(x) {
  if (providerOf(tab.url) || excludedItem(x) || x.unverified || x.blockedByPlayer) throw Error("ERR_PROVIDER_UNAVAILABLE");
  let parsed;
  if (x.type === "dash") {
    let status = 0,
      text;
    try {
      text = await readSource(x.url, (n) => {
        status = n;
      });
      await request("diagApp", x, { stage: "playlist", status, code: "ok" });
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
}
async function analyzeSource(x) {
  notify("Đang đọc các chất lượng…");
  try {
    await readQualities(x);
    choices.delete(x.id);
    await reload();
    notify("");
  } catch (e) {
    if (problem(e) === "ERR_DRM_PROTECTED") await request("block", x);
    await reload();
    throw e;
  }
}
const soundOnly = (x) => isAudio(x) || mediaTag(x.url)?.part === "audio";
function card(x, parent) {
  const a = add(parent, "article");
  a.dataset.id = x.id;
  const line = add(a, "div");
  line.className = "line";
  const filename = new URL(x.url).pathname.split("/").pop() || x.domain;
  add(line, "strong", isSub(x) ? filename : titleOf(x) || filename);
  add(line, "b", x.type.toUpperCase());
  const v = x.player;
  const tag = mediaTag(x.url);
  const facts = [
    v?.playing && "Đang phát",
    v?.width ? v.width + " × " + v.height : tag?.lines && tag.lines + "p",
    v?.duration >= 60
      ? Math.round(v.duration / 60) + " phút"
      : lasting(v?.duration || tag?.seconds),
    !isSub(x) && !soundOnly(x) && soundFor(x, items)
      ? "Hình và tiếng riêng"
      : soundOnly(x) ? "Chỉ có tiếng" : TAG_PARTS[tag?.part],
    !isSub(x) && inParts(x) && "Chỉ là một phần của video",
    x.size && !stream(x) && mb(x.size),
    x.mime && x.mime !== "application/octet-stream" && x.mime,
    isSub(x) && x.vi && "Tiếng Việt",
  ].filter(Boolean);
  if (facts.length) add(a, "small", facts.join(" · "));
  const info = document.createElement("details");
  info.className = "info";
  info.open = opened.has(x.id);
  info.ontoggle = () => opened[info.open ? "add" : "delete"](x.id);
  add(info, "summary", "Chi tiết");
  add(
    info,
    "small",
    [
      x.analysis?.kind,
      filename,
      x.domain,
      x.frame && "iframe " + x.frame,
      x.mime,
      x.iframe && new URL(x.iframe).host,
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const tools = add(info, "div");
  tools.className = "row";
  const job = jobs[x.id];
  add(a, "div").className = "status";
  renderStatus(a, x);
  const row = add(a, "div");
  row.className = "row";
  const busy = active(job?.state);
  if (x.blockedByPlayer || x.analysis?.blocked) {
    add(a, "p", x.analysis?.blocked || messages.ERR_DRM_PROTECTED);
    return;
  }
  const site = adapterFor(tab.url && new URL(tab.url).hostname);
  const { state } = site.getDownloadCapability(x, null, job);
  if (!isSub(x) && !job && x.id === focused)
    add(
      a.querySelector(".status"),
      "small",
      CAPABILITY[state],
    );
  if (x.unverified) {
    btn(row, "Tải xuống", () => {}, true).disabled = true;
    add(
      a,
      "p",
      "Chưa xác minh được nguồn này. Tải lại trang rồi phát lại video.",
    ).className = "error";
    return;
  }
  const retry = ["cancelled", "failed"].includes(job?.state);
  const done = job?.state === "completed";
  const again = retry ? "Thử lại" : done && "Tải lại";
  const link = () => x.url;
  const start = async (options = {}) => {
    await request("download", x, {
      title: titleOf(x),
      ...(isSub(x) || soundOnly(x) ? {} : subtitleOption(x)),
      ...options,
    });
    await reload();
  };
  if (stream(x)) {
    const data = x.analysis;
    if (data?.blocked) add(a, "p", data.blocked).className = "error";
    if (data?.variants?.length && !data.blocked) {
      const best = bestVariant(data.variants);
      const wish = preferred(x);
      const selected = data.variants.find(v => !v.disabled && v.id === (choices.get(x.id) || wish.quality)) || best;
      if (best) {
        const lead = add(a, "div", "Cao nhất công bố: " + best.label);
        lead.className = "quality-highlight";
        const sel = add(a, "select");
        a.insertBefore(sel, row);
        sel.setAttribute("aria-label", "Chọn chất lượng playlist");
        for (const v of data.variants) {
          const opt = add(sel, "option", v.label + (v.id === best.id ? " · Cao nhất" : ""));
          opt.disabled = !!v.disabled;
          opt.value = v.id;
        }
        sel.value = selected?.id || best.id;
        sel.onchange = () => { choices.set(x.id, sel.value); render(); };
        const table = add(a, "table");
        table.className = "quality-table";
        const head = add(table, "thead"), hr = add(head, "tr");
        for (const title of ["Độ phân giải", "Codec", "Bitrate", "Audio"]) add(hr, "th", title);
        const body = add(table, "tbody");
        const sorted = data.variants.slice().sort((a,b) =>
          linesOf(b)-linesOf(a) || (b.bandwidth || 0)-(a.bandwidth || 0));
        for (const v of sorted) {
          const tr = add(body, "tr");
          if (v.id === selected?.id) tr.className = "selected-quality";
          const f = formatVariant(v);
          for (const value of [f.resolution,f.codec,f.bitrate,f.audio]) add(tr,"td",value);
        }
        const url = selected?.playlistUrl;
        if (url && !providerOf(url) && !pastExpiry(url))
          btn(row, "Sao chép playlist đã chọn", async () => {
            await navigator.clipboard.writeText(url);
            notify("Đã sao chép link playlist; đây không phải tệp MP4.");
          }, true);
      }
    }
    add(a, "small", "Playlist: chỉ xem thông tin và chất lượng trong bản Chrome độc lập.");
    btn(row, data ? "Đọc lại" : "Đọc chất lượng", () => analyzeSource(x));
  } else {
    btn(
      row,
      again || "Tải " + x.type.toUpperCase(),
      () => start({ srt: retry && job.format === "srt" && x.type !== "srt" }),
      !done,
    ).disabled = busy;
    if (["vtt", "ttml"].includes(x.type))
      btn(row, "Lưu SRT", () => start({ srt: true })).disabled = busy;
    if (["mp4", "webm", "m4v", "mov"].includes(x.type)) preview(a, x, row);
  }
  btn(row, stream(x) ? "Sao chép playlist gốc" : "Sao chép link", async () => {
    try {
      await navigator.clipboard.writeText(link());
      notify("Đã sao chép link. Không chia sẻ link riêng tư.");
    } catch {
      throw Error("ERR_COPY");
    }
  });
  if (!busy) subtitleSection(a, x);
  subtitleResults(a, x);
  a.append(info);
  // While it runs, the only useful buttons are pause and cancel.
  row.hidden = busy;
}
function preview(a, x, row) {
  const shown = previews.get(x.id);
  const place = (v) => {
    a.insertBefore(v, row);
    // Moving a video element pauses it.
    if (v.dataset.on) v.play().catch(() => {});
  };
  if (shown) place(shown);
  const b = btn(row, shown ? "Đóng xem thử" : "Xem thử", () => {
    const old = previews.get(x.id);
    for (const v of previews.values()) {
      v.removeAttribute("src");
      v.load();
      v.remove();
    }
    previews.clear();
    if (!old) {
      const v = document.createElement("video");
      v.controls = v.muted = v.playsInline = true;
      v.dataset.on = "1";
      v.onpause = () => {
        if (v.isConnected) delete v.dataset.on;
      };
      v.onplay = () => (v.dataset.on = "1");
      v.onerror = () => {
        if (previews.get(x.id) === v)
          notify("Không xem thử được nguồn này. Có thể đây chỉ là một phần.");
      };
      v.src = x.url;
      previews.set(x.id, v);
    }
    render();
  });
  b.setAttribute("aria-expanded", String(!!shown));
}
// Read only properties exposed by the page's HTML video element. No requests
// to a site's media endpoints and no access to source URLs or private state.
async function readPlayback() {
  playback = null;
  try {
    const before = await chrome.tabs.get(tab.id);
    tab = before;
    const result = await chrome.scripting.executeScript({
      target: {tabId: before.id}, func: playbackSnapshot,
    });
    const after = await chrome.tabs.get(before.id);
    tab = after;
    if (after.url !== before.url) return;
    playback = result[0]?.result || null;
  } catch { /* unavailable page or blocked frame */ }
}
function pageInfo(list, restricted = false) {
  const card = add(list, "article");
  card.className = "page-information";
  const title = add(card, "h2", playback?.title || tab.title || "Trang đang xem");
  title.className = "media-page-title";
  const p = playback?.player;
  const summary = add(card, "div");
  summary.className = "info-grid";
  const facts = [
    ["Trang", (() => { try { return new URL(tab.url).hostname; } catch { return "—"; } })()],
    ["Tab", String(tab.id) + (tab.incognito ? " · Ẩn danh" : "")],
    ["Thời lượng", p?.duration ? clock(Math.round(p.duration)) : "Chưa rõ"],
    ["Đang phát", p?.playing ? "Có" : p ? "Tạm dừng" : "Chưa thấy video"],
    ["Độ phân giải phát", p?.width && p?.height ? p.width + " × " + p.height : "Chưa rõ"],
    ["DRM qua trình phát", p?.protected ? "Phát hiện MediaKeys" : "Chưa xác định"],
  ];
  for (const [label,value] of facts) {
    const cell = add(summary,"div");
    add(cell,"small",label);
    add(cell,"b",value);
  }
  try {
    const u = new URL(tab.url);
    if (["http:", "https:"].includes(u.protocol))
      add(card, "small", u.origin + u.pathname).className = "page-address";
  } catch { /* no http page */ }
  if (restricted) {
    add(card,"p","Chỉ hiển thị thông tin trình phát đang xem. Không truy xuất danh sách luồng, URL tải hoặc các track của nguồn này.");
    btn(card,"Cập nhật thông tin", async () => { await readPlayback(); render(); },true);
  } else if (p?.width) add(card,"small","Độ phân giải đang phát có thể thấp hơn chất lượng tối đa của nguồn.");
}
function bestDirectCard(list, visible) {
  const source = highestDirect(visible, Number(prefs.preferQuality) || 0);
  if (!source) return;
  const q = directQuality(source);
  const card = add(list,"article");
  card.className = "recommended-source";
  add(card,"small",q.lines ? "Nguồn tệp trực tiếp ưu tiên" : "Nguồn tệp trực tiếp duy nhất");
  add(card,"h2",(q.lines ? q.lines + "p · " : "") + source.type.toUpperCase());
  add(card,"small",q.lines ? (q.w && q.h ? q.w + " × " + q.h + " · " : "") +
    "Xếp theo độ phân giải quan sát được" : "Chưa biết độ phân giải");
  if (source.size) add(card,"small",mb(source.size));
  const row=add(card,"div"); row.className="row";
  btn(row,"Tải tệp này",async () => {
    await request("download",source,{title:titleOf(source),quality:"auto"});
    await reload();
  },true).disabled=active(jobs[source.id]?.state);
  btn(row,"Sao chép link",async () => {
    await navigator.clipboard.writeText(source.url);
    notify("Đã sao chép link tệp trực tiếp.");
  });
}
// YouTube playback inspector. Uses only public page URL and video-element data.
const YOUTUBE_STUDIO = "https://studio.youtube.com/";
const YOUTUBE_HELP_UPLOAD = "https://support.google.com/youtube/answer/56100";
const YOUTUBE_HELP_OFFLINE = "https://support.google.com/youtube/answer/11977233";
let youtubeInfoBox = null;
function youtubeDetails(box) {
  box.replaceChildren();
  const page = youtubePage(tab.url);
  if (!page) return;
  const p = playback?.player;
  const title = add(box, "h2", (playback?.title || tab.title || "YouTube").replace(/\s+-\s+YouTube$/, ""));
  title.className = "media-page-title";
  const grid = add(box, "div");
  grid.className = "info-grid";
  const detected = p ? "Đã thấy trình phát video" : "Đang chờ video";
  const state = p?.ended ? "Đã kết thúc" : p?.playing ? "Đang phát" : p ? "Tạm dừng" : "Chưa phát";
  const duration = p?.live ? "Live" : p?.duration > 0 ? clock(Math.floor(p.duration)) : "Chưa rõ";
  const width = p?.width > 0 ? p.width : 0, height = p?.height > 0 ? p.height : 0;
  const res = width && height ? width + " × " + height + " (" + Math.min(width,height) + "p)" : "Chưa rõ";
  const rows = [
    ["Phát hiện", detected], ["Trạng thái", state],
    ["Thời lượng", duration], ["Độ phân giải đang phát", res],
    ["Vị trí phát", p && p.position != null ? clock(Math.floor(p.position)) : "Chưa rõ"],
    ["Loại trang", page.kind],
  ];
  if(page.id) rows.push(["Video ID",page.id]);
  for(const [label,value] of rows) {
    const cell = add(grid,"div");
    add(cell,"small",label);
    add(cell,"b",value);
  }
  if(p?.duration > 0 && Number.isFinite(p.position)) {
    const progress = add(box,"progress");
    progress.max = p.duration;
    progress.value = Math.min(Math.max(p.position,0),p.duration);
    progress.setAttribute("aria-label","Tiến độ phát video");
  }
  add(box,"small","Độ phân giải đang phát phụ thuộc cài đặt chất lượng của trình phát, không phải danh sách định dạng tải.");
}
function youtubeCard(list) {
  $("state").textContent = "● YouTube";
  $("count").textContent = "";
  const section = add(list,"article");
  section.className = "page-information youtube-inspector";
  youtubeInfoBox = add(section,"div");
  youtubeDetails(youtubeInfoBox);
  btn(section,"Cập nhật thông tin",async ()=>{ await refreshYouTube(); });
  const download = add(list,"article");
  download.className = "youtube-downloads";
  add(download,"h2","Tải qua YouTube");
  add(download,"p","Video đã tải lên kênh của bạn: mở YouTube Studio, chọn Nội dung rồi dùng tùy chọn Tải xuống.");
  btn(download,"Mở YouTube Studio",()=>chrome.tabs.create({url:YOUTUBE_STUDIO}),true);
  btn(download,"Hướng dẫn tải video của mình",()=>chrome.tabs.create({url:YOUTUBE_HELP_UPLOAD}));
  add(download,"p","Xem offline: sử dụng nút Tải xuống trên YouTube khi tài khoản và video hỗ trợ. Bản lưu offline không phải tệp MP4/M4A xuất ra ngoài.");
  btn(download,"Hướng dẫn xem offline",()=>chrome.tabs.create({url:YOUTUBE_HELP_OFFLINE}));
  add(download,"small","Không trích xuất URL luồng Video/Audio của YouTube; tệp media trực tiếp được tải ở các nguồn tương thích.");
}
let youtubeRefreshing = false;
async function refreshYouTube() {
  if (youtubeRefreshing || !youtubePage(tab?.url)) return;
  youtubeRefreshing = true;
  try {
    const original = tab.url;
    await readPlayback();
    if (original !== tab.url) { await reload(); return; }
    if (youtubeInfoBox?.isConnected) youtubeDetails(youtubeInfoBox);
  } finally { youtubeRefreshing = false; }
}
function providerCard(list, site) {
  if (youtubePage(tab.url)) return youtubeCard(list);
  $("state").textContent = "● " + site.name;
  $("count").textContent = "";
  const a = add(list, "article");
  if (site.paused) {
    a.remove();
    pageInfo(list,true);
    return;
  }
  add(a, "h2", site.name + " — tải offline trong ứng dụng được hỗ trợ");
  add(
    a,
    "p",
    "Tiện ích không tải hoặc ghi hình nội dung của " +
      site.name +
      ". Để xem khi không có mạng, dùng nút tải trong ứng dụng " +
      site.name +
      " trên thiết bị được hỗ trợ, tùy phim, gói và khu vực.",
  );
  const row = add(a, "div");
  row.className = "row";
  btn(
    row,
    "Cách xem offline",
    () => chrome.tabs.create({ url: site.help }),
    true,
  );
  add(
    a,
    "p",
    "Thiết bị được hỗ trợ có thể thay đổi. Trang trợ giúp chính thức luôn là thông tin mới nhất.",
  );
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
  youtubeInfoBox = null;
  const site = PROVIDERS[providerOf(tab?.url)];
  $("record").hidden = !!site;
  $("refresh").hidden = !!site || !$("panel").hidden;
  $("version").textContent = "v" + chrome.runtime.getManifest().version;
  if (site) return providerCard(list, site);
  const visible = items.filter(
    (x) =>
      !excludedItem(x) &&
      (!x.group ||
        !items.some((y) => y.id === x.group) ||
        active(jobs[x.id]?.state)),
  );
  pageInfo(list);
  bestDirectCard(list,visible);
  visible.sort(
    (a, b) =>
      (b.player?.duration || 0) - (a.player?.duration || 0) ||
      (b.player?.area || 0) - (a.player?.area || 0) ||
      stream(b) - stream(a) ||
      inParts(a) - inParts(b) ||
      soundOnly(a) - soundOnly(b) ||
      (b.size || 0) - (a.size || 0),
  );
  const audios = visible.filter(soundOnly);
  const videos = visible.filter((x) => !isSub(x) && !soundOnly(x));
  // Subtitles are offered inside the video of the same frame.
  const shown = visible.filter(
    (x) => !soundOnly(x) && (!isSub(x) || !videos.some((y) => y.frame === x.frame) || jobs[x.id]),
  );
  // What is playing or was started comes first. Everything else is one click away.
  let main = shown.filter((x) => !isSub(x) && (x.player || jobs[x.id]));
  if (!main.length) main = shown.slice(0, 1);
  // The user pressed the button of this video on the page.
  const chosen = shown.find((x) => x.id === focused);
  if (chosen) main = [chosen];
  const rest = shown.filter((x) => !main.includes(x));
  $("state").textContent = $("enabled").checked
    ? "● Đang theo dõi"
    : "○ Đã tạm dừng";
  $("count").textContent = [videos.length && videos.length + " nguồn video", audios.length && audios.length + " nguồn audio"].filter(Boolean).join(" · ");
  if (!shown.length && !audios.length) {
    const empty = add(list, "div");
    empty.className = "empty";
    add(empty, "strong", "Chưa thấy video");
    add(
      empty,
      "p",
      $("enabled").checked
        ? "Bấm phát video trên trang, chờ vài giây rồi bấm Quét lại."
        : "Bật Tự động phát hiện video trong Cài đặt để tiếp tục.",
    );
    if ($("enabled").checked)
      btn(empty, "Quét lại", () => $("refresh").onclick(), true);
  }
  const unknown = segments.some(
    (s) =>
      !s.endsWith("|own") &&
      !items.some((x) => stream(x) && String(x.frame) === s.split("|")[0]),
  );
  main.forEach((x) => card(x, list));
  if (rest.length) {
    const more = add(list, "details");
    more.className = "more";
    more.open = moreOpen;
    more.ontoggle = () => (moreOpen = more.open);
    add(more, "summary", "Nguồn khác (" + rest.length + ")");
    rest.slice(0, limit).forEach((x) => card(x, more));
    if (rest.length > limit)
      btn(more, "Xem thêm", () => {
        limit += 15;
        render();
      });
  }
  if (audios.length) {
    const section = add(list, "details");
    section.className = "more";
    section.open = true;
    add(section, "summary", "Âm thanh (" + audios.length + ")");
    audios.forEach((x) => card(x, section));
  }
  if (unknown)
    add(
      list,
      "p",
      "Trang còn phát một luồng chưa tải được. Tải lại trang rồi phát lại để tìm danh sách phát.",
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
  items = (data.items || []).filter((x) => !excludedItem(x));
  segments = data.segments || [];
  names = data.names || {};
  const records = await S.get(
    items.flatMap((x) => ["job:" + x.id, "subs:" + x.id]),
  );
  exportsBy = Object.fromEntries(
    items.map((x) => [x.id, records["subs:" + x.id]]),
  );
  jobs = Object.fromEntries(items.map((x) => [x.id, records["job:" + x.id]]));
  render();
}
async function sync() {
  await request("sync");
  await reload();
}
// Automatically analyze a few observed compatible playlists when the popup opens.
// Never scan a provider-excluded tab, and do not request child media segments.
const analyzedAutomatically = new Set();
let autoReading = false;
async function autoQualities() {
  if (autoReading || providerOf(tab.url) || !$("enabled").checked || analyzedAutomatically.size >= 3) return;
  const eligible = items.filter(x => stream(x) && !x.analysis && !x.group &&
    !excludedItem(x) && !x.unverified && !x.blockedByPlayer && !pastExpiry(x.url) &&
    !analyzedAutomatically.has(x.id));
  eligible.sort((a,b) => (b.player?.area || 0)-(a.player?.area || 0));
  autoReading = true;
  try {
  for (const x of eligible.slice(0,3-analyzedAutomatically.size)) {
    analyzedAutomatically.add(x.id);
    try { await readQualities(x); }
    catch (e) {
      if (problem(e) === "ERR_DRM_PROTECTED") await request("block",x).catch(() => {});
    }
  }
  if (eligible.length) await reload();
  } finally { autoReading = false; }
}
const LANGUAGES = "vi en zh ja ko th fr de es pt ru id hi ar".split(" ");
async function init() {
  // A window opened from the button on the page names its tab.
  const from = /^#\d+$/.test(location.hash) && Number(location.hash.slice(1));
  if (from) tab = await chrome.tabs.get(from);
  else [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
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
  for (const id of ["preferSubs"]) {
    add($(id), "option", "Theo nguồn").value = "";
    for (const lang of LANGUAGES)
      add($(id), "option", languageName(lang)).value = lang;
  }
  prefs = await L.get({
    enabled: true,
    ttl: 60,
    limit: 200,
    smart: true,
    floating: true,
    badge: true,
    notify: false,
    visibleOnly: true,
    minDuration: 5,
    allow: "",
    block: "",
    preferQuality: "auto",
    preferSubs: "",
  });
  for (const [id, value] of Object.entries(prefs)) {
    const el = $(id),
      field = el.type === "checkbox" ? "checked" : "value";
    el[field] = value;
    el.onchange = async () => {
      try {
        // Chrome asks the user. This must be the first step after the click.
        if (id === "notify" && el.checked)
          el.checked = await chrome.permissions.request({
            permissions: ["notifications"],
          });
        if (!el.reportValidity()) {
          el[field] = (await L.get(id))[id] ?? value;
          return;
        }
        prefs[id] =
          field === "checked"
            ? el.checked
            : typeof value === "number"
              ? Number(el.value)
              : el.value;
        await L.set({ [id]: prefs[id] });
        if (id === "enabled" && !el.checked) await request("disable");
        await reload();
      } catch {
        fail(Error("ERR_STORAGE_FAILED"));
      }
    };
  }
  bind($("blockSite"), async () => {
    const host = new URL(tab.url).hostname.replace(/^www\./, "");
    const list = $("block").value.split(/\s+/).filter(Boolean);
    if (!list.includes(host)) list.push(host);
    $("block").value = list.join("\n");
    await $("block").onchange();
    notify("Đã tắt gợi ý trên " + host + ".");
  });
  $("settings").onclick = () => {
    $("prefs").hidden = !$("prefs").hidden;
    $("settings").setAttribute("aria-expanded", String(!$("prefs").hidden));
  };
  bind($("saveLinks"), async () => {
    const { text, count } = await request("links");
    saveTxt("VSD-Links", text);
    notify("Đã lưu " + count + " link vào Downloads.");
  });
  bind($("refresh"), async () => {
    await sync();
    const scan = await request("scan");
    await reload();
    await readPlayback();
    await reload();
    await autoQualities();
    notify(
      scan.matched || items.length
        ? "Đã cập nhật danh sách."
        : scan.visible
          ? "Thấy video nhưng chưa có liên kết tải. Tải lại trang rồi phát lại."
          : "Chưa thấy video trên trang. Hãy bấm phát trước.",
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
      timer = setTimeout(async () => { try { await reload(); await autoQualities(); } catch(e) { fail(e); } }, 180);
    }
    for (const x of items) {
      const j =
        changes["job:" + x.id]?.newValue || changes["subs:" + x.id]?.newValue;
      if (!j) continue;
      if (j.state === "completed")
        notify(j.rows ? "Đã lưu phụ đề." : "Đã tải xong tệp.");
      clearTimeout(timer);
      timer = setTimeout(() => reload().catch(fail), 80);
    }
  });
  const { focus } = await S.get("focus");
  const wanted =
    focus?.tab === tab.id && Date.now() - focus.at < 60000 && focus;
  if (wanted) {
    focused = wanted.id;
    if (wanted.title) titles.set(wanted.id, wanted.title);
    await S.remove("focus");
  }
  await readPlayback();
  await sync();
  // Reads the video tags already on the page. Sends nothing over the network.
  if (
    $("enabled").checked &&
    !providerOf(tab.url) &&
    (await request("scan").catch(() => 0))
  )
    await reload();
  await autoQualities();
  // Refresh as quality changes or YouTube performs same-tab navigation.
  // This timer exists only while the popup is open and visible.
  if (youtubePage(tab.url)) {
    setInterval(() => {
      if (!document.hidden && $("enabled").checked) refreshYouTube().catch(fail);
    }, 2000);
  }
}
init().catch(fail);
