// 本機儀表板：視覺化接龍目前的循環、階段、討論與章節進度。
// 只讀取本機檔案（state.json、discuss/、logs/），不會干擾執行中的流程。
// 用法：node tools/dashboard.mjs（預設 http://localhost:8787）
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 8787);

function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
function readTextSafe(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}
function nn(n) {
  return String(n).padStart(2, "0");
}

function apiState() {
  const config = readJsonSafe(path.join(ROOT, "config.json")) ?? {};
  const state = readJsonSafe(path.join(ROOT, "state.json")) ?? {};
  const cycle = state.cycle ?? 1;
  const discussText = readTextSafe(path.join(ROOT, "discuss", `c${nn(cycle)}.md`));

  // 最近的呼叫紀錄（logs/*.json，新的在前）
  let recentCalls = [];
  try {
    recentCalls = fs
      .readdirSync(path.join(ROOT, "logs"))
      .filter((f) => f.endsWith(".json"))
      .sort()
      .reverse()
      .slice(0, 12)
      .map((f) => {
        const j = readJsonSafe(path.join(ROOT, "logs", f)) ?? {};
        return { file: f, at: j.at, label: j.label, model: j.model, outcome: j.outcome ?? (j.mock ? "mock" : "") };
      });
  } catch {
    /* logs 目錄不存在時忽略 */
  }

  // 章節清單（以 state.chapters 為準）
  const chapters = { A: [], B: [] };
  for (const [key, rec] of Object.entries(state.chapters ?? {})) {
    const [story, num] = key.split("/");
    if (chapters[story]) chapters[story].push({ n: Number(num), ...rec });
  }
  chapters.A.sort((a, b) => a.n - b.n);
  chapters.B.sort((a, b) => a.n - b.n);

  return {
    now: new Date().toISOString(),
    totalCycles: config.totalCycles,
    reviewInterval: config.reviewInterval,
    minHanChars: config.chapter?.minHanChars,
    state: {
      cycle,
      phase: state.phase,
      assignment: state.assignment,
      discussion: state.discussion,
      awaitingReview: state.awaitingReview,
      finished: state.finished,
    },
    chapters,
    discussText,
    recentCalls,
  };
}

/** 白名單檔案檢視（避免任意路徑讀取） */
function safeFile(rel) {
  const ok = ["A/", "B/", "discuss/", "logs/", "feedback/", "refs/"].some((p) => rel.startsWith(p));
  if (!ok || rel.includes("..")) return null;
  const abs = path.join(ROOT, rel);
  if (!abs.startsWith(ROOT)) return null;
  return readTextSafe(abs);
}

const HTML = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>接龍儀表板</title>
<style>
  :root { --bg:#f5f6f8; --card:#fff; --fg:#1c1e21; --muted:#6b7280; --line:#e5e7eb;
          --ok:#16a34a; --warn:#d97706; --bad:#dc2626; --accent:#2563eb; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#111418; --card:#1b1f26; --fg:#e8eaed; --muted:#9aa3af; --line:#2a3039;
            --ok:#4ade80; --warn:#fbbf24; --bad:#f87171; --accent:#60a5fa; }
  }
  * { box-sizing:border-box; }
  body { margin:0; padding:16px; background:var(--bg); color:var(--fg);
         font:14px/1.6 "Microsoft JhengHei", system-ui, sans-serif; }
  h1 { font-size:18px; margin:0 0 12px; }
  h2 { font-size:14px; margin:0 0 8px; color:var(--muted); font-weight:600; }
  .grid { display:grid; gap:12px; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:14px; }
  .wide { grid-column:1/-1; }
  .phases { display:flex; gap:6px; margin:8px 0; }
  .phase { flex:1; text-align:center; padding:6px 4px; border-radius:8px; border:1px solid var(--line); color:var(--muted); }
  .phase.cur { background:var(--accent); color:#fff; border-color:var(--accent); font-weight:700; }
  .cycles { display:flex; gap:3px; margin-top:8px; }
  .cyc { flex:1; height:14px; border-radius:4px; background:var(--line); position:relative; }
  .cyc.done { background:var(--ok); }
  .cyc.cur { background:var(--accent); }
  .cyc.review::after { content:"★"; position:absolute; top:-18px; left:50%; transform:translateX(-50%); font-size:10px; color:var(--warn); }
  table { width:100%; border-collapse:collapse; }
  td,th { padding:4px 8px; text-align:left; border-bottom:1px solid var(--line); }
  th { color:var(--muted); font-weight:600; }
  .badge { display:inline-block; padding:1px 8px; border-radius:99px; font-size:12px; border:1px solid var(--line); }
  .b-ok { color:var(--ok); border-color:var(--ok); }
  .b-warn { color:var(--warn); border-color:var(--warn); }
  .b-bad { color:var(--bad); border-color:var(--bad); }
  pre { white-space:pre-wrap; word-break:break-word; background:var(--bg); border:1px solid var(--line);
        border-radius:8px; padding:10px; max-height:420px; overflow:auto; font:13px/1.6 inherit; }
  a { color:var(--accent); cursor:pointer; text-decoration:none; }
  .muted { color:var(--muted); }
  .kv b { font-size:18px; }
</style>
</head>
<body>
<h1>雙模型故事接龍 <span id="updated" class="muted" style="font-size:12px"></span></h1>
<div class="grid">
  <div class="card wide">
    <div style="display:flex; flex-wrap:wrap; gap:24px" class="kv">
      <div>循環 <b id="cycle">–</b></div>
      <div>階段 <b id="phase">–</b></div>
      <div>故事A作者（奇數章） <b id="asgA">–</b></div>
      <div>故事B作者（奇數章） <b id="asgB">–</b></div>
      <div>討論 <b id="disc">–</b></div>
    </div>
    <div class="phases" id="phases"></div>
    <div class="cycles" id="cycles" style="margin-top:22px"></div>
    <div class="muted" style="font-size:12px; margin-top:4px">★ = 審查檢查點（流程會暫停等你回饋）</div>
  </div>
  <div class="card"><h2>故事 A 章節</h2><table id="tblA"></table></div>
  <div class="card"><h2>故事 B 章節</h2><table id="tblB"></table></div>
  <div class="card wide"><h2>本循環討論（即時）</h2><pre id="discuss">（尚無討論內容）</pre></div>
  <div class="card wide"><h2>最近的模型呼叫</h2><table id="calls"></table></div>
  <div class="card wide" id="viewerCard" style="display:none"><h2 id="viewerTitle">檔案檢視</h2><pre id="viewer"></pre></div>
</div>
<script>
const PHASES = ["DISCUSS","WRITE","VALIDATE","PUBLISH"];
const PHASE_NAMES = { DISCUSS:"討論", WRITE:"寫作", VALIDATE:"驗證", PUBLISH:"發布", REVIEW:"等待審查", DONE:"完成" };
function esc(s){ return String(s).replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c])); }

