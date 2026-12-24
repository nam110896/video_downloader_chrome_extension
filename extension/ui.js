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
  focused = "";
const titles = new Map();
let names = {};
// Video files playing inside the popup, so the user sees what a source is.
const previews = new Map();
const asked = new Set();
const PLAIN =
  /^(facebook|instagram|tiktok|watch|reels?|x|twitter|reddit|google drive)?$/i;
// The post, the file, or the page. A page that only says "Facebook" does not
// tell videos apart, so length and id are added.
function titleOf(x) {
  const tag = mediaTag(x.url);
  const known = titles.get(x.id) || x.title || names[tag?.video] || x.name;
  if (known) return known;
  const page = String(tab.title || "")
    .replace(/^\(\d+\+?\)\s*/, "")
    .replace(/\s+[-|·]\s+(Facebook|Google Drive)$/i, "")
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
  const f = j.failure;
  if (j.error) add(box, "p", describe(j.error, f)).className = "error";
  if (f) {
    const backend = j.native ? "companion" : "chrome";
    const { task } = j;
    const facts = failureFacts(f, { type: x.type, backend, task });
    add(box, "small", facts).className = "facts";
  }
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
  if (j.apart)
    add(
      box,
      "p",
      "Đã lưu hai tệp hình và tiếng riêng. Mở Companion 1.15.0 rồi bấm Ghép tệp để có một tệp MP4.",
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
  // The Companion can pause only while it is fetching segments.
  if (j.native && j.state === "downloading")
    btn(row, j.stats?.paused ? "Tiếp tục" : "Tạm dừng", () =>
      request(j.stats?.paused ? "resume" : "pause", x),
    );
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
  const site = adapterFor(tab.url && new URL(tab.url).hostname);
  const wish = Number(prefs.preferQuality) || 0;
  const list = (x.analysis?.variants || []).filter((v) => !v.disabled);
  const fits = list.filter((v) => linesOf(v) && linesOf(v) <= wish);
  const pick = fits.length
    ? bestVariant(fits)
    : list.filter(linesOf).sort((a, b) => linesOf(a) - linesOf(b))[0];
  const same = (t) =>
    prefs.preferAudio && t.lang?.split("-")[0] === prefs.preferAudio;
  return {
    wanted: !!wish,
    quality: (wish && pick?.id) || "auto",
    audio: site.getAudioTracks(x).find(same)?.id || "auto",
  };
}
const CAPABILITY = {
  AVAILABLE: "Tải được",
  REQUIRES_MUXING: "Tải được · Hình và tiếng riêng, sẽ tự ghép",
  UNSUPPORTED: "Chưa hỗ trợ nguồn này",
  DRM_PROTECTED: "Có dấu hiệu bảo vệ, không tải",
  ACCESS_DENIED: "Máy chủ từ chối",
  UNKNOWN: "Chưa kiểm tra",
};
async function readQualities(x) {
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
const OWN_FORMAT =
  "Video này đang phát bằng định dạng riêng của YouTube, không có tệp hay playlist để tải. Video do bạn đăng có thể tải bằng YouTube Studio.";
function youtubeHelp(parent) {
  let host;
  try {
    host = new URL(tab.url).hostname;
  } catch {
    return;
  }
  if (adapterFor(host).name !== "youtube") return;
  const row = add(parent, "div");
  row.className = "row";
  btn(row, "Video của tôi · YouTube Studio", () =>
    chrome.tabs.create({ url: "https://studio.youtube.com/" }),
  );
  btn(row, "Hướng dẫn tải chính thức", () =>
    chrome.tabs.create({
      url: "https://support.google.com/youtube/answer/56100/",
    }),
  );
}
const soundOnly = (x) => mediaTag(x.url)?.part === "audio";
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
      : lasting(v?.duration || tag?.seconds || x.drive?.duration),
    prefs.autoMerge && !isSub(x) && soundFor(x, items)
      ? "Hình và tiếng riêng, sẽ tự ghép"
      : TAG_PARTS[tag?.part],
    !isSub(x) && inParts(x) && "Chỉ là một phần của video",
    x.size && !stream(x) && mb(x.size),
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
  if (x.blockedByPlayer) {
    add(a, "p", messages.ERR_DRM_PROTECTED);
    return;
  }
  const site = adapterFor(tab.url && new URL(tab.url).hostname);
  const { state } = site.getDownloadCapability(x, null, job);
  if (!isSub(x) && !job && x.id === focused)
    add(
      a.querySelector(".status"),
      "small",
      state === "REQUIRES_MUXING" && !prefs.autoMerge
        ? "Tải được · Chỉ lưu hình vì đã tắt tự ghép tiếng"
        : CAPABILITY[state],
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
  let link = () => x.url;
  const start = async (options = {}) => {
    await request("download", x, {
      title: titleOf(x),
      ...(isSub(x) ? {} : subtitleOption(x)),
      ...options,
    });
    await reload();
  };
  if (x.drive) link = driveCard(a, x, row, start, job, again);
  else if (stream(x)) {
    const data = x.analysis;
    const sounds = site.getAudioTracks(x);
    const wish = preferred(x);
    if (sounds.length > 1) {
      const pickSound = document.createElement("select");
      a.insertBefore(pickSound, row);
      pickSound.setAttribute("aria-label", "Track tiếng");
      add(pickSound, "option", "Tiếng · Tự động (mặc định của nguồn)").value =
        "auto";
      for (const s of sounds)
        add(
          pickSound,
          "option",
          [
            "Tiếng",
            s.lang && languageName(s.lang),
            s.name || (!s.lang && "Track " + s.id),
          ]
            .filter(Boolean)
            .join(" · "),
        ).value = s.id;
      pickSound.value = sounds.some((s) => s.id === voices.get(x.id))
        ? voices.get(x.id)
        : wish.audio;
      pickSound.onchange = () => voices.set(x.id, pickSound.value);
      pickSound.hidden = !!busy;
    }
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
          (best?.height
            ? qualityName(best) + " (cao nhất)"
            : "Chất lượng cao nhất"),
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
      const wanted = choices.get(x.id) || wish.quality;
      sel.value = data.variants.some((v) => v.id === wanted && !v.disabled)
        ? wanted
        : "auto";
      selection = sel.value;
      sel.onchange = () => {
        selection = sel.value;
        choices.set(x.id, sel.value);
      };
      sel.hidden = !!busy;
      if (data.tracks.length) add(info, "small", data.tracks.join(" • "));
      if (data.blocked) add(a, "p", data.blocked).className = "error";
    } else {
      if (data?.blocked) add(a, "p", data.blocked).className = "error";
    }
    btn(
      row,
      again || "Tải MP4",
      async () => {
        // A wish can be met only when the playlist is known.
        if (!data && (wish.wanted || prefs.preferAudio)) {
          await analyzeSource(x);
          const { quality, audio } = preferred(
            items.find((y) => y.id === x.id) || x,
          );
          return start({ quality, audio });
        }
        return start({
          quality: selection,
          audio: sounds.some((s) => s.id === voices.get(x.id))
            ? voices.get(x.id)
            : wish.audio,
        });
      },
      !done,
    ).disabled = !!data?.blocked || busy;
    btn(data ? tools : row, data ? "Đọc lại" : "Chọn chất lượng", () =>
      analyzeSource(x),
    ).disabled = busy;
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
  btn(row, "Copy link", async () => {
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
function driveCard(a, x, row, start, job, again) {
  const busy = active(job?.state);
  const { state, error, pending, ready, size, note, status, unscanned } =
    driveAccess(x.access);
  const list = driveChoices(x.drive.streams);
  if (!ready) {
    add(
      a,
      "p",
      pending ? "Đang hỏi Google về quyền tải tệp này…" : describe(error),
    ).className = pending || state === DRIVE.UNKNOWN ? "" : "error";
    if (note || status)
      add(a, "small", "Google: " + (note || "HTTP " + status));
    const facts = [
      x.drive.duration && clock(x.drive.duration),
      list.map((c) => (c.lines ? c.lines + "p" : "tiếng")).join(", "),
    ].filter(Boolean);
    if (state === DRIVE.UNKNOWN && facts.length)
      add(a, "small", "Thông tin tìm thấy: " + facts.join(" · "));
    btn(row, "Tải video", () => {}, true).disabled = true;
    btn(row, "Kiểm tra lại", () => request("drive", x).then(reload));
    btn(row, "Mở trong Drive", () =>
      chrome.tabs.create({ url: driveAddress("view", x.drive) }),
    );
    return () => driveAddress("view", { ...x.drive, user: "" });
  }
  const sel = document.createElement("select");
  a.insertBefore(sel, row);
  sel.setAttribute("aria-label", "Chất lượng video");
  sel.hidden = busy;
  add(
    sel,
    "option",
    ["Tệp gốc", size && mb(size), "đủ hình và tiếng"]
      .filter(Boolean)
      .join(" · "),
  ).value = "original";
  for (const c of list)
    add(
      sel,
      "option",
      [c.label, c.size && mb(c.size)].filter(Boolean).join(" · "),
    ).value = c.id;
  const wish = Number(prefs.preferQuality) || 0;
  const liked = wish && list.find((c) => c.lines && c.lines <= wish)?.id;
  const wanted = choices.get(x.id) || liked || "original";
  sel.value = list.some((c) => c.id === wanted) ? wanted : "original";
  sel.onchange = () => choices.set(x.id, sel.value);
  if (unscanned && !busy)
    add(a, "small", "Google chưa quét virus tệp gốc vì tệp lớn.");
  btn(
    row,
    again || "Tải video",
    () => start({ quality: sel.value }),
    job?.state !== "completed",
  ).disabled = busy;
  // The link of the chosen version. A pair has two links.
  return () =>
    sel.value === "original"
      ? driveAddress("download", { ...x.drive, user: "" })
      : list
          .find((c) => c.id === sel.value)
          .parts.map((p) => p.url)
          .join("\n");
}
function providerCard(list, site) {
  $("state").textContent = "● " + site.name;
  $("count").textContent = "";
  const a = add(list, "article");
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
  const site = PROVIDERS[providerOf(tab?.url)];
  $("record").hidden = !!site;
  $("refresh").hidden = !!site || !$("panel").hidden;
  $("version").textContent = "v" + chrome.runtime.getManifest().version;
  if (site) return providerCard(list, site);
  const visible = withoutParts(items).filter(
    (x) =>
      !x.group ||
      !items.some((y) => y.id === x.group) ||
      active(jobs[x.id]?.state),
  );
  visible.sort(
    (a, b) =>
      (b.player?.duration || 0) - (a.player?.duration || 0) ||
      (b.player?.area || 0) - (a.player?.area || 0) ||
      stream(b) - stream(a) ||
      inParts(a) - inParts(b) ||
      soundOnly(a) - soundOnly(b) ||
      (b.drive ? b.at : 0) - (a.drive ? a.at : 0) ||
      (b.size || 0) - (a.size || 0),
  );
  const videos = visible.filter((x) => !isSub(x));
  // Subtitles are offered inside the video of the same frame.
  const shown = visible.filter(
    (x) => !isSub(x) || !videos.some((y) => y.frame === x.frame) || jobs[x.id],
  );
  // What is playing or was started comes first. Everything else is one click away.
  let main = shown.filter(
    (x) => !isSub(x) && (x.player || x.drive || jobs[x.id]),
  );
  if (!main.length) main = shown.slice(0, 1);
  // The user pressed the button of this video on the page.
  const chosen = shown.find((x) => x.id === focused);
  if (chosen) main = [chosen];
  const rest = shown.filter((x) => !main.includes(x));
  $("state").textContent = $("enabled").checked
    ? "● Đang theo dõi"
    : "○ Đã tạm dừng";
  $("count").textContent = videos.length ? videos.length + " nguồn video" : "";
  const own = segments.some((s) => s.endsWith("|own"));
  if (!shown.length) {
    const empty = add(list, "div");
    empty.className = "empty";
    add(
      empty,
      "strong",
      own ? "Trang không đưa ra link tải" : "Chưa thấy video",
    );
    add(
      empty,
      "p",
      $("enabled").checked
        ? own
          ? OWN_FORMAT
          : "Bấm phát video trên trang, chờ vài giây rồi bấm Quét lại."
        : "Bật Tự động phát hiện video trong Cài đặt để tiếp tục.",
    );
    if ($("enabled").checked)
      btn(empty, "Quét lại", () => $("refresh").onclick(), true);
    youtubeHelp(empty);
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
  items = data.items || [];
  segments = data.segments || [];
  names = data.names || {};
  for (const x of items)
    if (
      x.drive &&
      !driveAccess(x.access).ready &&
      !asked.has(x.id) &&
      asked.size < 10
    ) {
      asked.add(x.id);
      // The stored answer redraws the card.
      request("drive", x).catch(fail);
    }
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
function outdated(version) {
  const own = chrome.runtime.getManifest().version;
  return version === own
    ? ""
    : "Companion (" +
        (version || "bản cũ") +
        ") khác phiên bản với tiện ích (" +
        own +
        "). Vẫn tải được, nhưng nên thay cả hai thư mục bằng gói Full mới.";
}
// Say what is missing before the user presses download.
async function checkCompanion() {
  const id = $("list").querySelector("article")?.dataset.id;
  $("notice").hidden = true;
  // An MP4 on top downloads without it.
  if (!items.some((x) => x.id === id && stream(x))) return;
  if ((await S.get("companion")).companion) return;
  try {
    const old = outdated((await request("ping"))?.version);
    $("noticeText").textContent = old;
    $("notice").hidden = !old || !$("panel").hidden;
  } catch (e) {
    $("noticeText").textContent =
      problem(e) === "ERR_COMPANION_UPDATE"
        ? messages.ERR_COMPANION_UPDATE
        : "Video này cần Companion để tải. Chỉ cài một lần, khoảng một phút.";
    $("notice").hidden = !$("panel").hidden;
  }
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
  for (const id of ["preferAudio", "preferSubs"]) {
    add($(id), "option", "Theo nguồn").value = "";
    for (const lang of LANGUAGES)
      add($(id), "option", languageName(lang)).value = lang;
  }
  prefs = await L.get({
    enabled: true,
    ttl: 60,
    limit: 200,
    threads: 8,
    nameQuality: false,
    mkv: false,
    autoMerge: true,
    smart: true,
    floating: true,
    badge: true,
    notify: false,
    visibleOnly: true,
    minDuration: 5,
    allow: "",
    block: "",
    preferQuality: "auto",
    preferAudio: "",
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
  bind($("connect"), async () => {
    const { version } = await request("ping");
    $("notice").hidden = true;
    notify(outdated(version) || "Companion " + version + " đã kết nối.");
  });
  bind($("refresh"), async () => {
    await sync();
    const scan = await request("scan");
    await reload();
    await checkCompanion();
    notify(
      scan.matched || items.length
        ? "Đã cập nhật danh sách."
        : scan.visible
          ? "Thấy video nhưng chưa có liên kết tải. Tải lại trang rồi phát lại."
          : "Chưa thấy video trên trang. Hãy bấm phát trước.",
    );
  });
  bind($("noticeGuide"), openGuide);
  bind($("merge"), async () => {
    await request("merge");
    notify("Đã mở Companion. Chọn tệp hình và tệp tiếng trong cửa sổ đó.");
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
  await sync();
  // Reads the video tags already on the page. Sends nothing over the network.
  if (
    $("enabled").checked &&
    !providerOf(tab.url) &&
    (await request("scan").catch(() => 0))
  )
    await reload();
  await checkCompanion();
  // Pressing the button on the page is the request to list the qualities.
  const x = items.find((y) => y.id === focused);
  if (
    x &&
    stream(x) &&
    !x.analysis &&
    !x.unverified &&
    !x.blockedByPlayer &&
    !active(jobs[x.id]?.state)
  )
    await analyzeSource(x);
}
init().catch(fail);
