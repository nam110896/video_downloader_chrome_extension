// Isolated world of Google Drive: reads the copied answer and hands it over.
document.addEventListener("vsd-drive", (e) => {
  try {
    const { id, text } = JSON.parse(e.detail);
    chrome.runtime
      .sendMessage({ drive: "found", id, data: parsePlayback(text) })
      .catch(() => {});
  } catch {
    // Not the expected answer, or the extension was updated.
  }
});

// A direct Drive file can be recognized before its playback metadata arrives.
// Do not enumerate a folder or guess IDs from arbitrary links on the page.
if (window.top === window) {
  let sent = "";
  let timer;
  const scanOpenedVideo = () => {
    const id = driveFileId(location.href);
    const title = document.title
      .trim()
      .replace(/\s+[-|·]\s+Google Drive$/i, "")
      .trim();
    const isVideo = /\.(mp4|m4v|mov|mkv|webm|avi|flv|wmv|3gp|mpe?g|ts)$/i.test(
      title,
    );
    if (!id || (!isVideo && !document.querySelector("video"))) return;
    const key = id + "|" + (isVideo ? title : "");
    if (key === sent) return;
    sent = key;
    chrome.runtime
      .sendMessage({
        drive: "found",
        id,
        data: { title: isVideo ? title : "", streams: [] },
      })
      .catch(() => {
        sent = "";
      });
  };
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      scanOpenedVideo();
    }, 200);
  };
  const observe = () => {
    scanOpenedVideo();
    new MutationObserver(schedule).observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    window.addEventListener("popstate", schedule);
    window.addEventListener("pageshow", schedule);
  };
  if (document.documentElement) observe();
  else document.addEventListener("DOMContentLoaded", observe, { once: true });
}
