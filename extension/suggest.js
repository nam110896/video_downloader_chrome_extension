// Worker side of the suggestions: which sites, which source belongs to a video,
// and what is said about it. Pages get random ids and states, never addresses.
const SMART = {
  smart: true,
  floating: true,
  badge: true,
  notify: false,
  visibleOnly: true,
  minDuration: 5,
  allow: "",
  block: "",
};
const siteList = (text) =>
  String(text || "")
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((s) =>
      s
        .replace(/^https?:\/\//, "")
        .replace(/^(\*\.|www\.)/, "")
        .replace(/[/:].*$/, ""),
    )
    .filter((s) => s.includes("."))
    .slice(0, 500);
function siteEnabled(url, { allow, block }) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return false;
  }
  const has = (list) => list.some((d) => host === d || host.endsWith("." + d));
  const only = siteList(allow);
  return !has(siteList(block)) && (!only.length || has(only));
}
const Suggest = (() => {
  // Numbers for the dashboard. Memory only, one entry for each open tab.
  const seen = new Map();
  let registering = Promise.resolve();
  let noticed = 0;
  // With the feature off, nothing at all runs in pages.
  function register() {
    registering = registering
      .then(async () => {
        if (!chrome.scripting?.getRegisteredContentScripts) return;
        const { smart, enabled } = await L.get({ smart: true, enabled: true });
        const ids = ["discover"];
        const [old] = await chrome.scripting.getRegisteredContentScripts({
          ids,
        });
        const excludeMatches = providerDomains().map(
          (d) => "*://*." + d + "/*",
        );
        const changed =
          old &&
          JSON.stringify(old.excludeMatches || []) !==
            JSON.stringify(excludeMatches);
        if (old && (!(smart && enabled) || changed))
          await chrome.scripting.unregisterContentScripts({ ids });
        if ((!old || changed) && smart && enabled)
          await chrome.scripting.registerContentScripts([
            {
              id: "discover",
              matches: ["http://*/*", "https://*/*"],
              excludeMatches,
              js: ["adapters.js", "discover.js"],
              allFrames: true,
              runAt: "document_idle",
            },
          ]);
      })
      .catch(() => warn("ERR_FRAME_PERMISSION"));
    return registering;
  }
  function tell(tab, what = "changed") {
    chrome.tabs.sendMessage?.(tab, { discover: what })?.catch(() => {});
  }
  async function config(tab) {
    const cfg = await L.get({ ...SMART, enabled: true });
    const { recordTarget } = await S.get("recordTarget");
    return {
      on:
        cfg.enabled &&
        cfg.smart &&
        !providerOf(tab.url) &&
        siteEnabled(tab.url, cfg) &&
        // The button must not be in a recording.
        recordTarget?.id !== tab.id,
      floating: cfg.floating,
      visibleOnly: cfg.visibleOnly,
      minDuration: Math.max(0, Number(cfg.minDuration) || 0),
    };
  }
  // Same address, or an id found in the post and in one source only, or the
  // only player of the frame. Anything less certain is not offered.
  function match(video, items, alone) {
    if (video.src) {
      const src = video.src.split("#")[0];
      return items.find((x) => x.url.split("#")[0] === src);
    }
    if (!video.blob) return;
    const tagged = items.filter((x) => {
      const t = mediaTag(x.url);
      return t?.video && t.part !== "audio";
    });
    if (tagged.length) return matchTag(video, tagged);
    const list = items.filter((x) => stream(x) && !x.group);
    const ids = new Set(video.ids);
    const named = list.filter((x) =>
      new URL(x.url).pathname.split("/").some((p) => ids.has(p)),
    );
    if (named.length) {
      // A master playlist is requested before its qualities.
      const folders = new Set(
        named.map((x) =>
          new URL(x.url).pathname.split("/").find((p) => ids.has(p)),
        ),
      );
      return folders.size === 1 ? first(named) : undefined;
    }
    if (!alone) return;
    if (list.length === 1) return list[0];
    return first(list.filter((x) => (x.at || 0) >= video.since - 5000));
  }
  // Facebook and Instagram: the id in the post, or else the only video of this
  // length. Of its qualities, the best one.
  function matchTag(video, items) {
    const tag = (x) => mediaTag(x.url);
    const one = (list) =>
      new Set(list.map((x) => tag(x).video)).size === 1 ? list : null;
    const list =
      one(items.filter((x) => video.ids.includes(tag(x).video))) ||
      one(
        items.filter(
          (x) =>
            tag(x).seconds && Math.abs(tag(x).seconds - video.seconds) < 1.5,
        ),
      );
    return list?.reduce((a, x) => (tag(x).lines >= tag(a).lines ? x : a));
  }
  const first = (list) =>
    list.reduce((a, x) => (!a || (x.at || 0) < (a.at || 0) ? x : a), undefined);
  async function videos(m, sender) {
    const { tab, frameId } = sender;
    const { on } = await config(tab);
    if (!on || providerOf(sender.url) || !Array.isArray(m.videos)) return [];
    const data = await jobFor("tab" + tab.id);
    const items = (data?.items || []).filter(
      (x) => !excludedItem(x) && x.frame === frameId && !isSub(x) && !isAudio(x) && x.id,
    );
    const adapter = adapterFor(new URL(sender.url || tab.url).hostname);
    const list = m.videos.slice(0, 6).map((v) => ({
      n: v.n,
      src: typeof v.src === "string" ? v.src : "",
      blob: v.blob === true,
      keys: v.keys === true,
      playing: v.playing === true,
      since: Number(v.since) || 0,
      seconds: Number(v.seconds) || 0,
      ids: Array.isArray(v.ids) ? v.ids.slice(0, 41).map(String) : [],
      title: typeof v.title === "string" ? v.title.trim().slice(0, 100) : "",
    }));
    const found = list.map((v) => match(v, items, m.alone === true));
    await remember(tab.id, list, found, data);
    const jobs = await S.get(found.filter(Boolean).map((x) => "job:" + x.id));
    const answers = list.map((v, i) => {
      const x = found[i];
      // Two videos can never share one source.
      const shared = x && found.filter((y) => y?.id === x.id).length > 1;
      const twin = shared && !v.src;
      return {
        n: v.n,
        id: x?.id,
        job: jobView(jobs["job:" + x?.id]),
        ...(twin
          ? { state: "UNKNOWN", offer: false }
          : adapter.getDownloadCapability(x, v, jobs["job:" + x?.id])),
      };
    });
    const count = (n) => (whole(n, 100000) ? n : 0);
    const frames = seen.get(tab.id) || new Map();
    seen.delete(tab.id);
    seen.set(tab.id, frames);
    if (seen.size > 30) seen.delete(seen.keys().next().value);
    if (frames.size < 60 || frames.has(frameId))
      frames.set(frameId, {
        adapter: adapter.name,
        found: count(m.found),
        visible: count(m.visible),
        playing: list.filter((v) => v.playing).length,
        matched: found.filter(Boolean).length,
        offered: answers.filter((a) => a.offer).length,
        states: answers.map((a) => a.state),
      });
    announce(
      tab,
      found.filter((x, i) => x && answers[i].offer),
    ).catch(() => warn("ERR_STORAGE_FAILED"));
    return answers;
  }
  // All that a page learns about a download: a word and a number.
  function jobView(job) {
    if (!job) return null;
    const { state, progress } = job;
    const word = active(state)
      ? "busy"
      : { completed: "done", failed: "failed" }[state];
    return word ? { state: word, progress: Number(progress) || 0 } : null;
  }
  // Names of posts, so the popup can say what a source is. A video keeps its id
  // when the page asks for another part or quality. Session memory only.
  async function remember(id, list, found, data) {
    const names = {},
      titles = {};
    list.forEach((v, i) => {
      if (!v.title) return;
      for (const k of v.ids) if (/^\d{6,24}$/.test(k)) names[k] ??= v.title;
      const x = found[i];
      if (x && found.filter((y) => y?.id === x.id).length === 1)
        titles[x.id] = v.title;
      const video = x && !v.src && mediaTag(x.url)?.video;
      if (video) names[video] ??= v.title;
    });
    const news =
      Object.keys(names).some((k) => data?.names?.[k] !== names[k]) ||
      data?.items.some((x) => titles[x.id] && x.title !== titles[x.id]);
    if (!data || !news) return;
    await serialize(async () => {
      const now = await jobFor("tab" + id);
      if (!now) return;
      now.names = Object.fromEntries(
        Object.entries({ ...now.names, ...names }).slice(-400),
      );
      for (const x of now.items) if (titles[x.id]) x.title = titles[x.id];
      await S.set({ ["tab" + id]: now });
    });
  }
  // Optional. Once for each source, and at most one in 30 seconds.
  async function announce(tab, items) {
    if (!items.length || !chrome.notifications) return;
    if (!(await L.get(SMART)).notify || Date.now() - noticed < 30000) return;
    const now = noticed;
    noticed = Date.now();
    const keys = await Promise.all(
      items.map((x) => fingerprint(x.url.split("?")[0])),
    );
    const fresh = await serialize(async () => {
      const { noticedKeys: old = [] } = await S.get("noticedKeys");
      const add = keys.filter((k) => !old.includes(k));
      if (add.length)
        await S.set({ noticedKeys: [...old, ...add].slice(-300) });
      return add.length;
    });
    if (!fresh) return void (noticed = now);
    await chrome.notifications.create("video:" + tab.id, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icon.png"),
      title: "Đã phát hiện video",
      message: "Bấm nút trên trang hoặc biểu tượng tiện ích để xem nguồn và chất lượng.",
      silent: true,
    });
  }
  // The popup is the quality selector. Nothing is downloaded here.
  async function open(m, { tab, url }) {
    if (providerOf(tab.url) || providerOf(url)) return false;
    const x = (await jobFor("tab" + tab.id))?.items.find((i) => i.id === m.id);
    if (!x || excludedItem(x)) return false;
    await S.set({
      focus: {
        tab: tab.id,
        id: x.id,
        title: String(m.title || "").slice(0, 100),
        at: Date.now(),
      },
    });
    try {
      await chrome.action.openPopup({ windowId: tab.windowId });
    } catch {
      // Older Chrome versions cannot open the popup for the extension.
      await chrome.windows.create({
        url: chrome.runtime.getURL("index.html") + "#" + tab.id,
        type: "popup",
        width: 420,
        height: 640,
      });
    }
    return true;
  }
  const actions = {
    config: async (m, s) =>
      providerOf(s.url)
        ? { ...(await config(s.tab)), on: false }
        : config(s.tab),
    videos,
    open,
  };
  chrome.runtime.onMessage.addListener((m, s, reply) => {
    if (
      s.id !== chrome.runtime.id ||
      !Number.isInteger(s.tab?.id) ||
      !Object.hasOwn(actions, m?.discover)
    )
      return false;
    Promise.resolve(actions[m.discover](m, s)).then(reply, () => reply(null));
    return true;
  });
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === "session" && changes.recordTarget) {
      const { oldValue: a, newValue: b } = changes.recordTarget;
      if (a?.id !== b?.id)
        for (const id of [a?.id, b?.id])
          if (Number.isInteger(id)) tell(id, "config");
    }
    if (area !== "local") return;
    if (changes.smart || changes.enabled) register();
    if (changes.badge) badges();
    if (Object.keys(changes).some((k) => k in SMART || k === "enabled"))
      chrome.tabs
        .query({})
        .then((tabs) => tabs.forEach((t) => tell(t.id, "config")))
        .catch(() => warn("ERR_STORAGE_FAILED"));
  });
  async function badges() {
    for (const [k, v] of Object.entries(await S.get(null)))
      if (/^tab\d+$/.test(k))
        await badge(
          Number(k.slice(3)),
          v.items.filter((x) => !excludedItem(x) && !isSub(x) && !isAudio(x) && !x.group)
            .length,
        );
  }
  register();
  return {
    tell,
    forget: (id) => seen.delete(id),
    async snapshot(tab, items) {
      const cfg = await L.get({ ...SMART, enabled: true });
      const frames = [...(seen.get(tab.id)?.values() || [])];
      const sum = (k) => frames.reduce((n, f) => n + f[k], 0);
      const adapter = adapterFor(new URL(tab.url).hostname);
      const usable = items.filter((x) => !isSub(x));
      return {
        suggestions: !(cfg.smart && cfg.enabled)
          ? "off"
          : !siteEnabled(tab.url, cfg) || providerOf(tab.url)
            ? "off_for_site"
            : !cfg.floating
              ? "badge_only"
              : "on",
        adapter:
          frames.find((f) => f.adapter !== "generic")?.adapter || adapter.name,
        frames: frames.length,
        found: sum("found"),
        visible: sum("visible"),
        playing: sum("playing"),
        matched: sum("matched"),
        offered: sum("offered"),
        states: frames.flatMap((f) => f.states).slice(0, 24),
        candidates: usable.length,
        formats: usable.reduce(
          (n, x) => n + adapter.getAvailableFormats(x).length,
          0,
        ),
        audioTracks: usable.reduce(
          (n, x) => n + adapter.getAudioTracks(x).length,
          0,
        ),
        subtitleTracks:
          items.length -
          usable.length +
          usable.reduce((n, x) => n + adapter.getSubtitleTracks(x).length, 0),
      };
    },
  };
})();
