import { handleToolbarClick } from "../src/background.js";

window.runFreshReloadTest = async (assetUrl) => {
  await fetch(assetUrl);
  await fetch(assetUrl);

  const currentTab = await chrome.tabs.getCurrent();
  const tabs = await chrome.tabs.query({ windowType: "normal" });
  const tab = tabs.find(({ id }) => id !== currentTab.id);

  if (!tab) {
    throw new Error("A separate tab is not available for the reload test.");
  }

  let reloadTimeout;
  const reloadObserved = new Promise((resolve, reject) => {
    const listener = (updatedTabId, changeInfo) => {
      if (updatedTabId !== tab.id || changeInfo.status !== "loading") {
        return;
      }

      clearTimeout(reloadTimeout);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve(true);
    };

    chrome.tabs.onUpdated.addListener(listener);
    reloadTimeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error("Chrome did not report the target tab reloading."));
    }, 5000);
  });

  await handleToolbarClick(tab);
  const reloaded = await reloadObserved;
  await fetch(assetUrl);

  return {
    tabId: tab.id,
    badge: await chrome.action.getBadgeText({ tabId: tab.id }),
    reloaded,
  };
};
