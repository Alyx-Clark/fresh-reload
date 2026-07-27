import { clearCacheAndHardReload } from "./reload.js";

const activeReloads = new Set();
const BADGE_CLEAR_DELAY_MS = 1800;

async function setBadge(tabId, text, color) {
  await chrome.action.setBadgeBackgroundColor({ tabId, color });
  await chrome.action.setBadgeText({ tabId, text });
}

function clearBadgeLater(tabId) {
  setTimeout(() => {
    void chrome.action.setBadgeText({ tabId, text: "" });
  }, BADGE_CLEAR_DELAY_MS);
}

export async function handleToolbarClick(tab) {
  if (!Number.isInteger(tab?.id) || activeReloads.has(tab.id)) {
    return;
  }

  activeReloads.add(tab.id);
  await setBadge(tab.id, "…", "#0f766e");

  try {
    await clearCacheAndHardReload(chrome, tab);
    await setBadge(tab.id, "✓", "#15803d");
  } catch (error) {
    console.error("Fresh Reload failed", error);
    await setBadge(tab.id, "!", "#b91c1c");
  } finally {
    activeReloads.delete(tab.id);
    clearBadgeLater(tab.id);
  }
}

chrome.action.onClicked.addListener((tab) => {
  void handleToolbarClick(tab);
});
