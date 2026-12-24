// Services that offer offline viewing only inside their own app.
// Decided from the host name of the page. Nothing is read from or sent to them.
const PROVIDERS = {
  netflix: {
    name: "Netflix",
    domain: "netflix.com",
    help: "https://help.netflix.com/en/node/54816",
  },
};
function providerOf(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.replace(/\.$/, "");
    const found = Object.entries(PROVIDERS).find(
      ([, p]) => host === p.domain || host.endsWith("." + p.domain),
    );
    return found ? found[0] : null;
  } catch {
    return null;
  }
}
