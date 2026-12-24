// Passive, bounded diagnostics. Never store addresses, headers, bodies or credentials.
const Live = (() => {
  const KEY = "live-diagnostics-v1",
    TTL = 60 * 60 * 1000,
    MAX_TABS = 12,
    MAX_EVENTS = 120,
    MAX_SOURCES = 80;
  let records = {},
    salt = crypto.randomUUID(),
    queue = Promise.resolve(),
    timer,
    dirty = false,
    errors = 0,
    backlog = 0,
    dropped = 0;
  const ready = S.get(KEY)
    .then((d) => {
      if (d[KEY]?.schema === 1) {
        records = d[KEY].records;
        salt = d[KEY].salt;
      }
    })
    .catch(() => errors++);
  function prune() {
    for (const [id, r] of Object.entries(records))
      if (Date.now() - r.updated > TTL) delete records[id];
    for (const id of Object.keys(records)
      .sort((a, b) => records[b].updated - records[a].updated)
      .slice(MAX_TABS))
      delete records[id];
  }
  function save() {
    dirty = true;
    if (!timer)
      timer = setTimeout(() => {
        timer = null;
        enqueue(async () => {
          prune();
          await S.set({ [KEY]: { schema: 1, salt, records } });
          dirty = false;
        }, true);
      }, 400);
  }
  function enqueue(fn, priority = false) {
    if (backlog >= 512 && !priority) {
      dropped++;
      return Promise.resolve();
    }
    backlog++;
    const p = queue.then(() => ready).then(fn);
    queue = p.catch(() => errors++).finally(() => backlog--);
    return p.catch(() => undefined);
  }
  function row(id) {
    prune();
    const r = (records[id] ||= {
      started: Date.now(),
      updated: Date.now(),
      navigation: 0,
      counts: {},
      events: [],
      sources: [],
      discarded: 0,
    });
    r.updated = Date.now();
    prune();
    return r;
  }
  const bump = (obj, k) => {
    obj[k] = (obj[k] || 0) + 1;
  };
  function push(r, e, timestamp = Date.now()) {
    e.at = new Date(timestamp).toISOString();
    r.events.push(e);
    if (r.events.length > MAX_EVENTS) {
      r.events.shift();
      r.discarded++;
    }
  }
  function expiry(u) {
    // Decode exp only; no assertion that the JWT is authentic, valid or reusable.
    for (const [, value] of u.searchParams) {
      if (
        value.length > 8192 ||
        !/^eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)
      )
        continue;
      try {
        const p = JSON.parse(
          new TextDecoder().decode(
            Uint8Array.from(
              atob(value.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
              (c) => c.charCodeAt(0),
            ),
          ),
        );
        if (Number.isSafeInteger(p.exp) && p.exp >= 0 && p.exp <= 4102444800)
          return new Date(p.exp * 1000).toISOString();
      } catch {
        /* malformed JWT */
      }
    }
    return null;
  }
  async function source(r, url) {
    const u = new URL(url);
    const key = await fingerprint(salt + "\n" + u.origin + u.pathname);
    const full = await fingerprint(salt + "\n" + u.href);
    let s = r.sources.find((x) => x.key === key);
    const now = new Date().toISOString();
    if (!s) {
      if (r.sources.length >= MAX_SOURCES) {
        r.sources.shift();
        bump(r.counts, "evicted_sources");
      }
      r.sourceSequence = (r.sourceSequence || 0) + 1;
      s = {
        key,
        full,
        id: "P" + r.sourceSequence,
        first: now,
        last: now,
        changes: 0,
        appearances: 0,
        expiry: expiry(u),
        navigation: r.navigation,
      };
      r.sources.push(s);
      return [s, "new"];
    }
    const change =
      s.full !== full
        ? "changed_url"
        : s.navigation !== r.navigation
          ? "same_url_new_navigation"
          : "same_url";
    if (change === "changed_url") {
      s.changes++;
      s.full = full;
      s.expiry = expiry(u);
    }
    s.navigation = r.navigation;
    s.last = now;
    return [s, change];
  }
  function kind(d, reason) {
    const p = new URL(d.url).pathname.toLowerCase();
    const mime =
      d.responseHeaders
        ?.find((h) => h.name.toLowerCase() === "content-type")
        ?.value?.split(";")[0]
        .trim()
        .toLowerCase() || "";
    if (/\.m3u8$/.test(p) || /mpegurl/.test(mime) || reason === "hls")
      return "hls";
    if (
      /\.mpd$/.test(p) ||
      mime === "application/dash+xml" ||
      reason === "dash"
    )
      return "dash";
    if (
      /\.(ts|m4s|cmfv|cmfa|aac|m4a)$|\/(init|seg(ment)?|chunk|frag)[-_.\d].*\.mp4$/.test(
        p,
      ) ||
      ["video/mp2t", "video/iso.segment", "application/mp4-segment"].includes(
        mime,
      ) ||
      ["segment", "audio"].includes(reason)
    )
      return "segment_candidate";
    return null;
  }
  function nav(d) {
    if (d.tabId < 0 || d.type !== "main_frame") return;
    enqueue(() => {
      const r = row(d.tabId);
      r.navigation++;
      push(r, {
        actor: "browser",
        stage: "navigation",
        generation: r.navigation,
      });
      save();
    });
  }
  function observe(d, reason, status) {
    if (d.tabId < 0 || !d.url || d.url.length > 16384) return;
    let k;
    try {
      k = kind(d, reason);
    } catch {
      return;
    }
    if (!k) return;
    enqueue(async () => {
      const r = row(d.tabId);
      bump(r.counts, "player_" + k);
      bump(r.counts, "player_" + k + "_" + (status || "network_error"));
      if (k !== "segment_candidate") {
        const [s, change] = await source(r, d.url);
        s.appearances++;
        push(
          r,
          {
            actor: "player",
            stage: k,
            source: s.id,
            change,
            status,
            frame: Number.isInteger(d.frameId) ? d.frameId : -1,
            generation: r.navigation,
            expires: s.expiry,
            cache: !!d.fromCache,
          },
          d.timeStamp || Date.now(),
        );
      } else if (
        status >= 400 ||
        status === 0 ||
        r.counts.player_segment_candidate <= 3
      ) {
        push(
          r,
          {
            actor: "player",
            stage: k,
            status,
            generation: r.navigation,
          },
          d.timeStamp || Date.now(),
        );
      }
      save();
    });
  }
  function category(status, code) {
    if (status === 401 || status === 403) return "authorization_denied";
    if (status === 404) return "not_found";
    if (status >= 300 && status < 400) return "redirect";
    if (status >= 400) return "http_failure";
    const codes = {
      ERR_DRM_PROTECTED: "protected",
      ERR_PROTECTION_UNCONFIRMED: "protection_unconfirmed",
      ERR_PROVIDER_OFFICIAL_OFFLINE_ONLY: "official_offline_only",
      ERR_UNSUPPORTED_FORMAT: "format",
      ERR_NETWORK_TIMEOUT: "timeout",
      ERR_NETWORK: "network",
      ERR_COMPANION_DISCONNECTED: "companion_disconnected",
      ERR_COMPANION_UPDATE: "companion_outdated",
      ERR_ACCESS_DENIED: "authorization_denied",
      ERR_HTTP_401: "authorization_denied",
      ERR_HTTP_403: "authorization_denied",
      ERR_HTTP_404: "not_found",
      ERR_HTTP_429: "http_failure",
      ERR_HTTP_5XX: "http_failure",
      ERR_UNKNOWN_HTTP_FAILURE: "http_failure",
      ERR_REDIRECT_BLOCKED: "redirect",
      ERR_URL_EXPIRED: "expired",
      ERR_MANIFEST_INVALID: "format",
      ERR_MANIFEST_PARSE_FAILED: "format",
      ERR_DRIVE_DENIED: "authorization_denied",
      ERR_DRIVE_ACCESS: "authorization_denied",
      ERR_DRIVE_LOGIN: "authorization_denied",
      ERR_DRIVE_LINK: "authorization_denied",
      ERR_DRIVE_CHECK: "network",
      ERR_INVALID_MEDIA_URL: "source_missing",
      ERR_STORAGE_FAILED: "storage",
      ERR_STORAGE_PROVIDER: "provider",
      ERR_DOWNLOAD_FAILED: "download_failure",
      ERR_CANCELLED: "cancelled",
      format: "format",
      protected: "protected",
      protection_marker: "protection_marker_unverified",
      network: "network",
      storage: "storage",
      merge: "merge",
      cancelled: "cancelled",
      unknown: "unknown",
      ok: "ok",
      started: "started",
    };
    return typeof code === "string" && Object.hasOwn(codes, code)
      ? codes[code]
      : "unknown";
  }
  function app(
    tab,
    x,
    actor,
    stage,
    status = 0,
    code = "unknown",
    evidence = {},
  ) {
    // Strict allowlists for values received across native messaging.
    if (
      !Number.isInteger(tab) ||
      tab < 0 ||
      !x?.url ||
      !["hls", "dash"].includes(x.type) ||
      !["extension", "companion"].includes(actor) ||
      ![
        "playlist",
        "format",
        "segment",
        "inputs",
        "merge",
        "download",
        "connection",
        "verify",
      ].includes(stage)
    )
      return;
    status =
      Number.isInteger(status) && status >= 100 && status <= 599 ? status : 0;
    enqueue(async () => {
      const r = row(tab);
      // App events use the observed parent playlist ID. Child requests are identified by stage.
      const u = new URL(x.url),
        key = await fingerprint(salt + "\n" + u.origin + u.pathname);
      let s = r.sources.find((v) => v.key === key);
      if (!s) [s] = await source(r, x.url);
      const urlMatch = !s.appearances
        ? "no_player_observation"
        : s.full === (await fingerprint(salt + "\n" + u.href))
          ? "latest_observed_url"
          : "different_from_latest";
      const result = category(status, code);
      const detail = {};
      if (actor === "companion" && result === "protection_marker_unverified") {
        const bound = (n, max) => Number.isSafeInteger(n) && n > 0 && n <= max;
        const markers = ["pssh", "encv", "enca"].filter(
          (m) =>
            Array.isArray(evidence?.markers) && evidence.markers.includes(m),
        );
        if (markers.length) detail.markers = markers;
        if (
          bound(evidence?.totalParts, 60002) &&
          bound(evidence?.part, evidence.totalParts)
        ) {
          detail.part = evidence.part;
          detail.totalParts = evidence.totalParts;
        }
        if (bound(evidence?.stream, 2)) detail.stream = evidence.stream;
      }
      bump(r.counts, actor + "_" + stage + "_" + (status || result));
      if (
        stage !== "segment" ||
        status !== 200 ||
        r.counts.companion_segment_200 <= 3
      )
        push(r, {
          actor,
          stage,
          source: s.id,
          status,
          result,
          ...detail,
          urlMatch,
          generation: r.navigation,
        });
      save();
    });
  }
  async function snapshot(id) {
    await enqueue(async () => {
      prune();
      if (dirty) await S.set({ [KEY]: { schema: 1, salt, records } });
    }, true);
    const r = records[id];
    return {
      schema: 1,
      retentionMinutes: 60,
      maxEvents: MAX_EVENTS,
      storageErrors: errors,
      droppedWhileBusy: dropped,
      started: r?.started ? new Date(r.started).toISOString() : null,
      generation: r?.navigation || 0,
      counts: r?.counts || {},
      events: r?.events || [],
      discardedEvents: r?.discarded || 0,
      playlists: (r?.sources || []).map(
        ({ id, first, last, changes, appearances, expiry, navigation }) => ({
          id,
          first,
          last,
          changes,
          appearances,
          expiry,
          navigation,
        }),
      ),
    };
  }
  function clear(id) {
    return enqueue(() => {
      if (id === null) records = {};
      else delete records[id];
      save();
    }, true);
  }
  return {
    nav,
    observe,
    app,
    snapshot,
    clear,
    prune: () =>
      enqueue(() => {
        prune();
        save();
      }, true),
  };
})();
