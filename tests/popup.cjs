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
      window.sent = [];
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
            sent.push(m);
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
    await streamCard.getByLabel("Chất lượng video").waitFor();
    assert.match(
      await streamCard
        .getByLabel("Chất lượng video")
        .locator("option")
        .first()
        .innerText(),
      /1080p/,
    );
    assert.equal(
      await streamCard.getByLabel("Chất lượng video").inputValue(),
      "auto",
    );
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
    // Audio languages and subtitles. Off by default, and names are only text.
    await page.evaluate(() => {
      const x = items[1];
      delete jobs["1"];
      Object.assign(x.analysis, {
        audios: [
          { id: "0", name: "Tiếng Việt", lang: "vi", main: true },
          { id: "1", name: "English", lang: "en" },
        ],
        subtitles: [
          {
            format: "hls",
            name: "<img src=x>" + "B".repeat(90),
            lang: "vi",
            kind: "UNKNOWN",
            url: "https://a.example.org/1",
          },
          {
            format: "mp4",
            name: "",
            lang: "ja",
            kind: "UNKNOWN",
            disabled: true,
          },
        ],
      });
      sent.length = 0;
      render();
    });
    const subs = streamCard.locator(".subs");
    const box = (t) => subs.locator("label", { hasText: t }).locator("input");
    const get = streamCard.getByText("Tải MP4", { exact: true });
    assert.equal(await subs.locator("label").count(), 4);
    assert.equal(await subs.locator("[open]").count(), 0);
    await subs.locator("summary").click();
    assert(await box("Bao gồm phụ đề").isEnabled());
    assert(!(await box("Bao gồm phụ đề").isChecked()));
    assert(await box("chưa hỗ trợ").isDisabled());
    const export_ = subs.getByText("Tải phụ đề", { exact: true });
    assert(await export_.isDisabled());
    await get.click();
    assert.deepEqual(
      await page.evaluate(() =>
        sent
          .filter((m) => m.action === "download")
          .map((m) => [m.audio, !!m.subtitles]),
      ),
      [["auto", false]],
    );
    await box("<img").check();
    await box("Bao gồm phụ đề").check();
    await streamCard.getByLabel("Track tiếng").selectOption("1");
    await subs.getByLabel("Định dạng phụ đề").selectOption("structured");
    await export_.click();
    await page.waitForFunction(() =>
      sent.some((m) => m.action === "subtitles"),
    );
    // The choices survive a redraw.
    await page.evaluate(() => render());
    await get.click();
    await page.waitForFunction(
      () => sent.filter((m) => m.action === "download").length === 2,
    );
    const picked = { refs: [{ sub: 0 }], format: "structured" };
    assert.deepEqual(
      await page.evaluate(() => [
        sent.find((m) => m.action === "subtitles").subtitles,
        sent.findLast((m) => m.action === "download").subtitles,
        sent.findLast((m) => m.action === "download").audio,
      ]),
      [picked, picked, "1"],
    );
    const facts = await page.evaluate(() => {
      exportsBy["1"] = {
        state: "failed",
        rows: [
          {
            output: "srt",
            lang: "vi",
            kind: "UNKNOWN",
            state: "completed",
            cues: 9,
            skipped: 2,
          },
          {
            output: "srt",
            lang: "en",
            kind: "UNKNOWN",
            state: "failed",
            error: "ERR_SUBTITLE_ACCESS_DENIED",
          },
        ],
      };
      jobs["1"] = {
        state: "completed",
        native: true,
        mediaQuality: {
          phase: "verified",
          width: 1280,
          height: 720,
          audio: true,
          converted: true,
          declared: 1080,
        },
      };
      render();
      return document.querySelector('article[data-id="1"]').innerText;
    });
    for (const re of [
      /9 câu · Bỏ qua 2 câu/,
      /ERR_SUBTITLE_ACCESS_DENIED/,
      /ghi 1080p nhưng tệp thật là 720p/,
      /chuyển sang AAC/,
    ])
      assert.match(facts, re);
    assert.equal(await page.locator("img").count(), 0);
    await page.evaluate(() => {
      captions.get("1").open = true;
      render();
    });
    await page.locator("#settings").click();
    await page.locator("#merge").click();
    await page.waitForFunction(() => sent.some((m) => m.action === "merge"));
    await page.locator("#settings").click();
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
              "html,body,header,nav,main,article,button,footer,h1,.subs,.subs label",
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
