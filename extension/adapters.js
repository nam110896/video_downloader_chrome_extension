// One interface for every site. Loaded in pages, in the worker and in the popup.
// A platform lists only what differs from the generic adapter.
const generic = {
  name: "generic",
  hosts: [],
  card: "article,[role=article],figure,li",
  title: "h1,h2,h3,figcaption",
  detect(host) {
    return this.hosts.some((h) => host === h || host.endsWith("." + h));
  },
  // The post around a video. Shadow roots are crossed.
  getCard(video) {
    for (let el = video, i = 0; el && i < 4; i++) {
      const found = el.closest(this.card);
      if (found) return found;
      el = el.getRootNode().host;
    }
    return null;
  },
  // Page text and ids only. No private data of the page is read.
  getMetadata(video) {
    const card = this.getCard(video);
    const heading = card?.querySelector(this.title)?.textContent || "";
    const ids = new Set();
    let el = video;
    for (let i = 0; el && i < 8 && ids.size < 40; i++) {
      for (const a of [...el.attributes].slice(0, 40))
        if (a.name !== "class" && a.name !== "style")
          for (const id of a.value.slice(0, 1000).match(/[\w-]{8,64}/g) || [])
            if (/\d/.test(id) && ids.size < 40) ids.add(id);
      if (el === card) break;
      el = el.parentElement || el.getRootNode().host;
    }
    return {
      title: heading.replace(/\s+/g, " ").trim().slice(0, 100),
      ids: [...ids],
    };
  },
  getAvailableFormats(item) {
    return (item.analysis?.variants || [])
      .filter((v) => !v.disabled)
      .map((v) => ({
        id: v.id,
        label: v.label,
        lines: linesOf(v),
        fps: v.fps || 0,
        kind:
          { embedded: "VIDEO_WITH_AUDIO", separate: "VIDEO_WITH_AUDIO" }[
            v.audio
          ] || (v.audio === "none" ? "VIDEO_ONLY" : ""),
      }));
  },
  getAudioTracks(item) {
    return audioChoices(item.analysis?.audios);
  },
  getSubtitleTracks(item) {
    return item.analysis?.subtitles || [];
  },
  // Said in the popup instead of a download button that would fail.
  notice: "",
  // A part of a file is not a video that can be saved.
  partial: () => false,
  getDownloadCapability(item, video, job) {
    const is = (state, offer = false) => ({ state, offer });
    if (video?.keys) return is("DRM_PROTECTED");
    if (!item) return is(video?.blob ? "UNSUPPORTED" : "UNKNOWN");
    const blocked = item.analysis?.blocked;
    if (
      item.blockedByPlayer ||
      item.guarded ||
      (blocked && problem(blocked) === "ERR_DRM_PROTECTED")
    )
      return is("DRM_PROTECTED");
    if (blocked || this.partial(item)) return is("UNSUPPORTED");
    if (item.unverified) return is("UNKNOWN");
    if (job?.error === "ERR_ACCESS_DENIED") return is("ACCESS_DENIED");
    if (!stream(item)) return is("AVAILABLE", true);
    // The playlist is read only after a click.
    if (!item.analysis) return is("UNKNOWN", true);
    return is(
      item.analysis.audios?.length ? "REQUIRES_MUXING" : "AVAILABLE",
      true,
    );
  },
};
const linesOf = (v) =>
  (v.width && v.width < v.height ? v.width : v.height) || 0;
// These players ask for byte ranges through the address itself.
const inParts = (item) => /[?&]bytestart=/.test(item.url);
const platforms = [
  {
    name: "facebook",
    hosts: ["facebook.com", "fb.watch"],
    card: "[role=article],[aria-posinset],[data-pagelet^=FeedUnit],[data-pagelet^=Reel],[data-video-id]",
    title:
      "[data-ad-preview=message],[data-ad-comet-preview=message],h2,h3,strong",
    partial: inParts,
  },
  {
    name: "instagram",
    hosts: ["instagram.com"],
    card: "article,[role=dialog],[role=presentation]",
    title: "h1,h2",
    partial: inParts,
  },
  {
    name: "tiktok",
    hosts: ["tiktok.com"],
    card: "article,[data-e2e=recommend-list-item-container],[data-e2e=browse-video]",
    title: "[data-e2e=video-desc],[data-e2e=browse-video-desc],h1",
  },
  {
    // It has its own download button, so nothing is offered next to it.
    name: "youtube",
    hosts: ["youtube.com", "youtube-nocookie.com"],
    notice:
      "YouTube chỉ cho lưu video bằng nút Tải xuống của họ. Video do bạn đăng có thể tải trong YouTube Studio.",
    getDownloadCapability(item, video) {
      return {
        state: video?.keys ? "DRM_PROTECTED" : "UNSUPPORTED",
        offer: false,
      };
    },
  },
  {
    name: "x",
    hosts: ["x.com", "twitter.com"],
    card: "article",
    title: "[data-testid=tweetText]",
  },
  {
    name: "reddit",
    hosts: ["reddit.com"],
    card: "shreddit-post,article,[data-testid=post-container]",
    title: "[slot=title],h1,h3",
  },
  { name: "vimeo", hosts: ["vimeo.com"] },
  { name: "dailymotion", hosts: ["dailymotion.com"] },
].map((p) => ({ ...generic, ...p }));
function adapterFor(host) {
  const name = String(host || "")
    .toLowerCase()
    .replace(/\.$/, "");
  return platforms.find((p) => p.detect(name)) || generic;
}
