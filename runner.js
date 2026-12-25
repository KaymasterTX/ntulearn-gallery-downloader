// Each run is tied to the exact gallery document that supplied the entry link.
const Runner = (() => {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const run = (tabId, documentId, script) => chrome.scripting.executeScript({
    target: {tabId, documentIds: [documentId]}, ...script
  }).then(results => results[0]?.result);

  function allowed(raw) {
    try {
      const url = new URL(raw);
      return url.protocol === "https:" && !url.username && !url.password && !url.port &&
        (["ntulearn.ntu.edu.sg", "ntulearnvideo.ntu.edu.sg", "kaltura.com"].includes(url.hostname) ||
          url.hostname.endsWith(".kaltura.com"));
    } catch { return false; }
  }

  async function frames(tabId) {
    return await chrome.webNavigation.getAllFrames({tabId}) || [];
  }

  async function scan(source) {
    const all = await frames(source);
    if (!allowed(all.find(frame => frame.frameId === 0)?.url)) {
      throw new Error("请在已登录的 NTULearn 课程中打开 Media Gallery，然后点击浏览器工具栏里的扩展。");
    }
    const readable = all.filter(frame => allowed(frame.url) && !frame.errorOccurred);
    const pages = await Promise.allSettled(readable.map(async frame => {
      const result = await run(source, frame.documentId, {files: ["gallery.js"]});
      return {frame, result};
    }));
    const items = new Map();
    const notes = new Set();
    for (const page of pages) {
      if (page.status !== "fulfilled") {
        notes.add("扫描时有页面发生跳转，请等课程列表加载完成后重新扫描。");
        continue;
      }
      const {frame, result} = page.value;
      if (result?.note) notes.add(result.note);
      for (const item of result?.items || []) {
        if (allowed(item.url) && !items.has(item.url)) {
          items.set(item.url, {...item, frameId: frame.frameId, documentId: frame.documentId});
        }
      }
    }
    if (!items.size) notes.add("请回到课程的 Media Gallery，选中 Media 标签并等到讲次列表出现，然后点击「重新扫描」。");
    return {items: [...items.values()], note: [...notes].join("\n")};
  }

  const helperKey = owner => "helper-" + owner;
  async function release(owner) {
    const key = helperKey(owner);
    const helper = (await chrome.storage.session.get(key))[key];
    if (!helper) return;
    try {
      if (helper.tabId) {
        const tab = await chrome.tabs.get(helper.tabId);
        if (tab.openerTabId === owner) await chrome.tabs.remove(tab.id);
      } else {
        await run(helper.source, helper.documentId, {
          func: name => document.getElementById(name)?.remove(), args: [helper.name]
        });
      }
    } catch { /* The original document may have been closed or reloaded. */ }
    await chrome.storage.session.remove(key);
  }

  async function openEntry(owner, source, item, method) {
    if (!allowed(item.url)) throw new Error("讲次链接超出扩展支持的网站。");
    if (method === "tab") {
      const tab = await chrome.tabs.create({url: item.url, active: false, openerTabId: owner});
      await chrome.storage.session.set({[helperKey(owner)]: {tabId: tab.id}});
      await chrome.tabs.update(tab.id, {muted: true});
      return {tabId: tab.id, root: 0};
    }
    const name = "ntu-course-download-" + crypto.randomUUID();
    const helper = {name, source, documentId: item.documentId};
    await chrome.storage.session.set({[helperKey(owner)]: helper});
    await run(source, item.documentId, {
      func: (name, url) => {
        const frame = document.createElement("iframe");
        frame.id = frame.name = name;
        frame.title = "正在读取所选讲次的下载选项";
        frame.setAttribute("aria-hidden", "true");
        frame.tabIndex = -1;
        frame.allow = "autoplay 'none'";
        frame.style.cssText = "position:fixed;left:-12000px;top:0;width:1100px;height:750px;border:0;pointer-events:none";
        frame.src = url;
        document.body.append(frame);
      },
      args: [name, item.url]
    });
    return {tabId: source, name, parent: item.frameId, url: item.url};
  }

  async function entryFrames(helper) {
    const list = await frames(helper.tabId);
    if (helper.root == null) {
      const children = list.filter(f => f.parentFrameId === helper.parent && allowed(f.url));
      // Identify the injected browsing context, independent of other gallery players.
      for (const frame of children) {
        const name = await run(helper.tabId, frame.documentId, {func: () => window.name}).catch(() => "");
        if (name === helper.name) { helper.root = frame.frameId; break; }
      }
    }
    if (helper.root == null) return [];
    const byId = new Map(list.map(f => [f.frameId, f]));
    return list.filter(frame => {
      if (!allowed(frame.url) || frame.errorOccurred) return false;
      let node = frame;
      while (node && node.frameId !== helper.root) node = byId.get(node.parentFrameId);
      return Boolean(node);
    });
  }

  async function probe(helper, kind, stop, timeout) {
    const loaded = new Set();
    const end = Date.now() + timeout;
    let missingSince = 0;
    while (Date.now() < end && !stop()) {
      const available = await entryFrames(helper);
      const results = await Promise.all(available.map(async frame => {
        try {
          if (!loaded.has(frame.documentId)) {
            await run(helper.tabId, frame.documentId, {files: ["player.js"]});
            loaded.add(frame.documentId);
          }
          const result = await run(helper.tabId, frame.documentId, {
            func: k => globalThis.ntuDownloadStep(k, "probe"), args: [kind]
          });
          if (result?.state === "ready" || result?.unavailable) return {frame, result};
        } catch { /* Player frames are replaced while a lecture loads. */ }
      }));
      const ready = results.find(r => r?.result.state === "ready");
      if (ready) return ready;
      // Give other media-page frames time to expose their own download tab.
      const absent = results.find(r => r?.result.unavailable);
      if (!absent) missingSince = 0;
      else if (!missingSince) missingSince = Date.now();
      else if (Date.now() - missingSince > 2500) return absent;
      await sleep(500);
    }
    return null;
  }

  function sameUrl(a, b) {
    if (!a || !b) return false;
    try {
      const x = new URL(a), y = new URL(b);
      x.hash = y.hash = "";
      return x.href === y.href;
    } catch { return false; }
  }

  function matches(item, ready, entryUrl, kind) {
    const {expectedUrl, expectedFilename} = ready.result;
    if (sameUrl(item.url, expectedUrl) || sameUrl(item.finalUrl, expectedUrl)) return true;
    const file = (item.filename || "").split(/[\\/]/).pop().toLowerCase();
    const mime = item.mime || "";
    const typeMatches = kind === "video" ? /\.(mp4|m4v|mov|webm|mkv|avi)$/i.test(file) || /^video\//.test(mime) :
      kind === "captions" ? /\.(srt|vtt|dfxp|ttml|xml|scc)$/i.test(file) || /vtt|subrip|ttml/.test(mime) :
        /\.txt$/i.test(file) || /^text\/plain/.test(mime);
    if (!typeMatches) return false;
    if (sameUrl(item.referrer, entryUrl) || sameUrl(item.referrer, ready.frame.url)) return true;
    if (!expectedFilename || !file) return false;
    const unnumbered = file.replace(/ \(\d+\)(?=\.[^.]+$)/, "");
    if (unnumbered !== expectedFilename.toLowerCase()) return false;
    try {
      const origin = new URL(ready.frame.url).origin;
      return [item.url, item.referrer].some(u => u && new URL(u).origin === origin);
    } catch { return false; }
  }

  async function clickAndObserve(helper, ready, entryUrl, kind) {
    // Listen before dispatch. Chrome can create a small subtitle download immediately.
    const candidates = new Set();
    const observe = item => candidates.add(item.id);
    chrome.downloads.onCreated.addListener(observe);
    try {
      let clicked;
      try {
        clicked = await run(helper.tabId, ready.frame.documentId, {
          func: k => globalThis.ntuDownloadStep(k, "click"), args: [kind]
        });
      } catch {
        return {state:"uncertain", message:"已尝试点击，页面随后跳转。请查看下载记录。"};
      }
      if (clicked?.state !== "ready") return {state:"missing", message:"下载入口已变化。"};
      const end = Date.now() + 10000;
      while (Date.now() < end) {
        for (const id of candidates) {
          const [item] = await chrome.downloads.search({id});
          if (item && matches(item, ready, entryUrl, kind)) {
            // The player owns its blob URLs. Keep its document alive while the
            // browser opens the blob and writes the first bytes to disk.
            if (item.url.startsWith("blob:") && item.state === "in_progress" && !item.bytesReceived) {
              const until = Date.now() + 10000;
              while (Date.now() < until) {
                await sleep(200);
                const [current] = await chrome.downloads.search({id});
                if (!current || current.state !== "in_progress" || current.bytesReceived > 0) break;
              }
            }
            return {state:"tracked", id};
          }
        }
        await sleep(250);
      }
      return {state:"uncertain", message:"已点击，未能匹配下载记录。请按 Ctrl+J 核对。"};
    } finally {
      chrome.downloads.onCreated.removeListener(observe);
    }
  }

  async function process(owner, source, item, kind, stop, preferences) {
    const methods = preferences.method === "tab" ? ["tab", "frame"] : ["frame", "tab"];
    for (const method of methods) {
      if (stop()) break;
      try {
        let ready, helper;
        try {
          helper = await openEntry(owner, source, item, method);
          ready = await probe(helper, kind, stop, 14000);
        } catch { /* An embedded lecture may require its own top-level tab. */ }
        if (ready && !stop()) {
          preferences.method = method;
          if (ready.result.unavailable) return {state:"missing", message:ready.result.detail};
          return await clickAndObserve(helper, ready, item.url, kind);
        }
      } finally {
        await release(owner);
      }
    }
    return stop() ? {state:"stopped", message:"已停止"} :
      {state:"missing", message:"未找到此下载入口。请检查课程登录状态、该讲次的下载设置或播放器版本。"};
  }
  return {scan, process, release};
})();
