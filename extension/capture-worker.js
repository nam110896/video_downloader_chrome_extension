// Only extension documents can control a session. Never follow the active tab.
{
  const runtime = chrome.runtime,
    url = runtime.getURL("offscreen.html");
  let creating;
  async function ensureDocument() {
    if (!creating)
      creating = (async () => {
        if (!(await runtime.getContexts({ documentUrls: [url] })).length) {
          const { recordTarget: stale } = await S.get("recordTarget");
          if (stale) await restore(stale.token);
          await chrome.offscreen.createDocument({
            url,
            reasons: ["USER_MEDIA", "BLOBS"],
            justification: "Record selected tab and validate local WebM",
          });
          return Boolean(stale);
        }
      })().finally(() => (creating = null));
    return creating;
  }
  // One offscreen page serves recordings and downloads in parts.
  self.openOffscreen = ensureDocument;
  const engine = (action, data = {}) =>
    runtime.sendMessage({ engine: action, ...data });
  function changed(id, reason) {
    S.get("recordTarget").then(({ recordTarget: t }) => {
      if (t?.id === id)
        engine("interrupt", { token: t.token, reason }).catch(() =>
          restore(t.token),
        );
    });
  }
  chrome.tabs.onRemoved.addListener((id) => changed(id, "Tab đã đóng"));
  chrome.tabs.onUpdated.addListener((id, c) => {
    if (c.status === "loading" || c.url) changed(id, "Tab chuyển trang");
    if (c.mutedInfo?.muted === false)
      S.get("recordTarget").then(({ recordTarget: t }) => {
        if (t?.element && t.id === id) changed(id, "Tab đã bật tiếng");
      });
  });
  async function restore(token) {
    const { recordTarget: t } = await S.get("recordTarget");
    if (!t || token !== t.token) return;
    const tab = await chrome.tabs.get(t.id).catch(() => null);
    if (t.restore && tab?.mutedInfo?.extensionId === runtime.id)
      await chrome.tabs.update(t.id, { muted: false });
    await S.remove("recordTarget");
  }
  async function command(m, s) {
    if (s.url === url) {
      if (m.rec === "release") return restore(m.token);
      if (m.rec === "save" && m.url.startsWith("blob:" + runtime.getURL("")))
        return chrome.downloads.download({
          url: m.url,
          filename: "Recording-" + Date.now() + ".webm",
          saveAs: false,
        });
      if (m.rec === "progress")
        return (
          (await chrome.downloads.search({ id: m.id }))[0]?.state ||
          "interrupted"
        );
      if (m.rec === "source") {
        const { id, token, doc, element } = m;
        const tab = await chrome.tabs.get(id);
        if (!/^https?:/.test(tab.url) || tab.status === "loading")
          throw Error("Hãy mở lại từ tab video đã tải xong.");
        if (providerOf(tab.url))
          throw Error(messages[providerError(providerOf(tab.url))]);
        await S.set({
          recordTarget: {
            id,
            token,
            element,
            restore: element && !tab.mutedInfo?.muted,
          },
        });
        const target = { tabId: id, documentIds: [doc] };
        const [{ result: size }] = await chrome.scripting.executeScript({
          target,
          func: () => [
            Math.round(innerWidth * devicePixelRatio),
            Math.round(innerHeight * devicePixelRatio),
          ],
        });
        // The recorded picture includes every frame, so look in all of them.
        const guarded = await chrome.scripting.executeScript({
          target: { tabId: id, allFrames: true },
          args: [providerDomains()],
          func: (domains) => {
            const host = location.hostname.replace(/\.$/, "");
            return (
              domains.some((d) => host === d || host.endsWith("." + d)) ||
              [...document.querySelectorAll("video")].some((v) => !!v.mediaKeys)
            );
          },
        });
        if (guarded.some((f) => f.result)) throw Error("Nội dung được bảo vệ.");
        if (element) {
          await chrome.tabs.update(id, { muted: true });
          await chrome.scripting.executeScript({
            target,
            files: ["encoder.js", "element.js"],
          });
          return {};
        }
        const streamId = await chrome.tabCapture.getMediaStreamId({
          targetTabId: id,
        });
        return { size, streamId };
      }
    } else if (s.url?.split("#")[0] === runtime.getURL("recorder.html")) {
      const id = Number(s.url.split("#")[1]);
      if (!Number.isInteger(id) || id <= 0) throw Error("Tab không hợp lệ");
      const lost = await ensureDocument();
      if (lost)
        return {
          state: "error",
          error: "Phiên trước bị gián đoạn, chưa lưu được tệp.",
          elapsed: 0,
        };
      if (["start", "stop", "cancel", "status"].includes(m.rec)) {
        const state = await engine(m.rec, { id, options: m.options });
        if (!state?.state)
          throw Error(state?.error || "Không nhận được trạng thái ghi");
        return state;
      }
    }
    throw Error("Yêu cầu không hợp lệ");
  }
  runtime.onMessage.addListener((m, s, reply) => {
    if (!m?.rec || s.id !== runtime.id) return false;
    command(m, s).then(
      (value) => reply({ value }),
      (e) => reply({ error: e.message }),
    );
    return true;
  });
}
