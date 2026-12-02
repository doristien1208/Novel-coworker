// Google Docs 操作：分頁查找、附加寫入、讀取分頁文字。
// 所有寫入請求都帶 tabId，否則會寫進第一個分頁。
import { getGoogleClients } from "./gauth.js";

let cachedClients = null;
async function clients() {
  if (!cachedClients) cachedClients = await getGoogleClients();
  return cachedClients;
}

/** 讀取整份文件（含分頁內容） */
async function getDocument(documentId) {
  const { docs } = await clients();
  const res = await docs.documents.get({ documentId, includeTabsContent: true });
  return res.data;
}

/** 攤平文件的分頁樹（分頁可能有子分頁） */
function flattenTabs(tabs, out = []) {
  for (const tab of tabs ?? []) {
    out.push(tab);
    flattenTabs(tab.childTabs, out);
  }
  return out;
}

/**
 * 以分頁標題建立 title → tab 物件的對照。
 * @returns {Map<string, object>}
 */
export async function getTabsByTitle(documentId) {
  const doc = await getDocument(documentId);
  const map = new Map();
  for (const tab of flattenTabs(doc.tabs)) {
    map.set(tab.tabProperties.title, tab);
  }
  return map;
}

/** 驗證 config 要求的四個分頁都存在；回傳 title → tabId 對照 */
export async function requireTabs(config) {
  const titles = Object.values(config.googleDoc.tabTitles);
  const byTitle = await getTabsByTitle(config.googleDoc.documentId);
  const missing = titles.filter((t) => !byTitle.has(t));
  if (missing.length > 0) {
    throw new Error(
      `Google 文件缺少分頁：${missing.join("、")}。` +
      `請確認文件（ID: ${config.googleDoc.documentId}）有這些分頁，名稱需完全一致。`
    );
  }
  const ids = {};
  for (const t of titles) ids[t] = byTitle.get(t).tabProperties.tabId;
  return ids;
}

/** 取分頁 body 的結尾 index（最後一個元素的 endIndex） */
function tabEndIndex(tab) {
  const content = tab.documentTab.body.content;
  return content[content.length - 1].endIndex;
}

/**
 * 在分頁尾端附加一個段落區塊：標題（HEADING_2）＋正文（NORMAL_TEXT）。
 */
export async function appendSection(documentId, tabId, heading, body) {
  const { docs } = await clients();
  // 重新讀取該分頁目前的結尾位置
  const doc = await getDocument(documentId);
  const tab = flattenTabs(doc.tabs).find((t) => t.tabProperties.tabId === tabId);
  if (!tab) throw new Error(`找不到 tabId：${tabId}`);
  const insertAt = tabEndIndex(tab) - 1; // 結尾換行符之前

  const headingText = heading.replaceAll(/\r?\n/g, " ") + "\n";
  let bodyText = body.replaceAll("\r\n", "\n");
  if (!bodyText.endsWith("\n")) bodyText += "\n";

  const requests = [
    {
      insertText: {
        location: { tabId, index: insertAt },
        text: headingText + bodyText,
      },
    },
    {
      updateParagraphStyle: {
        range: { tabId, startIndex: insertAt, endIndex: insertAt + headingText.length },
        paragraphStyle: { namedStyleType: "HEADING_2" },
        fields: "namedStyleType",
      },
    },
    {
      updateParagraphStyle: {
        range: {
          tabId,
          startIndex: insertAt + headingText.length,
          endIndex: insertAt + headingText.length + bodyText.length,
        },
        paragraphStyle: { namedStyleType: "NORMAL_TEXT" },
        fields: "namedStyleType",
      },
    },
  ];
  await docs.documents.batchUpdate({ documentId, requestBody: { requests } });
}

/** 讀取一個分頁的純文字內容 */
export async function readTabText(documentId, tabId) {
  const doc = await getDocument(documentId);
  const tab = flattenTabs(doc.tabs).find((t) => t.tabProperties.tabId === tabId);
  if (!tab) throw new Error(`找不到 tabId：${tabId}`);
  return extractText(tab.documentTab.body.content);
}

/** 從 structural elements 取出純文字（段落與表格） */
function extractText(content, out = []) {
  for (const el of content ?? []) {
    if (el.paragraph) {
      for (const pe of el.paragraph.elements ?? []) {
        if (pe.textRun?.content) out.push(pe.textRun.content);
      }
    } else if (el.table) {
      for (const row of el.table.tableRows ?? []) {
        for (const cell of row.tableCells ?? []) {
          extractText(cell.content, out);
        }
      }
    }
  }
  return out.join("");
}
