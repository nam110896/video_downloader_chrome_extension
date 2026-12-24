// Host exclusions for services not supported by this build.
const PROVIDERS = {
  netflix: {
    name: "Netflix",
    domain: "netflix.com",
    help: "https://help.netflix.com/en/node/54816",
  },
  paused: {
    name: "Trang này",
    paused: true,
    domains: [
      "drive.google.com",
      "docs.google.com",
      "drive.usercontent.google.com",
      "youtube.com",
      "youtube-nocookie.com",
      "youtu.be",
      "googlevideo.com",
    ],
  },
};
const providerDomains = () =>
  Object.values(PROVIDERS).flatMap((p) => p.domains || [p.domain]);
function providerOf(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.replace(/\.$/, "");
    const found = Object.entries(PROVIDERS).find(([, p]) =>
      (p.domains || [p.domain]).some(
        (d) => host === d || host.endsWith("." + d),
      ),
    );
    if (found) return found[0];
    if (
      /(^|\.)googleusercontent\.com$/.test(host) &&
      /\/videoplayback(\/|$)/.test(u.pathname)
    )
      return "paused";
    return null;
  } catch {
    return null;
  }
}
const providerError = (id) =>
  id === "paused"
    ? "ERR_PROVIDER_UNAVAILABLE"
    : "ERR_PROVIDER_OFFICIAL_OFFLINE_ONLY";
const excludedItem = (x) => !!(providerOf(x?.url) || providerOf(x?.iframe));
