// Deterministic fault injection for paths that cannot safely be forced on a real disk.
const vm = require("node:vm"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
async function scenario(fault) {
  let receive,
    released = 0,
    stopped = 0,
    aborted = 0,
    save = 0;
  const audio = {
    readyState: "live",
    stop() {
      stopped++;
    },
  };
  const stream = {
    getTracks: () => [audio],
    getVideoTracks: () => [],
    getAudioTracks: () => [],
  };
  const context = vm.createContext({
    setTimeout,
    clearTimeout,
    crypto,
    console,
    chrome: {
      runtime: {
        id: "test",
        onMessage: { addListener: (f) => (receive = f) },
        onConnect: { addListener() {} },
        async sendMessage(m) {
          if (m.rec === "release") released++;
          if (m.rec === "save") save++;
          if (m.rec === "source" && fault === "denied")
            return { error: "Permission denied" };
          return { value: { size: [800, 600] } };
        },
      },
    },
    navigator: {
      storage: {
        estimate: async () => ({
          quota: fault === "quota" ? 0 : 1e9,
          usage: 0,
        }),
        getDirectory: async () => ({
          removeEntry: async () => {},
          getFileHandle: async () => ({
            createWritable: async () => ({
              write: async () => {
                throw Error("Disk full");
              },
              abort: async () => {
                aborted++;
              },
            }),
          }),
        }),
      },
      mediaDevices: { getUserMedia: async () => stream },
    },
  });
  vm.runInContext(fs.readFileSync("extension/encoder.js", "utf8"), context);
  if (fault === "disk" || fault === "recorder") {
    context.encodeCapture = async (_, options, sink) => {
      sink.ready({});
      setImmediate(() =>
        fault === "disk"
          ? sink.write({ size: 512 })
          : sink.fail("MediaRecorder error"),
      );
      return () => sink.done();
    };
  }
  vm.runInContext(fs.readFileSync("extension/offscreen.js", "utf8"), context);
  const send = (engine) =>
    new Promise((resolve) =>
      receive(
        {
          engine,
          id: 1,
          options: { doc: "test", mode: "tab", height: 720, fps: 30 },
        },
        { id: "test" },
        resolve,
      ),
    );
  assert.equal((await send("start")).state, "starting");
  await new Promise((resolve) => setTimeout(resolve, 25));
  const s = await send("status");
  assert.equal(s.state, "error");
  assert.equal(released, 1);
  assert.equal(save, 0);
  if (fault !== "quota") assert.equal(aborted, 1);
  if (!["denied", "quota"].includes(fault)) assert(stopped);
  return s.error;
}
(async () => {
  for (const [fault, pattern] of Object.entries({
    denied: /Permission denied/,
    quota: /dung lượng/,
    missing: /âm thanh/,
    disk: /Disk full/,
    recorder: /MediaRecorder/,
  })) {
    assert.match(await scenario(fault), pattern);
    console.log("Injected failure handled:", fault);
  }
})();
