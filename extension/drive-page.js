// Runs in the page of Google Drive. When the player of Drive asks for the list
// of qualities of the file the user opened, the answer is copied to the
// extension. Nothing is requested, changed or sent anywhere else.
{
  const API =
    /^https:\/\/[\w.-]*workspacevideo-pa\.(?:clients6\.google|googleapis)\.com\/v1\/drive\/media\/([\w-]{10,200})\/playback(?:[?#]|$)/;
  const pass = (id, text) => {
    if (typeof text === "string" && text && text.length < 4e6)
      document.dispatchEvent(
        new CustomEvent("vsd-drive", { detail: JSON.stringify({ id, text }) }),
      );
  };
  const idOf = (url) => {
    try {
      return API.exec(String(url?.url || url))?.[1];
    } catch {
      return undefined;
    }
  };
  const { fetch: ask } = window;
  window.fetch = function (input) {
    const reply = ask.apply(this, arguments);
    const id = idOf(input);
    if (id)
      reply
        .then((r) => (r.ok ? r.clone().text() : ""))
        .then((text) => pass(id, text))
        .catch(() => {});
    return reply;
  };
  const { open } = XMLHttpRequest.prototype;
  XMLHttpRequest.prototype.open = function (method, url) {
    const id = idOf(url);
    if (id)
      this.addEventListener(
        "load",
        () => {
          if (this.status !== 200) return;
          const kind = this.responseType;
          if (!kind || kind === "text") pass(id, this.responseText);
          else if (kind === "json") pass(id, JSON.stringify(this.response));
          else if (kind === "arraybuffer")
            pass(id, new TextDecoder().decode(this.response));
        },
        { once: true },
      );
    return open.apply(this, arguments);
  };
}
