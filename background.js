// Keep long-running work in the visible queue tab. Closing it releases its helper.
async function openQueue(tab) {
  if (!tab.id) return;
  const page = chrome.runtime.getURL("queue.html");
  if (tab.url?.startsWith(page)) return;
  const url = page + "?source=" + tab.id;
  const open = (await chrome.tabs.query({windowId: tab.windowId})).find(t => t.url === url);
  if (open) await chrome.tabs.update(open.id, {active: true});
  else await chrome.tabs.create({url, index: tab.index + 1, openerTabId: tab.id});
}
chrome.action.onClicked.addListener(openQueue);
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message !== "open-gallery-queue" || sender.frameId !== 0 || !sender.tab) return;
  openQueue(sender.tab).then(() => respond(true), () => respond(false));
  return true;
});

chrome.tabs.onRemoved.addListener(async (owner) => {
  const key = "helper-" + owner;
  const helper = (await chrome.storage.session.get(key))[key];
  if (!helper) return;
  try {
    if (helper.tabId) {
      const tab = await chrome.tabs.get(helper.tabId);
      if (tab.openerTabId === owner) await chrome.tabs.remove(tab.id);
    } else {
      await chrome.scripting.executeScript({
        target: {tabId: helper.source, documentIds: [helper.documentId]},
        func: id => document.getElementById(id)?.remove(), args: [helper.name]
      });
    }
  } catch { /* Source tab or frame already closed. */ }
  await chrome.storage.session.remove(key);
});
