// PUBLISH 階段：把章節與討論紀錄附加到 Google 文件的對應分頁。
// - 掃描所有已存檔但未發布的項目（含先前失敗的），依序補發
// - 發布失敗不影響本機檔案，警告後繼續流程，下次執行時補發
// - mock 模式：直接標記已發布
import fs from "node:fs";
import { saveState, getChapter, setChapter } from "./state.js";
import { chapterPath, discussPath } from "./paths.js";
import { requireTabs, appendSection } from "./gdocs.js";

function nn(n) {
  return String(n).padStart(2, "0");
}

export async function runPublishPhase(config, state, { mock }) {
  const n = state.cycle;
  if (mock) {
    for (const story of ["A", "B"]) {
      if (getChapter(state, story, n)?.saved) setChapter(state, story, n, { published: true });
    }
    state.discussPublished[nn(n)] = true;
    console.log(`  [發布] （mock）第 ${n} 循環視為已發布`);
  } else if (!config.googleDoc.documentId) {
    console.warn(`  [發布] 尚未設定 Google 文件 ID，略過發布（本機檔案不受影響，之後可補發）`);
  } else {
    try {
      await publishPending(config, state);
    } catch (err) {
      console.warn(`  [發布] 發布失敗：${err.message}`);
      console.warn(`  [發布] 本機檔案不受影響，下次執行時會自動補發`);
    }
  }

  // 審查檢查點：每 reviewInterval 個循環（含最後一個循環）
  if (n % config.reviewInterval === 0 || n === config.totalCycles) {
    state.phase = "REVIEW";
    state.awaitingReview = true;
  } else {
    advanceToNextCycle(state);
  }
  saveState(state);
}

/** 掃描第 1 循環到目前為止所有未發布的章節與討論，依序附加到對應分頁 */
export async function publishPending(config, state) {
  const titles = config.googleDoc.tabTitles;
  const docId = config.googleDoc.documentId;
  const tabIds = await requireTabs(config);

  for (let c = 1; c <= state.cycle; c++) {
    for (const story of ["A", "B"]) {
      const rec = getChapter(state, story, c);
      if (!rec?.saved || rec.published) continue;
      const file = chapterPath(story, c);
      if (!fs.existsSync(file)) continue;
      const body = stripAuthorHeader(fs.readFileSync(file, "utf8"));
      const heading = `第 ${c} 章（作者：${rec.author}）`;
      const tabTitle = story === "A" ? titles.storyA : titles.storyB;
      await appendSection(docId, tabIds[tabTitle], heading, body);
      setChapter(state, story, c, { published: true });
      saveState(state);
      console.log(`  [發布] 故事 ${story} 第 ${c} 章 → 分頁「${tabTitle}」`);
    }
    // 討論紀錄（本循環進到 PUBLISH 時討論必定已完成）
    if (fs.existsSync(discussPath(c)) && !state.discussPublished[nn(c)]) {
      const text = fs.readFileSync(discussPath(c), "utf8");
      await appendSection(docId, tabIds[titles.discussion], `第 ${c} 循環討論`, text);
      state.discussPublished[nn(c)] = true;
      saveState(state);
      console.log(`  [發布] 第 ${c} 循環討論 → 分頁「${titles.discussion}」`);
    }
  }
}

/** 去掉章節檔開頭的「> 作者：…」標頭（發布時標題列已含作者） */
function stripAuthorHeader(text) {
  return text.replace(/^> 作者：[^\n]*\n+/, "");
}

/** 進入下一個循環：重設討論子狀態 */
export function advanceToNextCycle(state) {
  state.cycle += 1;
  state.phase = "DISCUSS";
  state.discussion = { firstSpeaker: null, messagesDone: 0, lastStatus: {} };
}
