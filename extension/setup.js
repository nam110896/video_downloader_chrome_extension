const el = (id) => document.getElementById(id);
async function pinned() {
  const on = (await chrome.action.getUserSettings()).isOnToolbar;
  el("pin").classList.toggle("ok", on);
  el("pin").querySelector(".done").hidden = !on;
}
el("saveLinks").onclick = async () => {
  const r = await chrome.runtime.sendMessage({action:"links",tab:0}).catch(() => null);
  if (r?.ok) saveTxt("VSD-Links",r.data.text);
  el("linksResult").textContent = r?.ok ? "Đã lưu " + r.data.count + " link." : messages.ERR_STORAGE_FAILED;
};
addEventListener("focus", () => pinned().catch(() => {}));
pinned().catch(() => {});
