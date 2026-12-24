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
    await page.getByText("Chọn chất lượng", { exact: true }).click();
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
    assert.match(progress[0], /68% · 170\/250 đoạn · 6\.00 MB\/s · còn 01:18/);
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
    // A refusal: what happened, where, and no guess about the cause.
    const denied = await page.evaluate(() => {
      jobs["1"] = {
        state: "failed",
        native: true,
        task: "0a1b2c3d-0000-4000-8000-000000000000",
        error: "ERR_HTTP_403",
        failure: {
          code: "ERR_HTTP_403",
          stage: "playlist",
          manifest: "video",
          status: 403,
        },
      };
      render();
      return document.querySelector('article[data-id="1"] .status').innerText;
    });
    assert.match(
      denied,
      /Máy chủ từ chối truy cập playlist \(HTTP 403\)\. Chưa xác định được nguyên nhân cụ thể\./,
    );
    assert.match(
      denied,
      /Giai đoạn: Đọc playlist · playlist con của hình · HTTP 403 · HLS · Companion \(Python\) · Mã chẩn đoán: 0A1B2C3D/,
    );
    assert(!/phiên truy cập|cookie|nhà cung cấp/.test(denied));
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
    await page.locator("#merge").click();
    await page.waitForFunction(() => sent.some((m) => m.action === "merge"));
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
              "html,body,header,main,article,button,footer,h1,.subs,.subs label",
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
    // Pause and cancel belong to the popup while a task runs.
    const run = await page.evaluate(() => {
      sent.length = 0;
      jobs["1"] = { state: "downloading", native: true, progress: 5 };
      render();
      const card = document.querySelector('article[data-id="1"]');
      return [...card.querySelectorAll("button")]
        .filter((b) => !b.hidden && !b.closest("details:not([open]), [hidden]"))
        .map((b) => b.textContent);
    });
    assert.deepEqual(run, ["Tạm dừng", "Hủy tải"]);
    await streamCard.getByText("Tạm dừng", { exact: true }).click();
    await page.evaluate(() => {
      jobs["1"].stats = { paused: true, done: 1, total: 9 };
      render();
    });
    await streamCard.getByText("Tiếp tục", { exact: true }).click();
    await streamCard.getByText("Hủy tải", { exact: true }).click();
    assert.deepEqual(await page.evaluate(() => sent.map((m) => m.action)), [
      "pause",
      "resume",
      "cancel",
    ]);
    // The playing video leads and the others stay folded.
    assert.deepEqual(
      await page.evaluate(() => {
        jobs = {};
        items[0].player = {
          duration: 1500,
          width: 1280,
          height: 720,
          area: 9,
          playing: true,
        };
        render();
        const list = document.getElementById("list");
        return [
          [...list.querySelectorAll(":scope > article")].map(
            (a) => a.dataset.id,
          ),
          list.querySelector(".more").open,
          [...list.querySelectorAll(".more article")].map((a) => a.dataset.id),
          list.querySelector("article small").textContent,
        ];
      }),
      [["0"], false, ["1"], "Đang phát · 1280 × 720 · 25 phút"],
    );
    // A Companion of another version still works, and the popup says what to do.
    assert.deepEqual(
      await page.evaluate(async () => {
        const send = chrome.runtime.sendMessage;
        const all = [];
        const mp4 = items.map((x) => x.type);
        items[0].type = "hls";
        for (const version of [
          "",
          "1.9.0",
          chrome.runtime.getManifest().version,
        ]) {
          chrome.runtime.sendMessage = async (m) =>
            m.action === "ping" ? { ok: true, data: { version } } : send(m);
          await checkCompanion();
          const box = document.getElementById("notice");
          all.push([
            box.hidden,
            /nên thay cả hai/.test(
              document.getElementById("noticeText").textContent,
            ),
          ]);
        }
        chrome.runtime.sendMessage = send;
        items[0].type = mp4[0];
        return all;
      }),
      [
        [false, true],
        [false, true],
        [true, false],
      ],
    );
    // A missing Companion is announced before the download fails.
    await page.evaluate(async () => {
      const send = chrome.runtime.sendMessage;
      chrome.runtime.sendMessage = async (m) =>
        m.action === "ping"
          ? { ok: false, error: "ERR_COMPANION_DISCONNECTED" }
          : send(m);
      await checkCompanion();
      if (!document.getElementById("notice").hidden)
        throw Error("An MP4 does not need the Companion");
      delete items[0].player;
      items[1].player = { duration: 1500 };
      render();
      await checkCompanion();
    });
    assert(await page.locator("#noticeGuide").isVisible());
    await page.screenshot({ path: "/tmp/popup-notice.png" });
    await page.locator("#settings").click();
    await page.getByText("Nâng cao").click();
    await page.locator("#clear").click();
    await page.locator(".empty").waitFor();
    const youtube = await page.evaluate(() => {
      tab.url = "https://www.youtube.com/watch?v=fixture";
      items = [];
      segments = ["0|youtube|own"];
      render();
      window.openedOfficial = [];
      chrome.tabs.create = async ({ url }) => {
        window.openedOfficial.push(url);
      };
      return document.getElementById("list").innerText;
    });
    assert.match(youtube, /YouTube Studio/);
    await page
      .getByRole("button", { name: "Video của tôi · YouTube Studio" })
      .click();
    await page
      .getByRole("button", { name: "Hướng dẫn tải chính thức" })
      .click();
    assert.deepEqual(await page.evaluate(() => openedOfficial), [
      "https://studio.youtube.com/",
      "https://support.google.com/youtube/answer/56100/",
    ]);
    assert.deepEqual(errors, []);
    console.log(
      "Popup layouts 380/420/440, long names, XSS, settings, controls, folded sources and empty state OK",
    );
  } finally {
    await browser.close();
  }
})();
