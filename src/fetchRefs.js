// fetch-refs：把 config.refDocLinks 裡的 Google 文件匯出成 refs/ 下的 md 檔。
import fs from "node:fs";
import path from "node:path";
import { DIRS } from "./paths.js";
import { getGoogleClients } from "./gauth.js";

/** 從 Google 文件連結或純 ID 取出文件 ID */
function extractDocId(link) {
  const m = link.match(/\/d\/([a-zA-Z0-9_-]{20,})/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(link.trim())) return link.trim();
  throw new Error(`無法從連結解析文件 ID：${link}`);
}

function safeFilename(name) {
  return name.replace(/[\\/:*?"<>|]/g, "_").trim() || "untitled";
}

export async function fetchRefs(config) {
  const links = config.refDocLinks ?? [];
  if (links.length === 0) {
    console.log("config.json 的 refDocLinks 是空的。請把 Google 文件連結加入後再執行。");
    return;
  }
  const { drive } = await getGoogleClients();
  for (const link of links) {
    const fileId = extractDocId(link);
    const meta = await drive.files.get({ fileId, fields: "name,mimeType" });
    if (meta.data.mimeType !== "application/vnd.google-apps.document") {
      console.warn(`略過（不是 Google 文件）：${meta.data.name}（${meta.data.mimeType}）`);
      continue;
    }
    let content;
    try {
      const res = await drive.files.export({ fileId, mimeType: "text/markdown" }, { responseType: "text" });
      content = res.data;
    } catch {
      // 舊環境可能不支援 markdown 匯出，退回純文字
      const res = await drive.files.export({ fileId, mimeType: "text/plain" }, { responseType: "text" });
      content = res.data;
    }
    const file = path.join(DIRS.refs, `${safeFilename(meta.data.name)}.md`);
    fs.writeFileSync(file, content, "utf8");
    console.log(`已匯出：${meta.data.name} → refs/${path.basename(file)}`);
  }
  console.log(`完成，共處理 ${links.length} 個連結。`);
}
