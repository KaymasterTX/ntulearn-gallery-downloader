const el = id => document.getElementById(id);
const names = {video:"视频", captions:"字幕", transcript:"逐字稿"};
const source = Number(new URLSearchParams(location.search).get("source"));
const owner = (async () => (await chrome.tabs.getCurrent()).id)();
let rows = [];
let busy = false;
let stopping = false;
const remembered = new Map();
const tracked = new Map();

function kinds() {
  return Object.keys(names).filter(kind => el(kind).checked);
}

function eligible(row, kind) {
  return !["tracked","complete","uncertain"].includes(row.results[kind]?.state);
}

function pendingJobs(checked) {
  const formats = kinds();
  return checked.flatMap(row => formats.filter(kind => eligible(row, kind)).map(kind => ({row, kind})));
}

function updateControls() {
  const checked = rows.filter(r => r.check.checked);
  const work = pendingJobs(checked).length;
  el("start").disabled = busy || !work;
  el("all").disabled = busy;
  el("all").checked = rows.length > 0 && checked.length === rows.length;
  el("all").indeterminate = checked.length > 0 && checked.length < rows.length;
  el("count").textContent = "已选 " + checked.length + " / " + rows.length + " 讲 · 待提交 " + work + " 个文件";
  el("scan").disabled = el("formats").disabled = busy;
  for (const row of rows) row.check.disabled = busy;
}

function draw(row) {
  row.detail.replaceChildren();
  row.detail.classList.toggle("issue", Object.values(row.results).some(r =>
    ["missing","uncertain","interrupted"].includes(r.state)));
  for (const [kind, result] of Object.entries(row.results)) {
    const line = document.createElement("div");
    line.textContent = names[kind] + " · " + result.message;
    if (result.state === "uncertain") {
      const retry = document.createElement("button");
      retry.className = "retry";
      retry.textContent = "已核对未下载，允许重试";
      retry.addEventListener("click", () => {
        setResult(row, kind, {state:"missing", message:"已允许重试，可再次点「下载所选」。"});
        updateControls();
      });
      line.append(retry);
    }
    row.detail.append(line);
  }
}

function setResult(row, kind, result) {
  row.results[kind] = result;
  draw(row);
}

function buildRow(item) {
  const check = document.createElement("input");
  check.type = "checkbox";
  check.checked = false;
  check.addEventListener("change", updateControls);
  const label = document.createElement("label");
  label.append(check, document.createTextNode(item.title));
  const detail = document.createElement("div");
  detail.className = "result";
  const li = document.createElement("li");
  li.append(label, detail);
  el("entries").append(li);
  const row = {item, check, detail, results: remembered.get(item.url) || {}};
  remembered.set(item.url, row.results);
  draw(row);
  return row;
}

async function scan() {
  if (busy) return;
  busy = true;
  updateControls();
  el("status").textContent = "正在读取课程讲次和可识别的分页…";
  el("notice").hidden = true;
  try {
    const result = await Runner.scan(source);
    el("entries").replaceChildren();
    rows = result.items.map(buildRow);
    el("selection").hidden = !rows.length;
    el("status").textContent = rows.length ? "已识别 " + rows.length + " 讲。请勾选允许保存的讲次。" : "暂未读取到讲次。";
    el("notice").textContent = result.note;
    el("notice").hidden = !result.note;
  } catch (err) {
    rows = [];
    el("entries").replaceChildren();
    el("selection").hidden = true;
    el("status").textContent = "无法读取课程列表。";
    el("notice").textContent = err.message || "请回到课程媒体库，再次打开扩展。";
    el("notice").hidden = false;
  } finally {
    busy = false;
    updateControls();
  }
}

async function syncDownload(id) {
  const job = tracked.get(id);
  if (!job) return;
  const [file] = await chrome.downloads.search({id});
  if (!file || !tracked.has(id)) return;
  const state = file.state === "in_progress" ? "tracked" : file.state;
  const result = {state, id, message: state === "complete" ? "已保存" :
    state === "interrupted" ? "下载中断（" + (file.error || "原因未知") + "），可点「下载所选」重试。" : "浏览器正在下载…"};
  // A rescan rebuilds DOM rows but shares their result maps.
  const row = rows.find(r => r.item.url === job.row.item.url) || job.row;
  setResult(row, job.kind, result);
  if (state !== "tracked") tracked.delete(id);
  updateControls();
}

chrome.downloads.onChanged.addListener(change => {
  if (change.state && tracked.has(change.id)) syncDownload(change.id).catch(() => {});
});

async function start() {
  if (busy) return;
  const jobs = pendingJobs(rows.filter(row => row.check.checked));
  if (!jobs.length) return;
  const lectures = new Set(jobs.map(job => job.row)).size;
  const counts = kinds().map(kind => {
    const count = jobs.filter(job => job.kind === kind).length;
    return count ? names[kind] + " " + count + " 个" : "";
  }).filter(Boolean);
  if (!window.confirm("准备下载 " + lectures + " 讲，共 " + jobs.length + " 个文件。\n" +
    counts.join("、") + "。\n请确认这些内容均已获准保存。继续下载吗？")) return;
  busy = true;
  stopping = false;
  updateControls();
  el("stop").hidden = false;
  el("stop").disabled = false;
  const preferences = {};
  let issued = 0, uncertain = 0, failed = 0;
  try {
    const tabId = await owner;
    for (const [index, {row, kind}] of jobs.entries()) {
      if (stopping) break;
      el("status").textContent = "正在处理 " + (index + 1) + " / " + jobs.length + " · " + row.item.title;
      setResult(row, kind, {state:"working", message:"正在检查下载入口…"});
      try {
        const result = await Runner.process(tabId, source, row.item, kind, () => stopping, preferences);
        if (result.state === "tracked") {
          issued++;
          setResult(row, kind, {...result, message:"已交给浏览器"});
          tracked.set(result.id, {row, kind});
          await syncDownload(result.id);
        } else {
          if (result.state === "uncertain") uncertain++;
          if (result.state === "missing") failed++;
          setResult(row, kind, result);
        }
      } catch (err) {
        failed++;
        setResult(row, kind, {state:"missing", message:"处理失败：" + err.message});
      }
    }
  } finally {
    await Runner.release(await owner).catch(() => {});
    busy = false;
    el("stop").hidden = true;
    el("status").textContent = (stopping ? "队列已停止" : "队列处理完毕") + " · 已提交 " + issued +
      " 个，待核对 " + uncertain + " 个，未提交 " + failed + " 个。";
    updateControls();
  }
}

el("scan").addEventListener("click", scan);
el("start").addEventListener("click", start);
el("stop").addEventListener("click", () => {
  stopping = true;
  el("stop").disabled = true;
  el("status").textContent = "正在停止。已提交的下载会在浏览器中继续。";
});
el("all").addEventListener("change", () => {
  for (const row of rows) row.check.checked = el("all").checked;
  updateControls();
});
el("formats").addEventListener("change", updateControls);
el("history").addEventListener("click", () => chrome.tabs.create({
  url: navigator.userAgent.includes("Edg/") ? "edge://downloads/" : "chrome://downloads/"
}));
(async () => {
  await Runner.release(await owner);
  await scan();
})().catch(() => {
  el("status").textContent = "请从课程 Media Gallery 页点击工具栏里的扩展。";
});
