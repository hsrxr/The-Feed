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
  assert.ok(
    raw.cards.length,
    "The feed is empty. Run python -B local-feed/feed.py ingest or pass a populated service URL."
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
  async function openLatest() {
    await run("document.querySelector('[data-mode=latest]').click()");
    await retry(
      () => run("document.querySelectorAll('.row').length>0"),
      "latest articles"
    );
  }
  await call("Page.navigate", { url: base });
  await retry(
    () => run(
      "!!document.querySelector('[data-mode=today][aria-pressed=true]') && !!document.querySelector('.section-head') && !!navigator.serviceWorker.controller"
    ),
    "today view and active service worker"
  );
  assert.equal(await run("document.querySelector('.section-head h2').textContent"), "今天想做");
  assert.equal(await run("document.querySelectorAll('.task-row').length"), raw.tasks?.length ?? 0);
  assert.equal(await run("document.documentElement.scrollWidth<=innerWidth"), true);
  await openLatest();
  await run("document.querySelector('.section-head button').click()");
  assert.equal(
    await run("document.querySelectorAll('.source-entry [role=switch]').length"),
    raw.subscriptions?.length ?? 0
  );
  assert.equal(await run("document.querySelector('.panel summary').textContent.includes('添加')"), true);
  await openLatest();
  await run("fetch('/api/feed').then(r=>r.json()).then(r=>r.cards.length)");
  const start = await run("document.querySelector('.title').textContent");
  assert.equal(start, core.latest(core.groupCards(raw.cards))[0].title);
  const status = await run("document.querySelector('.proof span').textContent");
  assert.match(status, /本地服务器|部分来源未同步|同步中|私人服务器|私人阅读台/);
  assert.equal(
    await run("document.documentElement.scrollWidth<=innerWidth"),
    true
  );
  await run("document.querySelector('.title').click()");
  assert.equal(await run("document.querySelector('h1').textContent"), start);
  assert.equal(
    await run("document.querySelector('#view a').protocol"),
    "https:"
  );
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
          "!!document.querySelector('.section-head') && document.querySelector('.proof span').textContent.includes('离线缓存')"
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
    "Phone-sized Chrome: today, subscriptions, latest article and offline reload verified."
  );
} finally {
  for (const socket of sockets) socket.close();
  proc.kill();
  service?.kill();
}