async function viewFile(rel){
  const r = await fetch("/file?path=" + encodeURIComponent(rel));
  document.getElementById("viewerTitle").textContent = "檔案檢視：" + rel;
  document.getElementById("viewer").textContent = r.ok ? await r.text() : "（讀取失敗）";
  document.getElementById("viewerCard").style.display = "";
  document.getElementById("viewerCard").scrollIntoView({behavior:"smooth"});
}

function chapterRows(list, minHan){
  let html = "<tr><th>章</th><th>作者</th><th>漢字數</th><th>狀態</th></tr>";
  if (!list.length) return html + '<tr><td colspan="4" class="muted">尚無章節</td></tr>';
  for (const c of list) {
    const file = (c.story||"") ;
    const st = c.published ? '<span class="badge b-ok">已發布</span>'
             : c.saved ? '<span class="badge b-warn">已存檔</span>'
             : '<span class="badge">進行中</span>';
    const low = c.underMin ? ' <span class="badge b-bad">低於下限</span>' : "";
    html += "<tr><td><a onclick=\\"viewFile('" + c._file + "')\\">第 " + c.n + " 章</a></td><td>" + esc(c.author||"–")
          + "</td><td>" + (c.hanChars ?? "–") + "</td><td>" + st + low + "</td></tr>";
  }
  return html;
}

async function tick(){
  let d;
  try { d = await (await fetch("/api/state")).json(); } catch { return; }
  const s = d.state;
  document.getElementById("updated").textContent = "更新於 " + new Date(d.now).toLocaleTimeString();
  document.getElementById("cycle").textContent = s.cycle + " / " + (d.totalCycles ?? "?");
  document.getElementById("phase").textContent = (PHASE_NAMES[s.phase] ?? s.phase ?? "–")
    + (s.awaitingReview ? "（等你回饋後 resume）" : "") + (s.finished ? "（全部完成）" : "");
  document.getElementById("asgA").textContent = s.assignment?.A ?? "未定";
  document.getElementById("asgB").textContent = s.assignment?.B ?? "未定";
  const disc = s.discussion ?? {};
  document.getElementById("disc").textContent = (disc.messagesDone ?? 0) + " 則發言";

  document.getElementById("phases").innerHTML = PHASES.map(p =>
    '<div class="phase' + (p===s.phase ? " cur" : "") + '">' + PHASE_NAMES[p] + "</div>").join("");

  const total = d.totalCycles ?? 12, ri = d.reviewInterval ?? 4;
  let cy = "";
  for (let i=1; i<=total; i++) {
    const cls = i < s.cycle ? "done" : i === s.cycle ? "cur" : "";
    const rev = (i % ri === 0 || i === total) ? " review" : "";
    cy += '<div class="cyc ' + cls + rev + '" title="第' + i + '循環"></div>';
  }
  document.getElementById("cycles").innerHTML = cy;

  for (const story of ["A","B"]) {
    const list = (d.chapters[story] ?? []).map(c => ({ ...c, _file: story + "/ch" + String(c.n).padStart(2,"0") + ".md" }));
    document.getElementById("tbl"+story).innerHTML = chapterRows(list, d.minHanChars);
  }

  document.getElementById("discuss").textContent = d.discussText ?? "（本循環尚無討論內容）";

  let calls = "<tr><th>時間</th><th>動作</th><th>模型</th><th>結果</th></tr>";
  for (const c of d.recentCalls) {
    const cls = c.outcome === "ok" ? "b-ok" : (c.outcome === "quota" || c.outcome === "error" ? "b-bad" : "b-warn");
    calls += "<tr><td>" + (c.at ? new Date(c.at).toLocaleTimeString() : "–") + "</td><td>"
           + "<a onclick=\\"viewFile('logs/" + esc(c.file) + "')\\">" + esc(c.label ?? "–") + "</a></td><td>"
           + esc(c.model ?? "–") + "</td><td><span class='badge " + cls + "'>" + esc(c.outcome || "–") + "</span></td></tr>";
  }
  if (!d.recentCalls.length) calls += '<tr><td colspan="4" class="muted">尚無呼叫紀錄</td></tr>';
  document.getElementById("calls").innerHTML = calls;
}
tick();
setInterval(tick, 3000);
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === "/api/state") {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(apiState()));
  } else if (url.pathname === "/file") {
    const text = safeFile(url.searchParams.get("path") ?? "");
    if (text === null) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("not found");
    } else {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end(text);
    }
  } else {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(HTML);
  }
});
server.listen(PORT, () => console.log(`儀表板：http://localhost:${PORT}`));
