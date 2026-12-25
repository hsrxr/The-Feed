import assert from "node:assert/strict";
import core from "../prototype/feed-core.cjs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
const base = process.argv[2] ?? "http://127.0.0.1:18865/";
const own = !process.argv[2];
const service = own
  ? spawn(
      "python",
      [
        "-B",
        "local-feed/feed.py",
        "serve",
        "--host",
        "127.0.0.1",
        "--port",
        new URL(base).port,
        "--interval",
        "0",
      ],
      { stdio: "ignore", windowsHide: true }
    )
  : null;
const chrome =
  process.argv[3] ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const dir = await mkdtemp(join(tmpdir(), "live-feed-browser-"));
const proc = spawn(
  chrome,
  [
    "--headless=new",
    "--no-first-run",
    "--disable-background-networking",
    "--disable-extensions",
    "--disable-gpu",
    "--remote-debugging-port=0",
    "--user-data-dir=" + dir,
    "about:blank",
  ],
  { stdio: "ignore", windowsHide: true }
);
const sockets = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function retry(fn, label) {
  for (let i = 0; i < 100; i++) {
    try {
      const x = await fn();
      if (x) return x;
    } catch {}
    await sleep(125);
  }
  throw new Error(label);
}
try {
  await retry(
    async () => (await fetch(new URL("/healthz", base))).ok,
    "local server health"
  );
  const raw = await fetch(new URL("/api/feed", base)).then(r => r.json());
  const items = core.groupCards(raw.cards);
  assert.ok(
    items.length >= 2,
    "Swipe test needs at least two stories. Run python -B local-feed/feed.py ingest or supply a populated URL."
  );
  const port = await retry(
    async () =>
      (await readFile(join(dir, "DevToolsActivePort"), "utf8")).split("\n")[0],
    "Chrome debugging socket"
  );
  const page = await retry(
    async () =>
      (
        await fetch("http://127.0.0.1:" + port + "/json/list").then(r =>
          r.json()
        )
      ).find(x => x.type === "page"),
    "Chrome page"
  );
  async function connect(target) {
    const sock = new WebSocket(target.webSocketDebuggerUrl);
    sockets.push(sock);
    await new Promise((ok, no) => {
      sock.addEventListener("open", ok, { once: true });
      sock.addEventListener("error", no, { once: true });
    });
    let id = 0;
    const calls = new Map();
    sock.addEventListener("message", e => {
      const m = JSON.parse(e.data),
        cb = calls.get(m.id);
      if (!cb) return;
      calls.delete(m.id);
      if (m.error) cb.reject(new Error(m.error.message));
      else cb.resolve(m.result);
    });
    return function call(method, params = {}) {
      return new Promise((resolve, reject) => {
        const i = ++id;
        calls.set(i, { resolve, reject });
        sock.send(JSON.stringify({ id: i, method, params }));
      });
    };
  }
  const call = await connect(page);
  async function run(expression) {
    const r = await call("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  }
  await call("Page.enable");
  await call("Network.enable");
  await call("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await call("Emulation.setTouchEmulationEnabled", { enabled: true });
  await call("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  const streamReady = "!!document.querySelector('[data-mode=discover][aria-pressed=true]') && !!document.querySelector('#stream .slide h1')";
  const slideTitle = index => run(
    "document.querySelectorAll('#stream .slide h1')[" + index + "].textContent"
  );
  async function snapped(index) {
    await retry(() => run(`(() => {
      const s = document.getElementById('stream');
      return s && s.clientHeight > 0 &&
        Math.abs(s.scrollTop - ${index} * s.clientHeight) < 2;
    })()`), "snap to article " + (index + 1));
  }
  async function swipe(up) {
    // Drive the browser's native pan, including momentum and CSS scroll snap.
    const box = await run("document.getElementById('stream').getBoundingClientRect().toJSON()");
    const x = box.left + box.width / 2;
    for (let i = 0; i <= 12; i++) {
      const y = box.top + box.height * (up ? 0.82 - i * 0.055 : 0.18 + i * 0.055);
      await call("Input.dispatchTouchEvent", {
        type: i ? "touchMove" : "touchStart",
        touchPoints: [{ x, y, id: 1 }],
      });
      await sleep(18);
    }
    await call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  async function openLatest() {
    await run("document.querySelector('[data-mode=latest]').click()");
    await retry(
      () => run("document.querySelectorAll('.row').length>0"),
      "latest articles"
    );
  }
  await call("Page.navigate", { url: base });
  await retry(
    () => run(streamReady + " && !!navigator.serviceWorker.controller"),
    "discovery view and active service worker"
  );
  await snapped(0);
  const first = await slideTitle(0);
  const counter = await run("document.querySelector('.counter').textContent");
  await swipe(true);
  await snapped(1);
  await retry(() => run("document.querySelector('.counter').textContent").then(value => value !== counter),
    "progress follows swipe");
  const second = await slideTitle(1);
  await run("document.getElementById('quick-save').click()");
  assert.equal(await run("document.getElementById('quick-save').getAttribute('aria-pressed')"), "true");
  await run("document.querySelectorAll('#stream .slide')[1].querySelector('button.more').click()");
  assert.equal(await run("document.querySelector('#view .article h1').textContent"), second);
  await run("document.querySelector('.controls .back').click()");
  await snapped(1);
  assert.equal(await slideTitle(1), second);
  await swipe(false);
  await snapped(0);
  assert.equal(await slideTitle(0), first);
  // Crossing the former group boundary must not require a button.
  if (items.length > 8) {
    for (let index = 1; index <= 8; index++) {
      for (const type of ["keyDown","keyUp"])
        await call("Input.dispatchKeyEvent", { type, key: "ArrowDown", code: "ArrowDown" });
      await snapped(index);
    }
    assert.ok(await slideTitle(8), "ninth article");
  }
  await run("document.querySelector('[data-mode=saved]').click()");
  assert.equal(await run("document.querySelector('.title').textContent"), second);
  await run("document.querySelector('[data-mode=today]').click()");
  assert.equal(await run("document.querySelector('.section-head h2').textContent"), "今天想做");
  assert.equal(await run("document.querySelectorAll('.task-row').length"), raw.tasks?.length ?? 0);
  assert.equal(await run("document.documentElement.scrollWidth<=innerWidth"), true);
  await openLatest();
  await run("document.querySelector('.section-head button').click()");
  assert.equal(
    await run("document.querySelectorAll('.source-entry [role=switch]').length"),
    raw.subscriptions?.filter(s => s.kind !== "x" || raw.x_ready).length ?? 0
  );
  assert.equal(await run("document.querySelector('.panel summary').textContent.includes('添加')"), true);
  await openLatest();
  await run("fetch('/api/feed').then(r=>r.json()).then(r=>r.cards.length)");
  const start = await run("document.querySelector('.title').textContent");
  assert.equal(start, core.previewCopy(core.latest(items)[0]).title);
  const status = await run("document.querySelector('.proof span').textContent");
  assert.match(status, /本地服务器|部分来源未同步|同步中|私人服务器|私人阅读台/);
  assert.equal(
    await run("document.documentElement.scrollWidth<=innerWidth"),
    true
  );
  await run("document.querySelector('.title').click()");
  assert.equal(await run("document.querySelector('#view .article h1').textContent"), start);
  assert.equal(await run("document.querySelector('#view a[href^=http]').href"), core.latest(items)[0].url);
  const cacheReady = await retry(
    () => run("caches.match('/api/feed').then(Boolean)"),
    "API response cached"
  );
  assert.equal(cacheReady, true);
  if (service) {
    assert.equal(service.exitCode, null, "Test server exited before shutdown");
    const ended = new Promise(resolve => service.once("exit", resolve));
    service.kill();
    await ended;
  } else {
    // The worker performs its own fetches outside the page's network context.
    const worker = await retry(
      async () =>
        (
          await fetch("http://127.0.0.1:" + port + "/json/list").then(r =>
            r.json()
          )
        ).find(
          x =>
            x.type === "service_worker" &&
            x.url === new URL("/sw.js", base).href
        ),
      "reader service worker target"
    );
    const workerCall = await connect(worker);
    await workerCall("Network.enable");
    const offline = {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    };
    await workerCall("Network.emulateNetworkConditions", offline);
    await call("Network.emulateNetworkConditions", offline);
  }
  await call("Page.reload", { ignoreCache: false });
  try {
    await retry(
      () =>
        run(
          streamReady + " && document.querySelector('.proof span').textContent.includes('离线缓存')"
        ),
      "offline reload from saved data"
    );
  } catch (e) {
    console.error(
      await run(
        "JSON.stringify({url:location.href,status:document.querySelector('.proof span')?.textContent,rows:document.querySelectorAll('.row').length})"
      )
    );
    throw e;
  }
  await openLatest();
  assert.equal(
    await run("document.querySelector('.title').textContent"),
    start
  );
  assert.equal(
    await run("fetch('/api/feed').then(r => r.headers.get('X-Feed-Offline'))"),
    "1",
    "Expected a cached API response from the service worker"
  );
  console.log(
    "Phone-sized Chrome: vertical paging, return position, saves, tabs and offline reload verified."
  );
} finally {
  for (const socket of sockets) socket.close();
  proc.kill();
  service?.kill();
}
