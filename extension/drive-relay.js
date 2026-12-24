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
