const el = (id) => document.getElementById(id);
let checking = false;
async function check(quiet) {
  if (checking) return;
  checking = true;
  if (!quiet) el("result").className = "";
  if (!quiet) el("result").textContent = "Đang kiểm tra…";
  const r = await chrome.runtime
    .sendMessage({ action: "ping", tab: 0 })
    .catch(() => null);
  el("result").className = r?.ok ? "done" : "error";
  el("result").textContent = r?.ok
    ? "✓ Đã kết nối. Bạn có thể tải video ngay."
    : messages[r?.error] || messages.ERR_COMPANION_DISCONNECTED;
  el("companion").classList.toggle("ok", !!r?.ok);
  el("check").textContent = r?.ok ? "Kiểm tra lại" : "Kiểm tra kết nối";
  checking = false;
}
async function pinned() {
  const on = (await chrome.action.getUserSettings()).isOnToolbar;
  el("pin").classList.toggle("ok", on);
  el("pin").querySelector(".done").hidden = !on;
}
function refresh() {
  pinned().catch(() => {});
  if (!el("companion").classList.contains("ok")) check(true);
}
el("saveLinks").onclick = async () => {
  const r = await chrome.runtime
    .sendMessage({ action: "links", tab: 0 })
    .catch(() => null);
  if (r?.ok) saveTxt("VSD-Links", r.data.text);
  el("linksResult").textContent = r?.ok
    ? "Đã lưu " + r.data.count + " link vào Downloads."
    : messages.ERR_STORAGE_FAILED;
};
el("check").onclick = () => check(false);
// The user leaves to press the button in the Companion and then comes back.
addEventListener("focus", refresh);
setInterval(() => {
  if (!document.hidden) refresh();
}, 3000);
refresh();
