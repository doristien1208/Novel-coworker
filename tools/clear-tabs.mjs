// 清空接龍文件分頁的內容（保留分頁本身）。
// 用法：
//   node tools/clear-tabs.mjs 故事A 故事B 討論紀錄   （清指定分頁）
//   node tools/clear-tabs.mjs --review              （只清「審查回饋」）
// 沒有參數時不做任何事，避免誤刪。
import { loadConfig } from "../src/config.js";
import { getGoogleClients } from "../src/gauth.js";

const config = loadConfig();
const args = process.argv.slice(2);
const titles = args.includes("--review")
  ? [config.googleDoc.tabTitles.review]
  : args;

if (titles.length === 0) {
  console.log("未指定分頁，未做任何變更。用法：node tools/clear-tabs.mjs <分頁名稱...> 或 --review");
  process.exit(0);
}

const { docs } = await getGoogleClients();
const docId = config.googleDoc.documentId;
const res = await docs.documents.get({ documentId: docId, includeTabsContent: true });

function flatten(tabs, out = []) {
  for (const t of tabs ?? []) {
    out.push(t);
    flatten(t.childTabs, out);
  }
  return out;
}
const all = flatten(res.data.tabs);

for (const title of titles) {
  const tab = all.find((t) => t.tabProperties.title === title);
  if (!tab) {
    console.warn(`找不到分頁：${title}，略過`);
    continue;
  }
  const content = tab.documentTab.body.content;
  const endIndex = content[content.length - 1].endIndex;
  if (endIndex <= 2) {
    console.log(`分頁「${title}」已是空的`);
    continue;
  }
  await docs.documents.batchUpdate({
    documentId: docId,
    requestBody: {
      requests: [
        {
          deleteContentRange: {
            range: { tabId: tab.tabProperties.tabId, startIndex: 1, endIndex: endIndex - 1 },
          },
        },
      ],
    },
  });
  console.log(`已清空分頁「${title}」（原 ${endIndex} index）`);
}
console.log("完成。");
