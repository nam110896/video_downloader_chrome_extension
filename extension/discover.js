// Runs in pages. Finds videos while the user browses and shows a small button.
// It never downloads, never reads the network and knows no media address of others.
if (!globalThis.vsdDiscover) {
  globalThis.vsdDiscover = true;
  const adapter = adapterFor(location.hostname);
  const PLAYERS =
    "shreddit-player,shreddit-player-2,media-player,mux-player,mux-video,hls-video,dash-video";
  const known = new Map(), // Connected videos only. Removed ones are dropped.
    buttons = new Map(),
    roots = new WeakSet(),
    hidden = new WeakMap(); // Videos whose button was closed, by source.
  const life = new AbortController();
  const listen = { capture: true, passive: true, signal: life.signal };
  let serial = 0,
    config = null,
    added = [],
    removed = false,
    batch = 0,
    timer = 0,
    paint = 0,
    settle = 0,
    dirty = false,
    last = "",
    layer = null,
    shade = null;

  async function ask(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch {
      // The extension was updated or removed. Leave the page as it was.
      if (!chrome.runtime?.id) stop();
      return null;
    }
  }
  function stop() {
    life.abort();
    for (const o of [mutations, visibility, sizes]) o.disconnect();
    for (const t of [batch, timer, settle]) clearTimeout(t);
    known.clear();
    buttons.clear();
    layer?.remove();
  }

  // --- Finding videos -------------------------------------------------------
  function track(video) {
    if (known.has(video) || !video.isConnected) return;
    known.set(video, { n: ++serial, seen: false, since: Date.now() });
    visibility.observe(video);
  }
  function drop(video) {
    visibility.unobserve(video);
    known.delete(video);
    removeButton(video);
  }
  function search(node) {
    if (node.nodeName === "VIDEO") track(node);
    for (const v of node.querySelectorAll?.("video") || []) track(v);
    if (node.matches?.(PLAYERS)) enter(node);
    for (const p of node.querySelectorAll?.(PLAYERS) || []) enter(p);
  }
  // Some players keep the video in a shadow root, which can come a bit later.
  function enter(player, tries = 3) {
    const root = chrome.dom?.openOrClosedShadowRoot(player);
    if (!root) {
      if (tries)
        setTimeout(() => {
          if (player.isConnected && !life.signal.aborted)
            enter(player, tries - 1);
        }, 700);
      return;
    }
    if (roots.has(root)) return;
    roots.add(root);
    watch(root);
    search(root);
    schedule();
  }
  const mutations = new MutationObserver((list) => {
    for (const m of list) {
      for (const n of m.addedNodes)
        if (n.nodeType === 1 && n !== layer) added.push(n);
      if (m.removedNodes.length) removed = true;
    }
    batch ||= setTimeout(changed, 200);
  });
  // Only what was added is searched, never the whole page again.
  function changed() {
    batch = 0;
    const nodes = added,
      before = known.size;
    added = [];
    for (const n of nodes) if (n.isConnected) search(n);
    if (removed) for (const v of known.keys()) if (!v.isConnected) drop(v);
    removed = false;
    if (known.size !== before) schedule();
    move();
  }
  const visibility = new IntersectionObserver(
    (list) => {
      for (const e of list) {
        const state = known.get(e.target);
        if (!state) continue;
        if (!e.target.isConnected) {
          drop(e.target);
          continue;
        }
        state.seen = e.intersectionRatio >= 0.5;
        if (!state.seen) removeButton(e.target);
      }
      schedule();
    },
    { threshold: [0, 0.5] },
  );
  const sizes = new ResizeObserver(() => settleSoon());
  function watch(root) {
    mutations.observe(root, { childList: true, subtree: true });
    for (const name of [
      "loadstart",
      "loadedmetadata",
      "playing",
      "pause",
      "encrypted",
      "emptied",
      "enterpictureinpicture",
      "leavepictureinpicture",
    ])
      root.addEventListener(name, onMedia, listen);
  }
  function onMedia(e) {
    const v = e.target;
    if (v?.nodeName !== "VIDEO") return;
    track(v);
    const state = known.get(v);
    if (!state) return;
    // The same element often gets the next video of a feed.
    if (e.type === "loadstart" || e.type === "emptied") {
      state.since = Date.now();
      removeButton(v);
    }
    schedule();
  }

  // --- Asking the worker ----------------------------------------------------
  function schedule() {
    if (known.size && !life.signal.aborted) timer ||= setTimeout(report, 250);
  }
  function relevant(v, state) {
    if (config.visibleOnly && !state.seen) return false;
    const { clientWidth: w, clientHeight: h, duration } = v;
    return (
      w >= 200 &&
      h >= 110 &&
      v.readyState > 0 &&
      Number.isFinite(duration) &&
      duration >= config.minDuration
    );
  }
  function facts(v, state) {
    const src = v.currentSrc || v.src || "";
    const web = /^https?:/.test(src) && src.length <= 16384;
    // The text of a post can arrive after its video.
    if (state.source !== src || !state.meta.title) {
      state.source = src;
      state.meta = adapter.getMetadata(v);
    }
    return {
      n: state.n,
      src: web ? src : "",
      blob: src.startsWith("blob:") || (!src && !!v.srcObject),
      keys: !!v.mediaKeys,
      seen: state.seen,
      playing: !v.paused && !v.ended,
      since: state.since,
      ids: state.meta.ids,
      title: state.meta.title,
    };
  }
  async function report() {
    timer = 0;
    config ||= await ask({ discover: "config" });
    if (!config?.on) {
      for (const v of [...buttons.keys()]) removeButton(v);
      // Ask again only when a setting changes.
      if (config) last = "";
      return;
    }
    const list = [...known]
      .filter(([v, s]) => relevant(v, s))
      .sort(
        ([a, s], [b, t]) =>
          t.seen - s.seen ||
          a.paused - b.paused ||
          b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight,
      )
      .slice(0, 6);
    const videos = list.map(([v, s]) => facts(v, s));
    const text = JSON.stringify(videos) + known.size;
    if (text === last && !dirty) return;
    last = text;
    dirty = false;
    const players = [...known.keys()].filter((v) =>
      /^blob:/.test(v.currentSrc),
    );
    const answer = await ask({
      discover: "videos",
      videos,
      alone: players.length === 1,
      found: known.size,
      visible: [...known.values()].filter((s) => s.seen).length,
      buttons: buttons.size,
    });
    if (!Array.isArray(answer)) return;
    const offers = new Map(
      answer.filter((a) => a.offer).map((a) => [a.n, a.id]),
    );
    const current = new Set(list.map(([v]) => v));
    for (const v of [...buttons.keys()]) if (!current.has(v)) removeButton(v);
    for (const [v, s] of list) {
      const id = offers.get(s.n);
      if (
        id &&
        config?.floating &&
        s.seen &&
        known.get(v) === s &&
        hidden.get(v) !== s.source &&
        (buttons.has(v) || buttons.size < 4)
      )
        showButton(v, id);
      else removeButton(v);
    }
  }

  // --- The button -----------------------------------------------------------
  const STYLE = `
    :host { all: initial }
    div { position: absolute; display: flex; pointer-events: auto; border-radius: 999px;
      background: #fff; color: #0b4a3f; border: 1px solid #0b4a3f33; box-shadow: 0 1px 6px #0006;
      opacity: .88; user-select: none }
    div:hover, div:focus-within { opacity: 1 }
    div[hidden] { display: none }
    button { all: unset; box-sizing: border-box; cursor: pointer; height: 30px; display: flex;
      align-items: center; gap: 6px; font: 600 13px/1 system-ui, sans-serif; white-space: nowrap }
    .get { padding: 0 4px 0 12px }
    .close { padding: 0 11px 0 7px; font-size: 16px; opacity: .65 }
    .close:hover { opacity: 1 }
    button:focus-visible { outline: 2px solid #419bf3; border-radius: 999px }
    svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.2;
      stroke-linecap: round; stroke-linejoin: round }
    @media (prefers-color-scheme: dark) {
      div { background: #14283a; color: #8ff0d5; border-color: #8ff0d555 } }
    @media print { div { display: none } }`;
  function surface() {
    if (!layer) {
      layer = document.createElement("vsd-suggestions");
      layer.style.cssText =
        "all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:2147483646;pointer-events:none";
      shade = layer.attachShadow({ mode: "closed" });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(STYLE);
      shade.adoptedStyleSheets = [sheet];
    }
    if (!layer.isConnected) document.documentElement.append(layer);
    return shade;
  }
  function showButton(video, id) {
    let b = buttons.get(video);
    if (!b) {
      const box = document.createElement("div");
      box.hidden = true;
      const get = document.createElement("button");
      get.className = "get";
      const ns = "http://www.w3.org/2000/svg";
      const icon = document.createElementNS(ns, "svg");
      icon.setAttribute("viewBox", "0 0 16 16");
      icon.setAttribute("aria-hidden", "true");
      const line = document.createElementNS(ns, "path");
      line.setAttribute("d", "M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13.5h10");
      icon.append(line);
      const label = document.createElement("span");
      label.textContent = "Tải video";
      get.append(icon, label);
      const close = document.createElement("button");
      close.className = "close";
      close.textContent = "×";
      close.title = "Ẩn gợi ý cho video này";
      close.setAttribute("aria-label", close.title);
      box.append(get, close);
      b = { box, label, id, corner: null };
      const only = (fn) => (e) => {
        e.preventDefault();
        e.stopPropagation();
        // A page cannot press the button for the user.
        if (e.isTrusted) fn();
      };
      get.onclick = only(() => open(video, b));
      close.onclick = only(() => {
        hidden.set(video, known.get(video)?.source);
        removeButton(video);
      });
      surface().append(box);
      buttons.set(video, b);
      sizes.observe(video);
    }
    b.id = id;
    choose(video, b);
  }
  function removeButton(video) {
    const b = buttons.get(video);
    if (!b) return;
    sizes.unobserve(video);
    b.box.remove();
    buttons.delete(video);
    if (!buttons.size) layer.remove();
  }
  async function open(video, b) {
    const title = known.get(video)?.meta?.title || "";
    const ok = await ask({ discover: "open", id: b.id, title });
    if (ok) return;
    b.label.textContent = "Bấm biểu tượng tiện ích";
    setTimeout(() => (b.label.textContent = "Tải video"), 4000);
  }
  const CORNERS = [
    [1, 10],
    [0, 10],
    [1, 56],
    [0, 56],
  ];
  function at(video, b, corner) {
    const r = video.getBoundingClientRect();
    const [right, down] = corner;
    return {
      x: right ? r.right - b.box.offsetWidth - 10 : r.left + 10,
      y: r.top + down,
    };
  }
  // The first corner where the page has no control of its own.
  function choose(video, b) {
    b.corner = null;
    if (
      document.fullscreenElement ||
      document.pictureInPictureElement === video
    ) {
      b.box.hidden = true;
      return;
    }
    b.box.hidden = false;
    b.box.style.pointerEvents = "none";
    const root = video.getRootNode();
    const self = root.host || video;
    const card =
      adapter.getCard(video) || self.parentElement?.parentElement || self;
    const w = b.box.offsetWidth;
    b.corner =
      CORNERS.find((corner) => {
        const { x, y } = at(video, b, corner);
        return [4, w / 2, w - 4].every((dx) => {
          const el = document.elementFromPoint(x + dx, y + 15);
          if (!el || !(el === self || el.contains(self) || card.contains(el)))
            return false;
          const control = el.closest(
            "button,a[href],input,select,[role=button],[role=slider],[role=link],[role=menu]",
          );
          return !control || control.contains(self);
        });
      }) || null;
    b.box.style.pointerEvents = "";
    b.box.hidden = !b.corner;
    put(video, b);
  }
  function put(video, b) {
    if (!b.corner) return;
    const base = layer.getBoundingClientRect();
    const { x, y } = at(video, b, b.corner);
    b.box.style.left = Math.round(x - base.left) + "px";
    b.box.style.top = Math.round(y - base.top) + "px";
  }
  function move() {
    if (!buttons.size) return;
    paint ||= requestAnimationFrame(() => {
      paint = 0;
      for (const [v, b] of buttons) put(v, b);
    });
  }
  // Look for controls again when the page has come to rest.
  function settleSoon() {
    if (!buttons.size) return;
    move();
    clearTimeout(settle);
    settle = setTimeout(() => {
      for (const [v, b] of buttons) choose(v, b);
    }, 200);
  }

  chrome.runtime.onMessage.addListener((m) => {
    if (life.signal.aborted) return;
    if (m?.discover === "config") config = null;
    if (["config", "changed"].includes(m?.discover)) {
      dirty = true;
      schedule();
    }
  });
  addEventListener("scroll", settleSoon, listen);
  addEventListener("resize", settleSoon, listen);
  addEventListener("fullscreenchange", settleSoon, listen);
  watch(document);
  search(document);
}
