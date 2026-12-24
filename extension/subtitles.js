// Subtitle parsing and export. No DOM, so the service worker can use it.
// A cue is { start, end, text, speaker } with times in milliseconds.
const SUB_FORMATS = {
  srt: { label: "SRT", ext: "srt" },
  vtt: { label: "VTT", ext: "vtt" },
  plain: { label: "TXT · chỉ lời thoại", ext: "txt" },
  timed: { label: "TXT · kèm mốc giờ", ext: "txt" },
  structured: { label: "TXT · có cấu trúc", ext: "txt" },
  json: { label: "JSON", ext: "json" },
};
const TRACK_KINDS = {
  MANUAL_CAPTIONS: "thủ công",
  AUTO_GENERATED_CAPTIONS: "tạo tự động",
  TRANSLATED_CAPTIONS: "bản dịch",
  UNKNOWN: "",
};
function languageTag(value) {
  try {
    const [tag] = Intl.getCanonicalLocales(String(value || "").trim());
    return !tag || /^(und|mul|zxx|mis)\b/.test(tag) ? "" : tag;
  } catch {
    return "";
  }
}
function languageName(tag) {
  try {
    const name = new Intl.DisplayNames(["vi"], { type: "language" }).of(tag);
    return name === tag ? tag : name[0].toUpperCase() + name.slice(1);
  } catch {
    return tag;
  }
}
// Only what the source itself states. A plain name says nothing about the origin.
function trackKind(label) {
  const t = String(label || "").toLowerCase();
  if (/auto[- ]?translat|translated|bản dịch|dịch tự động/.test(t))
    return "TRANSLATED_CAPTIONS";
  if (/auto[- ]?generated|automatic|\basr\b|tự động|tạo tự động/.test(t))
    return "AUTO_GENERATED_CAPTIONS";
  if (/\bmanual\b|human|thủ công/.test(t)) return "MANUAL_CAPTIONS";
  return "UNKNOWN";
}
const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
Object.assign(entities, { nbsp: "\u00a0", lrm: "\u200e", rlm: "\u200f" });
function decodeText(t) {
  return t.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (all, k) => {
    if (k[0] !== "#") return Object.hasOwn(entities, k) ? entities[k] : all;
    const n = /^#x/i.test(k) ? parseInt(k.slice(2), 16) : Number(k.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
  });
}
function clockMs(t) {
  const m = String(t || "").match(
    /^(?:(\d+):)?([0-5]?\d):([0-5]?\d)(?:[.,](\d{1,3}))?$/,
  );
  if (!m) return null;
  const [h, min, s] = [m[1] || 0, m[2], m[3]].map(Number);
  return (
    ((h * 60 + min) * 60 + s) * 1000 + Number((m[4] || "0").padEnd(3, "0"))
  );
}
// VTT and SRT share one shape: blocks of lines with a timing line.
function parseBlocks(text, type) {
  const cues = [];
  let skipped = 0;
  const blocks = text
    .replace(/^\ufeff/, "")
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/);
  for (const block of blocks) {
    const lines = block.replace(/^\n+|\s+$/g, "").split("\n");
    if (!lines.join("").trim()) continue;
    if (
      type === "vtt" &&
      /^(WEBVTT|NOTE|STYLE|REGION|X-TIMESTAMP-MAP)\b/.test(lines[0]) &&
      !lines.some((l) => l.includes("-->"))
    )
      continue;
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) {
      // SRT text can contain an empty line. Keep it with its cue.
      if (type === "srt" && cues.length)
        cues.at(-1).text += "\n" + lines.join("\n");
      else skipped++;
      continue;
    }
    const m = lines[i].match(/^\s*(\S+)\s+-->\s+(\S+)/);
    const start = clockMs(m?.[1]),
      end = clockMs(m?.[2]);
    if (start === null || end === null || end < start) {
      skipped++;
      continue;
    }
    let body = lines.slice(i + 1).join("\n"),
      speaker = "";
    if (type === "vtt") {
      const voices = [...body.matchAll(/<v(?:\.[^\s>]*)?\s+([^>]+)>/g)];
      if (voices.length === 1) speaker = decodeText(voices[0][1]).trim();
      else
        body = body.replace(/<v(?:\.[^\s>]*)?\s+([^>]+)>/g, (_, n) => n + ": ");
      // Keep simple styling. Drop voice, class, ruby, language and time tags.
      body = body.replace(/<(?!\/?[ibu]>)[^>]*>/g, "");
    }
    cues.push({
      start,
      end,
      text: type === "vtt" ? decodeText(body) : body,
      speaker,
    });
  }
  return { cues, skipped };
}
function parseTtml(text) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text))
    throw Error("ERR_SUBTITLE_PARSE_FAILED");
  const cues = [],
    stack = [],
    agents = {};
  let skipped = 0,
    rate = 30,
    tick = 1,
    cue = null,
    agent = "",
    name = null;
  const time = (t) => {
    let m = String(t).match(/^(\d+(?:\.\d+)?)(h|ms|m|s|f|t)$/);
    if (m) {
      const unit = { h: 36e5, m: 6e4, s: 1e3, ms: 1, f: 1e3 / rate };
      return Math.round(m[1] * (unit[m[2]] ?? 1e3 / tick));
    }
    m = String(t).match(/^(\d+:\d\d:\d\d):(\d+(?:\.\d+)?)$/);
    if (m) return Math.round(clockMs(m[1]) + (m[2] * 1000) / rate);
    m = String(t).match(/^(\d+:\d\d:\d\d)(\.\d+)?$/);
    return m ? clockMs(m[1]) + Math.round(Number(m[2] || 0) * 1000) : null;
  };
  const token =
    /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([^\s/>]+)((?:"[^"]*"|'[^']*'|[^"'>])*?)(\/?)>|([^<]+)/g;
  for (const m of text.matchAll(token)) {
    if (m[3] === undefined) {
      const raw = m[1] ?? (m[6] === undefined ? "" : decodeText(m[6]));
      if (name !== null) name += raw;
      else if (cue) cue.text += raw.replace(/\s+/g, " ");
      continue;
    }
    const tag = m[3].split(":").pop();
    if (m[1] === undefined && m[2]) {
      const open = stack.pop();
      if (tag === "name" && agent) {
        agents[agent] = name.trim();
        name = null;
      }
      if (cue && open?.cue) {
        cue.text = cue.text.replace(/ *\n */g, "\n").trim();
        if (cue.start === null || cue.end === null || cue.end < cue.start)
          skipped++;
        else if (cue.text) cues.push(cue);
        cue = null;
      }
      continue;
    }
    const attrs = {};
    for (const [, k, a, b] of m[4].matchAll(
      /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
    ))
      attrs[k.split(":").pop()] = decodeText(a ?? b);
    if (tag === "tt") {
      const [n, d] = (attrs.frameRateMultiplier || "1 1").split(/\s+/);
      rate = (Number(attrs.frameRate) || 30) * (n / d || 1);
      tick = Number(attrs.tickRate) || 1;
    }
    if (tag === "agent") agent = attrs.id || "";
    if (tag === "name" && agent && !m[5]) name = "";
    if (tag === "br" && cue) cue.text += "\n";
    if (m[5]) continue;
    // Children are timed relative to their parent.
    const base = stack.at(-1)?.start || 0;
    const timed = attrs.begin !== undefined;
    const from = timed ? time(attrs.begin) : 0;
    const start = from === null ? null : base + from;
    const opens = !cue && ((tag === "p" && timed) || (tag === "span" && timed));
    if (opens) {
      const stop =
        attrs.end !== undefined ? time(attrs.end) : time(attrs.dur ?? "");
      cue = {
        start,
        end:
          stop === null
            ? null
            : (attrs.end !== undefined ? base : (start ?? 0)) + stop,
        text: "",
        speaker: attrs.agent || "",
      };
    }
    stack.push({ start: cue ? base : (start ?? 0), cue: opens });
  }
  for (const c of cues)
    c.speaker = Object.hasOwn(agents, c.speaker) ? agents[c.speaker] : "";
  return { cues, skipped };
}
function sniffSubtitle(text) {
  const t = text.replace(/^\ufeff/, "").trimStart();
  if (/^WEBVTT(\s|$)/.test(t)) return "vtt";
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<([\w-]+:)?tt[\s>]/.test(t))
    return "ttml";
  if (/^[^<{]*?\d\d:\d\d[.,]\d{1,3}\s+-->\s/.test(t.slice(0, 2000)))
    return "srt";
  return "";
}
function parseSubtitle(text) {
  const type = sniffSubtitle(text);
  if (!type) throw Error("ERR_SUBTITLE_PARSE_FAILED");
  const r = type === "ttml" ? parseTtml(text) : parseBlocks(text, type);
  return { ...r, type };
}
// Segments repeat a cue that crosses their border. Order stays by start time.
function mergeCues(cues) {
  const seen = new Set();
  return cues
    .filter((c) => {
      const k = JSON.stringify([c.start, c.end, c.speaker, c.text]);
      return !seen.has(k) && seen.add(k);
    })
    .sort((a, b) => a.start - b.start);
}
function stamp(ms, mark) {
  const p = (n, l = 2) => String(n).padStart(l, "0");
  return (
    [ms / 36e5, (ms / 6e4) % 60, (ms / 1e3) % 60]
      .map((n) => p(Math.floor(n)))
      .join(":") +
    mark +
    p(ms % 1000, 3)
  );
}
function exportCues(cues, format, lang = "") {
  const bare = (c) => c.text.replace(/<\/?[ibu]>/g, "").trim();
  const said = (c, text) => (c.speaker ? c.speaker + ": " : "") + text;
  // An empty line would end the cue early in SRT and VTT.
  const tight = (t) => t.replace(/\n[ \t]*(?=\n)/g, "").trim();
  if (format === "srt")
    return (
      cues
        .map((c, i) =>
          [
            i + 1,
            stamp(c.start, ",") + " --> " + stamp(c.end, ","),
            ...said(c, tight(c.text)).split("\n"),
          ].join("\r\n"),
        )
        .join("\r\n\r\n") + "\r\n"
    );
  if (format === "vtt") {
    const safe = (t) =>
      t
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/&lt;(\/?[ibu])&gt;/g, "<$1>");
    return (
      "WEBVTT\n" +
      (lang ? "Language: " + lang + "\n" : "") +
      "\n" +
      cues
        .map(
          (c) =>
            stamp(c.start, ".") +
            " --> " +
            stamp(c.end, ".") +
            "\n" +
            (c.speaker ? "<v " + safe(c.speaker) + ">" : "") +
            safe(tight(c.text)),
        )
        .join("\n\n") +
      "\n"
    );
  }
  const spoken = cues.filter(bare);
  if (format === "plain")
    return spoken.map((c) => said(c, bare(c))).join("\r\n") + "\r\n";
  if (format === "timed")
    return (
      spoken
        .map((c) => "[" + stamp(c.start, ".") + "] " + said(c, bare(c)))
        .join("\r\n") + "\r\n"
    );
  const rows = spoken.map((c, i) => ({
    id: i + 1,
    start: stamp(c.start, "."),
    end: stamp(c.end, "."),
    ...(c.speaker && { speaker: c.speaker }),
    text: bare(c),
  }));
  if (format === "json")
    return JSON.stringify({ language: lang || null, segments: rows }, null, 2);
  if (format === "structured")
    return rows
      .map(
        (r) =>
          "Segment: " +
          r.id +
          "\r\nStart: " +
          r.start +
          "\r\nEnd: " +
          r.end +
          (r.speaker ? "\r\nSpeaker: " + r.speaker : "") +
          "\r\nText: " +
          r.text +
          "\r\n",
      )
      .join("\r\n");
  throw Error("ERR_SUBTITLE_CONVERSION_FAILED");
}
// HLS segments can map their local clock to the video clock. When every segment
// uses the same map the cue times are already absolute.
function hlsClock(text) {
  const line = text.match(/^X-TIMESTAMP-MAP=(.*)$/m)?.[1];
  const ts = line?.match(/MPEGTS:(\d+)/)?.[1];
  const local = clockMs(line?.match(/LOCAL:([\d:.]+)/)?.[1]);
  return ts === undefined || local === null ? null : ts / 90 - local;
}
// Addresses from a page or a manifest. Never let them point at this machine.
function publicAddress(url) {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase().replace(/\.$/, "");
    if (
      !/^https?:$/.test(u.protocol) ||
      u.username ||
      u.password ||
      u.href.length > 16384
    )
      return false;
    if (h.startsWith("[")) return publicIP(h.slice(1, -1));
    if (/^[\d.]+$/.test(h)) return publicIP(h);
    return h.includes(".") && !/\.(localhost|local|internal|arpa)$/.test(h);
  } catch {
    return false;
  }
}
async function readSubtitle(url) {
  if (!publicAddress(url)) throw Error("ERR_SUBTITLE_ACCESS_DENIED");
  try {
    return await readSource(url);
  } catch (e) {
    throw Error(
      /^HTTP 40[13]\b/.test(e.message)
        ? "ERR_SUBTITLE_ACCESS_DENIED"
        : "ERR_SUBTITLE_DOWNLOAD_FAILED",
    );
  }
}
async function loadCues(track) {
  const text = await readSubtitle(track.url);
  if (!text.trimStart().startsWith("#EXTM3U")) return parseSubtitle(text);
  if (
    /^#EXT-X-(SESSION-)?KEY:(?!METHOD=NONE(?:,|$))/im.test(text) ||
    /^#EXT-X-(MAP|BYTERANGE|STREAM-INF|DISCONTINUITY)(?=:|\s|$)/m.test(text) ||
    !text.includes("#EXT-X-ENDLIST")
  )
    throw Error("ERR_SUBTITLE_UNSUPPORTED");
  const urls = [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"))
        .map((l) => new URL(l, track.url).href),
    ),
  ];
  if (!urls.length || urls.length > 3000)
    throw Error("ERR_SUBTITLE_UNSUPPORTED");
  const parts = [];
  let next = 0,
    size = 0;
  const work = async () => {
    while (next < urls.length) {
      const i = next++;
      const body = await readSubtitle(urls[i]);
      if ((size += body.length) > 33554432)
        throw Error("ERR_SUBTITLE_OUTPUT_INVALID");
      parts[i] = { ...parseSubtitle(body), clock: hlsClock(body) };
    }
  };
  await Promise.all(Array.from({ length: 4 }, work)).catch((e) => {
    next = urls.length;
    throw e;
  });
  const first = parts.find((p) => p.clock !== null)?.clock ?? 0;
  return {
    type: parts[0].type,
    skipped: parts.reduce((n, p) => n + p.skipped, 0),
    cues: parts.flatMap((p) => {
      const shift = p.clock === null ? 0 : Math.round(p.clock - first);
      return p.cues.map((c) => ({
        ...c,
        start: Math.max(0, c.start + shift),
        end: Math.max(0, c.end + shift),
      }));
    }),
  };
}
async function convertTrack(track, format) {
  const r = await loadCues(track);
  const cues = mergeCues(r.cues);
  if (!cues.length) throw Error("ERR_SUBTITLE_PARSE_FAILED");
  if (
    !["srt", "vtt"].includes(format) &&
    !cues.some((c) => c.text.replace(/<\/?[ibu]>/g, "").trim())
  )
    throw Error("ERR_TRANSCRIPT_NOT_FOUND");
  const text = exportCues(cues, format, track.lang);
  // Read the result back: the same number of cues must come out.
  if (
    ["srt", "vtt"].includes(format) &&
    parseSubtitle(text).cues.length !== cues.length
  )
    throw Error("ERR_SUBTITLE_CONVERSION_FAILED");
  return {
    text,
    source: r.type,
    cues: cues.length,
    skipped: r.skipped,
    damaged: text.includes("\ufffd"),
  };
}
function toSrt(text) {
  const { cues, skipped } = parseSubtitle(text);
  if (!cues.length || skipped) throw Error("ERR_SUBTITLE_CONVERSION_FAILED");
  return exportCues(mergeCues(cues), "srt");
}
