import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const chromeBinary = process.env.CHROME_BINARY;

if (!chromeBinary) {
  throw new Error("Set CHROME_BINARY to a Chrome executable.");
}

const extensionDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const profileDirectory = await mkdtemp(join(tmpdir(), "fresh-reload-e2e-"));
const requestCounts = new Map();
const delay = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pendingCommands = new Map();

    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);

      if (!message.id || !this.pendingCommands.has(message.id)) {
        return;
      }

      const { resolve, reject } = this.pendingCommands.get(message.id);
      this.pendingCommands.delete(message.id);

      if (message.error) {
        reject(new Error(`${message.error.code}: ${message.error.message}`));
      } else {
        resolve(message.result);
      }
    });
    socket.addEventListener("close", () => {
      for (const { reject } of this.pendingCommands.values()) {
        reject(new Error("Chrome closed the DevTools connection."));
      }
      this.pendingCommands.clear();
    });
  }

  static async connect(webSocketUrl) {
    const socket = new WebSocket(webSocketUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    return new CdpClient(socket);
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const message = { id, method, params };

    if (sessionId) {
      message.sessionId = sessionId;
    }

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingCommands.delete(id);
        reject(new Error(`Chrome command timed out: ${method}`));
      }, 10_000);
      this.pendingCommands.set(id, {
        resolve: (value) => {
          clearTimeout(timeout);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timeout);
          reject(error);
        },
      });
      this.socket.send(JSON.stringify(message));
    });
  }

  close() {
    this.socket.close();
  }
}

function waitForDevToolsUrl(process, diagnostics) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Chrome did not start.\n${diagnostics.join("")}`));
    }, 20_000);

    process.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      diagnostics.push(text);
      const match = text.match(/DevTools listening on (ws:\/\/[^\s]+)/);

      if (match) {
        clearTimeout(timeout);
        resolve(match[1]);
      }
    });

    process.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Chrome exited early with code ${code}.`));
    });
  });
}

async function findTarget(client, predicate) {
  let lastTargetInfos = [];

  for (let attempt = 0; attempt < 80; attempt += 1) {
    const { targetInfos } = await client.send("Target.getTargets");
    lastTargetInfos = targetInfos;
    const target = targetInfos.find(predicate);

    if (target) {
      return target;
    }

    await delay(100);
  }

  throw new Error(
    `The expected Chrome target did not appear. Targets: ${JSON.stringify(
      lastTargetInfos.map(({ type, title, url }) => ({ type, title, url })),
    )}\nChrome diagnostics:\n${diagnostics.join("")}`,
  );
}

async function evaluate(client, sessionId, expression) {
  const result = await client.send(
    "Runtime.evaluate",
    { expression, awaitPromise: true, returnByValue: true },
    sessionId,
  );

  if (result.exceptionDetails) {
    const description =
      result.result?.description ?? result.exceptionDetails.text;
    throw new Error(description);
  }

  return result.result.value;
}

const server = createServer((request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  requestCounts.set(path, (requestCounts.get(path) ?? 0) + 1);

  if (path === "/cached.js") {
    response.writeHead(200, {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600",
      "Content-Type": "application/javascript",
    });
    response.end("document.body.dataset.assetLoaded = 'true';");
    return;
  }

  response.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Type": "text/html",
  });
  response.end(
    "<!doctype html><title>Fresh Reload Test</title><h1>Fresh Reload Test</h1><script src='/cached.js'></script>",
  );
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
const testUrl = `http://127.0.0.1:${address.port}/`;
const diagnostics = [];
const chromeProcess = spawn(
  chromeBinary,
  [
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=900,650",
    "--window-position=20,20",
    `--user-data-dir=${profileDirectory}`,
    `--disable-extensions-except=${extensionDirectory}`,
    `--load-extension=${extensionDirectory}`,
    "--remote-debugging-port=0",
    "about:blank",
  ],
  { stdio: ["ignore", "pipe", "pipe"] },
);

let client;

try {
  const webSocketUrl = await waitForDevToolsUrl(chromeProcess, diagnostics);
  client = await CdpClient.connect(webSocketUrl);
  console.log("Chrome started.");

  const extensionWorker = await findTarget(
    client,
    ({ type, url }) =>
      type === "service_worker" &&
      url.startsWith("chrome-extension://") &&
      url.endsWith("/src/background.js"),
  );
  const extensionId = new URL(extensionWorker.url).host;

  const { targetId: harnessTargetId } = await client.send(
    "Target.createTarget",
    { url: `chrome-extension://${extensionId}/test/harness.html` },
  );
  const harness = await findTarget(
    client,
    ({ targetId }) => targetId === harnessTargetId,
  );
  const { sessionId: harnessSession } = await client.send(
    "Target.attachToTarget",
    { targetId: harness.targetId, flatten: true },
  );
  await client.send("Runtime.enable", {}, harnessSession);
  console.log("Extension harness opened.");

  let harnessReady = false;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    harnessReady = await evaluate(
      client,
      harnessSession,
      "typeof window.runFreshReloadTest === 'function'",
    );
    if (harnessReady) {
      break;
    }
    await delay(100);
  }
  if (!harnessReady) {
    const harnessState = await evaluate(
      client,
      harnessSession,
      `({
        href: location.href,
        title: document.title,
        body: document.body?.innerText ?? "",
        runtimeId: chrome?.runtime?.id ?? null,
        html: document.documentElement?.outerHTML ?? ""
      })`,
    );
    throw new Error(
      `The extension test harness did not load: ${JSON.stringify(harnessState)}`,
    );
  }
  console.log("Extension harness ready.");

  const result = await Promise.race([
    evaluate(
      client,
      harnessSession,
      `window.runFreshReloadTest(${JSON.stringify(
        `${testUrl}cached.js`,
      )})`,
    ),
    delay(10_000).then(() => {
      throw new Error("The cache-clear and hard-reload action timed out.");
    }),
  ]);

  assert.ok(Number.isInteger(result.tabId), "Chrome provided the active tab");
  assert.equal(result.badge, "✓", "the toolbar reports success");
  assert.equal(result.reloaded, true, "Chrome observed the target tab reload");

  for (let attempt = 0; attempt < 50; attempt += 1) {
    if ((requestCounts.get("/cached.js") ?? 0) >= 2) {
      break;
    }
    await delay(100);
  }

  assert.equal(
    requestCounts.get("/cached.js"),
    2,
    "the cacheable asset was fetched again after the cache clear",
  );
  console.log(
    "Chrome E2E passed: cache cleared, cached asset refetched, active tab hard-reloaded, and success badge shown.",
  );
} finally {
  client?.close();
  chromeProcess.kill("SIGTERM");
  server.close();
  server.closeAllConnections?.();

  await Promise.race([
    new Promise((resolve) => chromeProcess.once("exit", resolve)),
    delay(2_000),
  ]);

  if (chromeProcess.exitCode === null) {
    chromeProcess.kill("SIGKILL");
  }

  await rm(profileDirectory, { recursive: true, force: true });
}
