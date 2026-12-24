const { chromium } = require("playwright"),
  assert = require("assert"),
  path = require("path");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || undefined,
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 440, height: 600 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e));
    await page.route("https://media.example.org/**", (r) =>
      r.fulfill({
        path: path.join(
          __dirname,
          "../extension",
          r.request().url().split("/").pop(),
        ),
      }),
    );
    await page.addInitScript(() => {
      const items = ["movie.mp4", "master.m3u8", "vi.vtt"].map((name, i) => ({
        id: String(i),
        type: ["mp4", "hls", "vtt"][i],
        domain: "media.example.org".repeat(14),
        url: location.origin + "/" + name,
        vi: i === 2,
        frame: 2,
      }));
      window.chrome = window.chrome || {};
      Object.assign(chrome, {
        tabs: {
          query: async () => [
            { id: 1, title: "Phim thử <img src=x> " + "A".repeat(500) },
          ],
        },
        runtime: {
          getManifest: () => ({ version: "1.1.0" }),
          sendMessage: async (m) => {
            if (m.action === "analyze")
              items[1].analysis = {
                kind: "Master HLS",
                tracks: [],
                variants: [
                  { id: "0", label: "720p", height: 720 },
                  { id: "1", label: "1080p", height: 1080 },
                ],
              };
            if (m.action === "clear") items.length = 0;
            return { ok: true };
          },
        },
        storage: {
          onChanged: { addListener() {} },
          session: { get: async () => ({ tab1: { items } }) },
          local: { get: async (o) => o },
        },
      });
    });
    await page.goto("https://media.example.org/index.html");
    const streamCard = page.locator("article").filter({ hasText: "HLS" });
    assert.equal(
      await streamCard.getByText("Tải MP4", { exact: true }).count(),
      1,
    );
    await streamCard.getByText("Tải MP4", { exact: true }).click();
    await page.getByText("Phân tích", { exact: true }).click();
    await page.waitForSelector("article option", { state: "attached" });
    assert.match(
      await page.locator("article option").first().innerText(),
      /1080p/,
    );
    assert.equal(await streamCard.locator("select").inputValue(), "auto");
    assert.equal(await page.locator("img").count(), 0);
    for (const width of [380, 420, 440]) {
      await page.setViewportSize({ width, height: 600 });
      await page.evaluate(
        (w) => (document.documentElement.style.width = w + "px"),
        width,
      );
      await page.emulateMedia({
        colorScheme: width === 420 ? "dark" : "light",
      });
      for (let i = 0; i < 2; i++) {
        const bad = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              "html,body,header,nav,main,article,button,footer,h1",
            ),
          ]
            .filter((e) => e.scrollWidth > e.clientWidth + 1)
            .map((e) => e.tagName + ":" + e.textContent.slice(0, 10)),
        );
        assert.deepEqual(bad, []);
        assert((await page.locator("body").boundingBox()).height <= 570);
        if (!i) await page.screenshot({ path: "/tmp/popup-" + width + ".png" });
        await page.locator("#settings").click();
      }
    }
    await page.locator("#diagnostics").click();
    await page.getByText(/Worker không phản hồi/).waitFor({ timeout: 3000 });
    await page.locator("#diagnostics").click();
    await page.selectOption("#filter", "sub");
    assert.equal(await page.locator("article").count(), 1);
    await page.locator("#clear").click();
    await page.locator(".empty").waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "Popup layouts 380/420/440, long names, XSS, settings, filters and empty state OK",
    );
  } finally {
    await browser.close();
  }
})();
