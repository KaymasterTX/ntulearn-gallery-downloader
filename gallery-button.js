(() => {
  let host;
  function update() {
    const url = new URL(location.href);
    const gallery = url.hostname === "ntulearn.ntu.edu.sg"
      ? /^media\s+gallery$/i.test((url.searchParams.get("toolTitle") || "").trim())
      : /^\/(?:channel|category)\//i.test(url.pathname);
    if (!gallery) {
      host?.remove();
      return;
    }
    if (host?.isConnected) return;
    host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;bottom:18px;right:18px;z-index:2147483646";
    const root = host.attachShadow({mode:"open"});
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "批量下载";
    button.title = "选择要下载的课程视频或字幕";
    button.style.cssText = "cursor:pointer;color:white;background:#243f71;font:600 14px/1.5 system-ui,sans-serif;border:1px solid #fff;border-radius:8px;padding:9px 17px;box-shadow:0 2px 8px #162a4338";
    button.addEventListener("click", async () => {
      try {
        if (await chrome.runtime.sendMessage("open-gallery-queue")) return;
      } catch { /* An extension update invalidates existing page scripts. */ }
      button.textContent = "请刷新页面后重试";
    });
    root.append(button);
    document.documentElement.append(host);
  }
  window.navigation?.addEventListener("navigatesuccess", update);
  window.addEventListener("pageshow", update);
  window.addEventListener("popstate", update);
  update();
})();
