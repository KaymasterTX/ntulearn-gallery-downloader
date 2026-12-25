// Operations run in the isolated world of a single viewer frame.
(() => {
  if (globalThis.ntuDownloadStep) return;

  const attempted = new WeakSet();
  const byTestId = id => `[data-testid="${id}"]`;
  const normal = text => (text || "").replace(/\s+/g, " ").trim();
  const label = node => normal(node.getAttribute("aria-label") || node.getAttribute("title") || node.innerText);

  function usable(node) {
    if (!node || !node.getClientRects().length || node.closest('[hidden],[inert],[aria-disabled="true"],[disabled]')) return false;
    const style = getComputedStyle(node);
    return style.visibility !== "hidden" && style.visibility !== "collapse";
  }

  function first(selector, scope = document, predicate = () => true) {
    return Array.from(scope.querySelectorAll(selector)).find(node => usable(node) && predicate(node));
  }

  // Select a file only inside a download section. Rows for extra streams,
  // attachments and summaries share the same control in the PlayKit dialog.
  function playerFile(kind) {
    const sectionId = kind === "video" ? "download-overlay-sources-container" : "download-overlay-captions-container";
    const section = first(byTestId(sectionId));
    if (!section) return;
    return first(byTestId("download-item-download-button"), section, row => {
      if (kind !== "video") return true;
      return !/\.(?:png|jpe?g|webp|gif|svg|mp3|wav|m4a|aac|flac|ogg)\b/i.test(row.innerText);
    });
  }

  function portalFile(kind) {
    // Legacy KAF renders final file links on its own media page. Only follow
    // an actual download action present on that page, never a playback URL.
    if (!/\/(?:media|entry)(?:\/|$)/i.test(location.pathname)) return;
    return first("a[href]", document, anchor => {
      if (!(anchor instanceof HTMLAnchorElement)) return false;
      let url;
      try { url = new URL(anchor.href); } catch { return false; }
      if (url.protocol !== "https:") return false;
      if (kind === "video" && url.origin === location.origin && /\/downloadmedia\/index\/download\/flavorid\//i.test(url.pathname)) return true;
      if (!anchor.hasAttribute("download")) return false;
      const filename = anchor.download || url.pathname.split("/").pop() || "";
      const type = {video: /\.(mp4|mov|m4v|webm|mkv)$/i, captions: /\.(srt|vtt|dfxp|ttml)$/i, transcript: /\.txt$/i}[kind];
      if (!type.test(filename)) return false;
      const name = label(anchor);
      return kind === "transcript" ? /transcript|逐字稿|文字稿/i.test(name)
        : kind === "captions" ? /caption|subtitle|字幕/i.test(name) : /video|media|视频/i.test(name);
    });
  }

  function openOnce(node, detail) {
    if (!node) return null;
    if (!attempted.has(node)) {
      attempted.add(node);
      node.click();
    }
    return {state: "progress", detail};
  }

  function startViewer() {
    // PlayKit installs the download button in the Playback preset. Some
    // players show only a poster until the viewer presses their play button.
    const start = first(".playkit-pre-playback-play-button");
    const video = start?.closest(".playkit-player")?.querySelector("video");
    if (!start || !video || attempted.has(start)) return null;
    video.muted = true;
    video.addEventListener("playing", () => video.pause(), {once: true});
    return openOnce(start, "正在载入播放器的下载控件");
  }

  function transcriptDownload() {
    // On narrow players PlayKit renders the menu in its overlay portal.
    return first(`${byTestId("transcript_root")} ${byTestId("download-menu-item")}, ${byTestId("popover-overlay")} ${byTestId("download-menu-item")}`);
  }

  function upperBarEntry(kind) {
    const more = first('button[id^="uiManagers-more-button-"][aria-haspopup="menu"]');
    if (!more) return null;
    const menuId = more.getAttribute("aria-controls");
    const menu = menuId && document.getElementById(menuId);
    if (menu && usable(menu)) {
      const pattern = kind === "transcript" ? /^(?:show |open )?transcript$|^(?:逐字稿|文字稿|转录稿)$/i : /^(?:downloads?|下载)$/i;
      const control = first('[role="menuitem"],[tabindex="-1"]', menu, item => pattern.test(label(item)));
      return openOnce(control, "正在打开播放器菜单项");
    }
    return openOnce(more, "正在展开播放器菜单");
  }

  function prepare(kind) {
    const direct = kind === "transcript" ? transcriptDownload() : playerFile(kind);
    const file = direct || portalFile(kind);
    if (file) return {file};

    if (kind === "transcript") {
      const header = first(byTestId("transcript_header"));
      if (header) {
        const menu = first(byTestId("popover-anchor-container"), header)
          || first('button[aria-label]', header, button => /more transcript options|更多.*(?:文字稿|逐字稿|转录)/i.test(label(button)));
        if (menu && menu.getAttribute("aria-expanded") !== "true") return {control: menu, detail: "正在展开逐字稿菜单"};
        return {detail: "逐字稿未提供可用的文本下载项"};
      }
      const control = first(byTestId("transcript_pluginButton"));
      if (control) return {control, detail: "正在打开逐字稿"};
    } else {
      const overlay = first(byTestId("download-overlay"));
      if (overlay) {
        const populated = Boolean(first(byTestId("download-item-download-button"), overlay));
        return {unavailable: populated, detail: kind === "video" ? "下载面板里没有可用的视频文件" : "下载面板里没有可用的字幕文件"};
      }
      const control = first(`${byTestId("download-overlay-button")} button, button${byTestId("download-overlay-button")}`);
      if (control) return {control, detail: "正在打开下载面板"};

      if (kind === "video") {
        const tab = first('[role="tab"],a[data-toggle="tab"]', document,
          item => /^(?:downloads?|下载)$/i.test(label(item)) && item.getAttribute("aria-selected") !== "true"
            && (item.hasAttribute("aria-controls") || (item.getAttribute("href") || "").startsWith("#")));
        if (tab) return {control: tab, detail: "正在打开媒体页的下载选项卡"};
      }
    }
    return {};
  }

  function fileInfo(file, kind) {
    const info = {state: "ready", detail: label(file).slice(0, 220)};
    if (file instanceof HTMLAnchorElement) {
      info.expectedUrl = file.href;
      if (file.download) info.expectedFilename = file.download;
    } else if (kind !== "transcript") {
      const filename = (file.innerText || "").split(/\r?\n/).map(line => line.trim()).find(line => /\.[a-z\d]{2,5}$/i.test(line));
      if (filename) info.expectedFilename = filename;
    }
    return info;
  }

  globalThis.ntuDownloadStep = async (kind, action) => {
    if (!["video", "captions", "transcript"].includes(kind) || !["probe", "click"].includes(action)) return {state: "none"};
    const {file, control, detail, unavailable} = prepare(kind);
    if (file) {
      const info = fileInfo(file, kind);
      if (action === "click") file.click();
      return info;
    }
    if (action === "click") return {state: "none", detail: "下载项已改变"};
    if (control) return openOnce(control, detail);
    if (detail) return {state: "none", detail, unavailable};
    const upperBar = upperBarEntry(kind);
    if (upperBar) return upperBar;
    const starting = startViewer();
    if (starting) return starting;
    return {state: "none", detail: "没有找到此类型的下载控件"};
  };
})();
