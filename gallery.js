// Executed in each supported frame of the open course gallery.
(async () => {
  const items = new Map();
  const scrollPositions = new Map();
  function finish(note = "") {
    for (const [el, top] of scrollPositions) el.scrollTop = top;
    return {
      items: [...items.values()].map(({ url, title }) => ({ url, title })),
      partial: Boolean(note),
      note
    };
  }
  const allowedHost = host => host === "ntulearn.ntu.edu.sg" ||
    host === "ntulearnvideo.ntu.edu.sg" || /(?:^|\.)kaltura\.com$/i.test(host);
  if (location.protocol !== "https:" || !allowedHost(location.hostname)) return finish();

  // Both /media/entryId and /media/title/entryId/galleryId are used by Kaltura.
  const mediaPath = /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/)?media\/(?:([^/]+)\/)?(\d+_[a-z0-9-]+)(?:\/\d+)?\/?$/i;
  if (mediaPath.test(location.pathname)) return finish();
  const galleryPath = /\/(?:course-gallery|coursegallery|channel|category|gallery)(?:\/|$)/i;
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const clean = value => (value || "").replace(/\s+/g, " ").trim();
  const live = node => node.ownerDocument === document;

  function visible(node) {
    if (node.closest('[hidden],[aria-hidden="true"],template')) return false;
    if (!live(node)) return true;
    const style = getComputedStyle(node);
    return style.visibility !== "hidden" && style.display !== "none" &&
      (node.getClientRects().length > 0 || Boolean(node.querySelector("img")?.getClientRects().length));
  }

  function mediaTab(doc) {
    return [...doc.querySelectorAll('#media-tab,[role="tab"]')].find(el =>
      el.id === "media-tab" || /^(?:\d+\s+)?(?:media|媒体)(?:\s*\(\d+\))?$/i.test(clean(el.textContent)));
  }

  function listRoot(doc) {
    const tab = mediaTab(doc);
    const id = tab?.getAttribute("aria-controls");
    const pane = (id && doc.getElementById(id)) || doc.getElementById("media-pane");
    return pane || doc.querySelector('#mainGalleryContent,#galleryHolder,[data-testid="media-gallery"],main,[role="main"]') || doc.body;
  }

  function linksIn(root, base) {
    const found = new Set();
    if (!root) return found;
    for (const anchor of root.querySelectorAll("a[href]")) {
      const surrounding = anchor.closest('nav,footer,header,aside,[role="navigation"],[role="menu"],[role="tablist"]');
      if ((surrounding && root.contains(surrounding)) || !visible(anchor)) continue;
      let url;
      try { url = new URL(anchor.getAttribute("href"), base); } catch { continue; }
      if (url.protocol !== "https:" || !allowedHost(url.hostname) || url.username || url.password || url.port) continue;
      const match = url.pathname.match(mediaPath);
      if (!match) continue;
      const [, slug, entryId] = match;
      const key = url.origin + "/" + entryId;
      url.hash = "";
      const options = [
        [7, anchor.closest(".thumb_wrapper[title]")?.title],
        [6, anchor.getAttribute("data-original-title")],
        [5, anchor.querySelector("h2,h3,h4,[data-testid='media-title']")?.textContent],
        [4, anchor.getAttribute("title")],
        [3, anchor.getAttribute("aria-label")],
        [2, (live(anchor) ? anchor.innerText : anchor.textContent)?.trim().split(/\r?\n/).find(Boolean)],
        [1, anchor.querySelector("img[alt]")?.alt]
      ];
      let fallback = entryId;
      if (slug && !/^(?:t|entryid)$/i.test(slug)) {
        try { fallback = decodeURIComponent(slug).replace(/\+/g, " "); } catch { /* Unusual URL encoding. */ }
      }
      let title = fallback;
      let rank = 0;
      for (const [score, value] of options) {
        const text = clean(value);
        if (!text || /^(?:\d+[\d\s:.]*|play(?: video)?|view(?: media)?|thumbnail|\d+ comments?\b.*)$/i.test(text)) continue;
        title = text.slice(0, 220);
        rank = score;
        break;
      }
      found.add(key);
      if (!items.has(key) || items.get(key).rank < rank) items.set(key, { url: url.href, title, rank });
    }
    return found;
  }

  const controls = 'button,a[href],[role="button"],input[type="button"]';
  const excludedArea = 'header,footer,aside,[role="tablist"],[role="menu"],[role="dialog"],article,' +
    '[class*="comment" i],[id*="comment" i],[class*="filter" i],[class*="description" i]';
  const pagerArea = '.pagination,.pager,[class*="pagin" i],[aria-label*="pagin" i],[aria-label*="分页"]';

  function nextControl(root) {
    for (const el of root.querySelectorAll(controls)) {
      if (!visible(el) || el.closest(excludedArea) || el.closest('[disabled],[aria-disabled="true"],.disabled')) continue;
      const labels = [el.getAttribute("aria-label"), el.getAttribute("title"), el.value, el.textContent].map(clean);
      const more = labels.some(label => /^(?:(?:load|show|view) more(?: (?:\d+ )?(?:media(?: items)?|videos|items|results|entries))?|加载更多(?:视频|结果)?|显示更多(?:视频|结果)?)$/i.test(label));
      const next = labels.some(label => /^(?:next(?: page)?|go to (?:the )?next page|下一页|[›»→])$/i.test(label));
      if (more || (next && (el.closest(pagerArea) || el.relList?.contains("next") ||
          labels.some(label => /^(?:next page|go to (?:the )?next page|下一页)$/i.test(label))))) return el;
    }
    return null;
  }

  // Follow only an actual pagination link for the same gallery. Reading its HTML
  // preserves the open tab, including its Blackboard/LTI embedding context.
  function galleryPageLink(control, base) {
    const href = control.getAttribute("href")?.trim();
    if (!href || href.startsWith("#") || /^javascript:\s*(?:void\s*\(\s*0\s*\)|;)\s*;?$/i.test(href)) return null;
    try {
      const url = new URL(href, base);
      const here = new URL(base);
      const stripPage = path => path.replace(/\/page\/\d+\/?$/i, "").replace(/\/$/, "");
      if (url.origin === here.origin && !url.username && !url.password &&
          stripPage(url.pathname) === stripPage(here.pathname) && url.href !== here.href) {
        const unchanged = u => {
          const copy = new URLSearchParams(u.search);
          for (const k of [...copy.keys()]) if (/^(?:p|page|pageNumber|offset|start)$/i.test(k)) copy.delete(k);
          copy.sort();
          return copy.toString();
        };
        if (unchanged(url) === unchanged(here)) return url;
      }
    } catch { /* Unrecognized next-page target. */ }
    return false;
  }

  const tab = mediaTab(document);
  const knownGallery = galleryPath.test(location.pathname) || Boolean(tab || document.querySelector('#galleryHolder,#galleryGrid'));
  const counter = tab && [tab.getAttribute("data-original-title"), tab.getAttribute("aria-label"), tab.textContent]
    .map(clean).map(text => text.match(/\b([\d,]+)\s*(?:media\b|videos?\b|个视频|个媒体)/i)).find(Boolean);
  const total = counter ? Number(counter[1].replace(/,/g, "")) : null;
  if (knownGallery && tab && visible(tab) && tab.getAttribute("aria-selected") !== "true") {
    const href = tab.getAttribute("href");
    const pane = document.getElementById(tab.getAttribute("aria-controls") || "media-pane");
    if ((!href || href.startsWith("#")) && (!pane || !visible(pane))) tab.click();
  }

  let sourceDoc = document;
  let base = document.baseURI;
  let root = listRoot(sourceDoc);
  let current = linksIn(root, base);
  if (!current.size && knownGallery) {
    const until = Date.now() + 4200;
    while (!current.size && Date.now() < until) {
      await delay(240);
      root = listRoot(sourceDoc);
      current = linksIn(root, base);
    }
  }
  if (!current.size) return finish(knownGallery ? "未识别到视频链接。请在媒体库中选 Media 标签，等标题显示后再扫描。" : "");

  const visitedPages = new Set([base]);
  const until = Date.now() + 45000;
  let pages = 1;
  while (true) {
    if (total !== null && items.size >= total) return finish();
    if (!knownGallery && root === document.body) return finish();
    const next = nextControl(root);
    const sentinel = sourceDoc === document && root.querySelector(".endlessScroll");
    if (!next && !sentinel) {
      return finish(total !== null && total > items.size ?
        `页面标有 ${total} 条媒体，当前识别到 ${items.size} 个视频链接。请检查筛选条件或列表下方的翻页入口。` : "");
    }
    if (pages >= 60 || Date.now() >= until) return finish("已达到本次扫描上限，还有列表页可加载。");
    const link = next ? galleryPageLink(next, base) : null;
    if (link === false || (sourceDoc !== document && !link)) return finish("此翻页控件需要在媒体库中操作。请翻页后再次扫描。");
    const before = items.size;
    if (link) {
      if (visitedPages.has(link.href)) return finish("列表的下一页重复，已保留识别到的视频。");
      visitedPages.add(link.href);
      try {
        const response = await fetch(link, {
          credentials: "same-origin", redirect: "error", signal: AbortSignal.timeout(7000)
        });
        if (!response.ok || !/text\/html/i.test(response.headers.get("Content-Type") || "")) throw new Error();
        sourceDoc = new DOMParser().parseFromString(await response.text(), "text/html");
        base = response.url;
        root = listRoot(sourceDoc);
        linksIn(root, base);
      } catch {
        return finish("读取下一页失败。请在媒体库中翻页后再次扫描。");
      }
    } else {
      if (next) {
        if (next.form && next.type === "submit") return finish("请在媒体库中翻页后再次扫描。");
        next.click();
      } else {
        // Kaltura legacy galleries append entries when this marker scrolls into view.
        for (let parent = sentinel.parentElement; parent; parent = parent.parentElement) {
          if (!scrollPositions.has(parent) && parent.scrollHeight > parent.clientHeight) {
            scrollPositions.set(parent, parent.scrollTop);
          }
        }
        sentinel.scrollIntoView({ block: "center", behavior: "instant" });
      }
      const updateUntil = Math.min(until, Date.now() + 5500);
      let stableSince = 0;
      let lastCount = before;
      do {
        await delay(220);
        root = listRoot(document);
        linksIn(root, base);
        if (items.size !== lastCount) {
          lastCount = items.size;
          stableSince = Date.now();
        }
        if (stableSince && Date.now() - stableSince >= 450) break;
      } while (Date.now() < updateUntil);
    }
    if (items.size === before) return finish("翻页后未发现新的视频链接。请检查列表是否还有下一页。");
    pages++;
  }
})();
