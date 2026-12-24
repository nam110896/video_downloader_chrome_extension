function bestVariant(variants = []) {
  return variants
    .filter((v) => !v.disabled)
    .sort(
      (a, b) =>
        (Number(b.height) || 0) - (Number(a.height) || 0) ||
        (Number(b.bandwidth) || 0) - (Number(a.bandwidth) || 0),
    )[0];
}
function parseMedia(type, text) {
  const variants = [],
    tracks = [],
    children = [];
  let blocked = "",
    kind = "DASH";
  if (type === "hls") {
    if (!text.trimStart().startsWith("#EXTM3U"))
      throw Error("Playlist HLS không hợp lệ");
    if (/^#EXT-X-(SESSION-)?KEY:(?!METHOD=NONE(?:,|$))/im.test(text))
      throw Error("Luồng được bảo vệ hoặc mã hóa");
    for (const line of text.split(/\r?\n/)) {
      // A quoted value may contain commas, for example in a URI.
      const attr = (k) => {
        const m = line.match(new RegExp("[:,]" + k + '=(?:"([^"]*)"|([^,]*))'));
        return m?.[1] || m?.[2];
      };
      if (line.startsWith("#EXT-X-STREAM-INF:")) {
        const [w, h] = (attr("RESOLUTION") || "").split("x").map(Number);
        const bandwidth =
          Number(attr("AVERAGE-BANDWIDTH") || attr("BANDWIDTH")) || 0;
        variants.push({
          id: String(variants.length),
          width: w || 0,
          height: h || 0,
          bandwidth,
          label:
            (h ? h + "p" : "Video") +
            " · " +
            Math.round(bandwidth / 1000) +
            " kb/s",
        });
      }
      if (line.startsWith("#EXT-X-MEDIA:") && attr("URI"))
        children.push(attr("URI"));
      if (line.startsWith("#EXT-X-MEDIA:"))
        tracks.push(
          [attr("TYPE"), attr("NAME"), attr("LANGUAGE")]
            .filter(Boolean)
            .join(" · "),
        );
    }
    kind = variants.length ? "Master HLS" : "Playlist HLS";
    if (variants.length)
      children.push(
        ...text
          .split(/\r?\n/)
          .map((t) => t.trim())
          .filter((t) => t && !t.startsWith("#")),
      );
    else if (!text.includes("#EXT-X-ENDLIST"))
      blocked = "Chỉ hỗ trợ video đã kết thúc.";
    else if (
      /^#EXT-X-(BYTERANGE|DISCONTINUITY|GAP|PART|PART-INF|PRELOAD-HINT)(?=:|\s|$)|^#EXT-X-MAP:.*BYTERANGE/m.test(
        text,
      )
    )
      blocked = "Chưa hỗ trợ HLS chia byte hoặc ngắt quãng.";
    if (!variants.length)
      variants.push({ id: "0", label: "HLS · Chất lượng nguồn" });
  } else {
    if (/<!DOCTYPE/i.test(text)) throw Error("XML không hỗ trợ");
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.documentElement.localName !== "MPD")
      throw Error("MPD không hợp lệ");
    if (doc.getElementsByTagNameNS("*", "ContentProtection").length)
      throw Error("DASH có ContentProtection");
    if (
      doc.documentElement.getAttribute("type") === "dynamic" ||
      doc.getElementsByTagNameNS("*", "Period").length !== 1
    )
      blocked = "Chỉ hỗ trợ DASH tĩnh có một Period.";
    // Companion merges SegmentTemplate from MPD, Period, AdaptationSet and Representation.
    const supported = (node) => {
      let media = false,
        init = false;
      for (; node; node = node.parentElement)
        for (const t of node.children)
          if (t.localName === "SegmentTemplate") {
            media ||= t.hasAttribute("media");
            init ||= t.hasAttribute("initialization");
          }
      return media && init;
    };
    let audio;
    for (const r of doc.getElementsByTagNameNS("*", "Representation")) {
      const get = (k) =>
        r.getAttribute(k) || r.parentElement.getAttribute(k) || "";
      const kind = get("contentType") || get("mimeType").split("/")[0];
      const label = [
        get("height") ? get("height") + "p" : kind,
        get("lang"),
        Math.round(+get("bandwidth") / 1000) + " kb/s",
      ]
        .filter(Boolean)
        .join(" · ");
      if (kind === "video" || get("height"))
        variants.push({
          id: r.getAttribute("id") || "",
          width: Number(get("width")) || 0,
          height: Number(get("height")) || 0,
          bandwidth: Number(get("bandwidth")) || 0,
          label,
          disabled: !supported(r),
        });
      else {
        tracks.push(label);
        if (kind === "audio") audio ??= r;
      }
    }
    if (audio && !supported(audio))
      blocked ||= "Âm thanh DASH không dùng SegmentTemplate được hỗ trợ.";
  }
  if (!variants.some((v) => !v.disabled))
    blocked ||= "Không có video với SegmentTemplate được hỗ trợ.";
  if (variants.length > 100 || tracks.length > 100 || children.length > 300)
    throw Error("ERR_UNSUPPORTED_FORMAT");
  return {
    variants,
    tracks: tracks.map((s) => s.slice(0, 140)),
    children,
    kind,
    blocked,
  };
}
function toSrt(text) {
  const cues = [];
  for (const block of text.replace(/\r/g, "").split(/\n[ \t]*\n/)) {
    const lines = block.split("\n");
    if (/^(NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const m = lines[i].match(
      /^((?:\d+:)?\d\d:\d\d\.\d{3})\s+-->\s+((?:\d+:)?\d\d:\d\d\.\d{3})/,
    );
    if (!m) throw Error("Mốc thời gian VTT không hợp lệ");
    const time = (t) =>
      (t.split(":").length === 2 ? "00:" : "") + t.replace(".", ",");
    cues.push(
      [
        cues.length + 1,
        time(m[1]) + " --> " + time(m[2]),
        ...lines.slice(i + 1),
      ].join("\r\n"),
    );
  }
  if (!cues.length) throw Error("Không có câu phụ đề");
  return cues.join("\r\n\r\n") + "\r\n";
}
async function readSource(url, observed = () => {}) {
  const res = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(15000),
  });
  observed(res.status);
  if (!res.ok)
    throw Error("HTTP " + res.status + " · Hãy phát lại để lấy nguồn mới.");
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let size = 0,
    text = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) return text + decoder.decode();
    if ((size += value.length) > 4194304) {
      await reader.cancel();
      throw Error("Tệp vượt 4 MB");
    }
    text += decoder.decode(value, { stream: true });
  }
}
async function checkVideo(url) {
  const res = await fetch(url, {
    headers: { Range: "bytes=0-1048575" },
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    if (res.body) {
      const errorReader = res.body.getReader();
      try {
        const { value } = await errorReader.read();
        if (
          value &&
          new TextDecoder()
            .decode(value.slice(0, 4096))
            .includes("UserProjectAccountProblem")
        )
          throw Error("ERR_STORAGE_PROVIDER");
      } finally {
        await errorReader.cancel();
      }
    }
    throw Error("HTTP " + res.status + " · Không thể kiểm tra video");
  }
  const reader = res.body.getReader();
  let data = "";
  try {
    while (data.length < 1048576) {
      const { done, value } = await reader.read();
      if (done) break;
      data += new TextDecoder("latin1").decode(value);
    }
  } finally {
    await reader.cancel();
  }
  if (/pssh|encv|enca|<ContentProtection/.test(data))
    throw Error("Có dấu hiệu mã hóa. Đã dừng tải.");
  if (!data || /^\s*(?:<|#EXTM3U)/.test(data))
    throw Error("Phản hồi không phải video trực tiếp");
}
