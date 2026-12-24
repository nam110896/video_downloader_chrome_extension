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
  // Only for the button on the page: a part of a file is not suggested.
  // The popup still lists it with a download button.
  partial: () => false,
  getDownloadCapability(item, video, job) {
    const is = (state, offer = false) => ({ state, offer });
    if (video?.keys) return is("DRM_PROTECTED");
    if (!item) return is(video?.blob ? "UNSUPPORTED" : "UNKNOWN");
    const blocked = item.analysis?.blocked;
    if (
      item.blockedByPlayer ||
      (blocked && problem(blocked) === "ERR_DRM_PROTECTED")
    )
      return is("DRM_PROTECTED");
    if (blocked || this.partial(item)) return is("UNSUPPORTED");
    if (item.unverified) return is("UNKNOWN");
    if (item.drive) {
      const { ready, state } = driveAccess(item.access);
      if (ready) return is("AVAILABLE", true);
      if (state === DRIVE.RESTRICTED) return is("ACCESS_DENIED");
      return is("UNKNOWN", true);
    }
    if (refused(job?.error)) return is("ACCESS_DENIED");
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
// Facebook and Instagram describe a video in its own address: id, length,
// quality and which track it holds. Read here, never changed.
const TAG_PARTS = {
  video: "Chỉ có hình, không tiếng",
  audio: "Chỉ có tiếng",
};
const TAGGED = /(^|\.)(fbcdn\.net|cdninstagram\.com)$/;
function mediaTag(url) {
  try {
    const u = new URL(url);
    if (!TAGGED.test(u.hostname)) return null;
    const text = atob(
      (u.searchParams.get("efg") || "").replace(/-/g, "+").replace(/_/g, "/"),
    );
    const v = JSON.parse(text);
    const kind = String(v.vencode_tag || "");
    const seconds = Math.round(Number(v.duration_s));
    const end = parseInt(u.searchParams.get("oe") || "", 16) * 1000;
    return {
      expires: end > 1e12 && end < 1e13 ? end : 0,
      video: /^\d{6,24}$/.test(v.video_id) ? String(v.video_id) : "",
      seconds: seconds > 0 && seconds < 1e6 ? seconds : 0,
      lines: Number(kind.match(/(?:^|[_.])(\d{3,4})p?(?=$|[_.])/)?.[1]) || 0,
      part: /audio/.test(kind) ? "audio" : /dash/.test(kind) ? "video" : "",
    };
  } catch {
    return null;
  }
}
// The player adds bytestart and byteend to the address of a file to read it
// piece by piece. One piece alone cannot be played, so the file itself is
// listed. Every other parameter stays exactly as it was.
function fileAddress(url) {
  const [path, query = ""] = url.split(/\?(.*)/s);
  const rest = query.split("&").filter((p) => !/^byte(start|end)=/.test(p));
  if (!TAGGED.test(new URL(url).hostname) || rest.join("&") === query)
    return url;
  return path + (rest.length ? "?" + rest.join("&") : "");
}
// The separate sound of a picture-only file: same video, same frame.
function soundFor(item, items) {
  const tag = mediaTag(item.url);
  if (tag?.part !== "video" || !tag.video) return undefined;
  return items.findLast((x) => {
    const t = x.frame === item.frame && mediaTag(x.url);
    return t && t.part === "audio" && t.video === tag.video;
  });
}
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
    // The name of the author and the text of the post, as shown on the page.
    getMetadata(video) {
      const meta = generic.getMetadata.call(this, video);
      const card = this.getCard(video);
      const text = (selector) =>
        [...(card?.querySelectorAll(selector) || [])]
          .map((el) => el.textContent.replace(/\s+/g, " ").trim())
          .find(Boolean) || "";
      const message = text(
        "[data-ad-preview=message],[data-ad-comet-preview=message]",
      );
      const author = text("h2 a,h3 a,h4 a,h2,h3,h4,strong").slice(0, 40);
      const link = [...(card?.querySelectorAll("a[href]") || [])]
        .map((a) =>
          a.href.match(
            /\/(?:reel|videos(?:\/[^/?]+)?)\/(\d{6,24})|\/watch\/?\?(?:.*&)?v=(\d{6,24})/,
          ),
        )
        .find(Boolean);
      const page = location.pathname.match(/^\/reel\/(\d{6,24})/);
      for (const id of [link?.[1] || link?.[2], !card && page?.[1]])
        if (id && !meta.ids.includes(id)) meta.ids.unshift(id);
      meta.title = [author !== message && author, message]
        .filter(Boolean)
        .join(" - ")
        .slice(0, 100);
      return meta;
    },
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
    // Its segments often answer with a redirect, so the page gets no button.
    // The popup works as on any other site.
    name: "youtube",
    hosts: ["youtube.com", "youtube-nocookie.com"],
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
