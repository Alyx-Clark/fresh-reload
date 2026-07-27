import test from "node:test";
import assert from "node:assert/strict";

import {
  assertReloadableTab,
  clearCacheAndHardReload,
} from "../src/reload.js";

test("clearCacheAndHardReload clears all browser cache before reloading", async () => {
  const calls = [];
  const apis = {
    browsingData: {
      async removeCache(options) {
        calls.push(["removeCache", options]);
      },
    },
    tabs: {
      async reload(tabId, options) {
        calls.push(["reload", tabId, options]);
      },
    },
  };

  const tabId = await clearCacheAndHardReload(apis, { id: 42 });

  assert.equal(tabId, 42);
  assert.deepEqual(calls, [
    ["removeCache", { since: 0 }],
    ["reload", 42, { bypassCache: true }],
  ]);
});

test("reload is not attempted if clearing the cache fails", async () => {
  let reloadCalled = false;
  const apis = {
    browsingData: {
      async removeCache() {
        throw new Error("cache failure");
      },
    },
    tabs: {
      async reload() {
        reloadCalled = true;
      },
    },
  };

  await assert.rejects(
    clearCacheAndHardReload(apis, { id: 7 }),
    /cache failure/,
  );
  assert.equal(reloadCalled, false);
});

test("assertReloadableTab rejects a click without a tab id", () => {
  assert.throws(() => assertReloadableTab({}), /active browser tab/);
  assert.throws(() => assertReloadableTab(undefined), /active browser tab/);
});
