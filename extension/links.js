// The TXT list of found addresses, written only when the user asks for it.
// It holds complete addresses. The error report never does.
const hint = {
  hls: "Companion (playlist HLS)",
  dash: "Companion (playlist DASH)",
};
function expiryOf(url) {
  const q = new URL(url).searchParams;
  const n =
    Number(q.get("expire") || q.get("expires") || q.get("exp")) ||
    parseInt(q.get("oe") || "", 16);
  // Seconds since 1970, between 2001 and 2100.
  return n > 1e9 && n < 4.1e9 ? n * 1000 : 0;
}
function linkList(tabs, now = new Date()) {
  const time = (ms) => new Date(ms).toLocaleString("vi-VN");
  const line = String.prototype.replace;
  const flat = (s) => line.call(String(s || ""), /\s+/g, " ").trim();
  const out = [
    "VIDEO STREAM DOWNLOADER - DANH SÁCH LINK TẢI",
    "Tạo lúc: " + time(now.getTime()),
    "Phiên bản: " + chrome.runtime.getManifest().version,
    "Lưu ý: link có thể kèm chữ ký truy cập và sẽ hết hạn. Đừng chia sẻ tệp này.",
    "",
  ];
  let count = 0;
  const put = (rows) => {
    out.push("[" + ++count + "]");
    for (const [k, v] of rows) if (v) out.push(k + ": " + flat(v));
    out.push("");
  };
  for (const { page, title, items, names } of tabs) {
    const usable = withoutParts(items).filter(
      (x) => !x.unverified && !x.blockedByPlayer,
    );
    if (!usable.length) continue;
    out.push("=".repeat(60), "TRANG: " + flat(title), "Địa chỉ: " + page, "");
    for (const x of usable) {
      if (x.type === "drive") {
        const base = [
          ["Tên", x.name || title],
          ["Loại", "Google Drive"],
          ["Thời lượng", x.drive.duration && x.drive.duration + " giây"],
        ];
        const open = x.access?.state === "open";
        put([
          ...base,
          ["Chất lượng", "Tệp gốc"],
          ["Dung lượng", x.access?.size && x.access.size + " byte"],
          [
            "Trạng thái",
            open
              ? "Tải được"
              : messages[DRIVE_ERRORS[x.access?.state]] ||
                "Chưa kiểm tra được quyền tải",
          ],
          ["Cách tải", open && "Chrome, đang đăng nhập Google"],
          ["Trang xem", x.url],
          [
            "Link",
            open &&
              "https://drive.google.com/uc?export=download&id=" + x.drive.id,
          ],
        ]);
        if (open)
          for (const s of x.drive.streams)
            put([
              ...base,
              [
                "Track",
                { av: "Hình và tiếng", video: "Chỉ hình", audio: "Chỉ tiếng" }[
                  s.kind
                ],
              ],
              ["Chất lượng", s.kind !== "audio" && qualityName(s)],
              ["Codec", s.video],
              ["itag", s.itag],
              ["Định dạng", s.ext],
              ["Dung lượng", s.size && s.size + " byte"],
              ["Hết hạn", s.expires && time(s.expires)],
              ["Cách tải", "Chrome, đang đăng nhập Google"],
              ["Link", s.url],
            ]);
        continue;
      }
      const tag = mediaTag(x.url);
      const expires = expiryOf(x.url);
      put([
        ["Tên", x.title || names[tag?.video] || x.track?.name || title],
        ["Loại", x.type.toUpperCase()],
        ["Track", TAG_PARTS[tag?.part]],
        [
          "Chất lượng",
          (x.analysis?.variants || [])
            .filter((v) => !v.disabled)
            .map((v) => v.label)
            .join(" | ") ||
            (tag?.lines && tag.lines + "p") ||
            (x.player?.height && x.player.height + "p"),
        ],
        ["Dung lượng", !stream(x) && x.size && x.size + " byte"],
        [
          "Thời lượng",
          (tag?.seconds || x.player?.duration) &&
            (tag?.seconds || x.player.duration) + " giây",
        ],
        ["Hết hạn", expires && time(expires)],
        ["Ghi chú", inParts(x) && "Chỉ là một phần của video"],
        ["Cách tải", hint[x.type] || "Chrome tải trực tiếp"],
        ["Link", x.url],
      ]);
      for (const t of x.analysis?.subtitles || [])
        if (t.url)
          put([
            ["Tên", "Phụ đề " + (t.name || t.lang)],
            ["Loại", "Phụ đề " + t.format],
            ["Ngôn ngữ", t.lang],
            ["Link", t.url],
          ]);
    }
  }
  if (!count)
    out.push("Chưa có link nào. Mở trang có video, bấm phát rồi lưu lại.");
  return { text: out.join("\r\n"), count };
}
// Every open tab. The tab the user looks at comes first.
async function collectLinks(first) {
  await flushAll();
  const read = async () => Object.entries(await S.get(null));
  // Playable versions of a Drive file are listed only if Google allows it.
  const unchecked = (await read()).flatMap(([k, v]) =>
    /^tab\d+$/.test(k)
      ? (v.items || [])
          .filter((x) => x.drive && !x.access)
          .map((x) => [x, Number(k.slice(3))])
      : [],
  );
  await Promise.all(
    unchecked.slice(0, 20).map(([x, id]) => checkDrive(x, id).catch(() => {})),
  );
  const tabs = [];
  for (const [k, v] of await read()) {
    if (!/^tab\d+$/.test(k) || !v.items?.length) continue;
    const id = Number(k.slice(3));
    const t = await chrome.tabs.get(id).catch(() => null);
    if (!t || providerOf(t.url)) continue;
    tabs.push({
      id,
      page: t.url || "",
      title: t.title || "",
      items: v.items,
      names: v.names || {},
    });
  }
  tabs.sort((a, b) => (b.id === first) - (a.id === first));
  return linkList(tabs);
}
