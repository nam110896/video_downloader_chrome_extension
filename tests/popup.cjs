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
    const progress = await page.evaluate(() => {
      jobs["1"] = {
        state: "downloading",
        native: true,
        progress: 68,
        stats: {
          speed: 6291456,
          eta: 78,
          done: 170,
          total: 250,
          threads: 8,
          resumed: 12,
          paused: false,
        },
      };
      render();
      const card = document.querySelector('article[data-id="1"] .status');
      const running = card.innerText;
      jobs["1"].stats.paused = true;
      render();
      return [
        running,
        document.querySelector('article[data-id="1"] .status').innerText,
      ];
    });
    assert.match(
      progress[0],
      /68% · 170\/250 đoạn · 6\.00 MB\/s · còn 01:18 · 8 luồng/,
    );
    assert.match(progress[0], /Tải tiếp từ đoạn 13/);
    assert.match(progress[1], /Đã tạm dừng/);
    const failed = await page.evaluate(() => {
      jobs["1"] = {
        state: "failed",
        native: true,
        error: "ERR_VIDEO_DOWNLOAD",
        failure: {
          code: "ERR_VIDEO_DOWNLOAD",
          stage: "segment",
          track: "video",
          status: 404,
          part: 5,
        },
      };
      render();
      return document.querySelector('article[data-id="1"] .status').innerText;
    });
    assert.match(failed, /Không tải được dữ liệu hình.*ERR_VIDEO_DOWNLOAD/);
    assert.match(
      failed,
      /Giai đoạn: Tải dữ liệu · track hình · đoạn 5 · HTTP 404/,
    );
    assert.equal(await page.locator("#threads").inputValue(), "8");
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
        if (!i)
          await page.screenshot({ path: "/tmp/popup-prefs-" + width + ".png" });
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
