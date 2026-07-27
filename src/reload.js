export function assertReloadableTab(tab) {
  if (!Number.isInteger(tab?.id)) {
    throw new Error("Fresh Reload needs an active browser tab.");
  }

  return tab.id;
}

export async function clearCacheAndHardReload({ browsingData, tabs }, tab) {
  const tabId = assertReloadableTab(tab);

  await browsingData.removeCache({ since: 0 });
  await tabs.reload(tabId, { bypassCache: true });

  return tabId;
}
