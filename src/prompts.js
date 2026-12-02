// 任務說明檔（tasks/）的內容模板與模型輸出的解析。
// 兩個模型使用完全相同的模板，只代入不同的名字，維持條件對稱。
import fs from "node:fs";
import path from "node:path";
import { DIRS } from "./paths.js";

export function otherModel(model) {
  return model === "gpt" ? "gemini" : "gpt";
}

/** 列出 feedback/ 下所有回饋檔（相對路徑），給 prompt 用 */
export function listFeedbackFiles() {
  if (!fs.existsSync(DIRS.feedback)) return [];
  return fs
    .readdirSync(DIRS.feedback)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => `feedback/${f}`);
}

/** 列出 refs/ 下所有參考資料檔（相對路徑）。
 *  模型的唯讀限制可能擋掉列目錄工具，所以任務檔必須給出確切檔名。 */
export function listRefFiles() {
  if (!fs.existsSync(DIRS.refs)) return [];
  return fs
    .readdirSync(DIRS.refs)
    .filter((f) => !f.startsWith("."))
    .sort()
    .map((f) => `refs/${f}`);
}

const COMMON_RULES = (model, config) => {
  const refs = listRefFiles();
  const refsLine = refs.length > 0 ? refs.join("、") : "（目前沒有參考資料檔）";
  return `你是「${model}」，正在與另一個模型「${otherModel(model)}」合作創作兩篇小說（故事 A 與故事 B），每篇共 ${config.totalCycles} 章，每章交換作者接龍。你們的所有協調都透過這些討論進行，使用者不會介入創作決定。

專案根目錄下可閱讀的檔案（你的環境可能無法列目錄，請直接用下列確切路徑讀取）：
- 參考資料（主題、素材）：${refsLine}
- A/bible.md、B/bible.md：兩篇故事的設定檔（存在時請讀）
- A/chNN.md、B/chNN.md：已完成的章節
- discuss/cNN.md：各循環的討論紀錄
- feedback/：使用者的審查回饋（存在時另行列出）

你沒有寫入權限；你的回覆由協調腳本代為存檔。`;
};

/**
 * 討論階段的任務檔內容。
 * @param {object} p
 * @param {string} p.model 發言者
 * @param {number} p.cycle 循環編號
 * @param {number} p.round 輪次（1 起算）
 * @param {boolean} p.isFirstMessage 是否為本循環第一則發言
 * @param {object} p.config
 * @param {boolean} p.alignment 本循環是否需要對齊剩餘劇情
 * @param {string|null} p.mustAddressFeedback 需要回應的回饋檔路徑（無則 null）
 * @param {object|null} p.assignment 目前分配
 * @param {string} p.discussFileRel 本循環討論檔相對路徑
 */
export function discussTaskContent(p) {
  const { model, cycle, round, isFirstMessage, config, alignment, mustAddressFeedback, assignment, discussFileRel } = p;
  const lines = [];
  lines.push(`# 任務：第 ${cycle} 循環討論（第 ${round} 輪，共最多 ${config.discussion.maxRounds} 輪）`);
  lines.push("");
  lines.push(COMMON_RULES(model, config));
  lines.push("");
  lines.push(`## 本循環的討論紀錄`);
  if (isFirstMessage) {
    lines.push(`你是本循環第一位發言者，\`${discussFileRel}\` 尚無對方發言。`);
  } else {
    lines.push(`請先閱讀 \`${discussFileRel}\`，裡面有本循環到目前為止的發言。`);
  }
  lines.push("");
  lines.push(`## 這一輪要做的事`);
  if (cycle === 1) {
    lines.push(`這是第 1 循環，兩篇故事都還沒開始。請與對方討論並決定：誰寫故事 A 的開頭（第 1 章）、誰寫故事 B 的開頭。一人負責一篇的開頭，不能兩篇都由同一人開頭。`);
    lines.push(`討論依據：請先閱讀上面列出的參考資料檔，說明你對兩篇故事的構想（題材、基調、方向），並據此協商分配。`);
    lines.push(`達成共識時，你的發言中必須包含獨立的一行，格式完全如下（二選一）：`);
    lines.push("```");
    lines.push(`分配：A=gpt, B=gemini`);
    lines.push(`分配：A=gemini, B=gpt`);
    lines.push("```");
  } else {
    const prevCycle = cycle - 1;
    lines.push(`上一循環（第 ${prevCycle} 章）剛完成。目前分配：故事 A 的奇數章由 ${assignment.A} 撰寫，故事 B 的奇數章由 ${assignment.B} 撰寫，偶數章互換。`);
    lines.push(`請閱讀對方剛寫完的那一章，然後在發言中：`);
    lines.push(`1. 說明你剛寫完的那一章：你的意圖、埋下的伏筆、希望對方接下去的方向。`);
    lines.push(`2. 回應對方的說明（若對方已發言）：對他埋的伏筆與期望方向，你打算如何接。`);
  }
  if (alignment) {
    lines.push("");
    lines.push(`### 額外要求：劇情對齊`);
    lines.push(`本循環必須與對方對齊兩篇故事剩餘章節的劇情安排（到第 ${config.totalCycles} 章收尾為止），確保結局能完整收束。請提出或回應具體的章節規劃。`);
  }
  if (mustAddressFeedback) {
    lines.push("");
    lines.push(`### 額外要求：回應使用者回饋`);
    lines.push(`使用者剛完成審查，回饋在 \`${mustAddressFeedback}\`。請閱讀並在發言中具體說明你打算如何在後續章節落實。`);
  }
  const allFeedback = listFeedbackFiles();
  if (allFeedback.length > 0) {
    lines.push("");
    lines.push(`歷來的使用者回饋：${allFeedback.join("、")}（持續有效，寫作與討論都應遵循）。`);
  }
  lines.push("");
  lines.push(`## 輸出格式`);
  lines.push(`直接輸出你的發言內容（純文字，可用 markdown），不要加任何開場白、說明或程式碼框。`);
  lines.push(`最後一行必須是狀態標記，獨立一行，二選一：`);
  lines.push("```");
  lines.push(`狀態：繼續`);
  lines.push(`狀態：完成`);
  lines.push("```");
  lines.push(`「完成」表示你認為本循環的討論可以結束；雙方都標記完成就提前結束。討論最多 ${config.discussion.maxRounds} 輪。`);
  return lines.join("\n");
}

/**
 * 寫作階段的任務檔內容。
 */
export function writeTaskContent({ model, story, n, config, discussFileRel }) {
  const lines = [];
  lines.push(`# 任務：撰寫故事 ${story} 第 ${n} 章`);
  lines.push("");
  lines.push(COMMON_RULES(model, config));
  lines.push("");
  lines.push(`現在是第 ${n} 章，全書共 ${config.totalCycles} 章。這一章由你（${model}）撰寫。`);
  if (n === config.totalCycles) {
    lines.push(`這是最後一章，必須收束主線與所有重要伏筆。`);
  }
  lines.push("");
  lines.push(`## 寫作前請先閱讀`);
  lines.push(`- ${story}/bible.md：本故事的設定檔（存在時）`);
  const prev = [];
  for (let i = 1; i < n; i++) prev.push(`${story}/ch${String(i).padStart(2, "0")}.md`);
  if (prev.length > 0) {
    lines.push(`- 前面所有章節：${prev.join("、")}`);
  } else {
    lines.push(`- 這是第 1 章，沒有前文；請以 refs/ 的參考資料與討論結果為依據開篇。`);
  }
  lines.push(`- 本循環的討論：${discussFileRel}`);
  const refs = listRefFiles();
  if (refs.length > 0) lines.push(`- 參考資料：${refs.join("、")}`);
  const allFeedback = listFeedbackFiles();
  if (allFeedback.length > 0) lines.push(`- 使用者回饋：${allFeedback.join("、")}（必須遵循）`);
  lines.push("");
  lines.push(`## 要求`);
  lines.push(`- 正文 ${config.chapter.minHanChars}～${config.chapter.maxHanChars ?? config.chapter.targetHanChars} 個漢字（只計漢字，不含標點、空白與英數），建議寫到 ${config.chapter.targetHanChars} 字左右，請勿超過 ${config.chapter.maxHanChars ?? config.chapter.targetHanChars} 字太多`);
  lines.push(`- 延續前文設定與本循環討論達成的方向`);
  lines.push(`- 章節第一行是標題（格式：# 第${n}章 標題）`);
  lines.push("");
  lines.push(outputFormatSection(n));
  return lines.join("\n");
}

/**
 * 字數不足時的擴寫任務檔內容。原稿直接內嵌，不必再讀檔。
 */
export function expandTaskContent({ model, story, n, config, actualCount, draft, bibleNotes }) {
  const lines = [];
  lines.push(`# 任務：擴寫故事 ${story} 第 ${n} 章`);
  lines.push("");
  lines.push(`你是「${model}」。你剛才為故事 ${story} 寫的第 ${n} 章只有 ${actualCount} 個漢字（只計漢字，不含標點、空白與英數），未達最低要求 ${config.chapter.minHanChars} 字。`);
  lines.push(`請擴寫到至少 ${config.chapter.targetHanChars} 個漢字：深化場景、對話與人物心理，不要改變既有情節走向與結尾。`);
  lines.push(`必要時可閱讀 ${story}/bible.md 與前面章節確認設定。`);
  lines.push("");
  lines.push(`## 原稿`);
  lines.push("");
  lines.push(draft);
  lines.push("");
  lines.push(`## 原稿附帶的設定更新（請一併修訂後重新完整輸出）`);
  lines.push("");
  lines.push(bibleNotes);
  lines.push("");
  lines.push(outputFormatSection(n));
  return lines.join("\n");
}

function outputFormatSection(n) {
  return [
    `## 輸出格式（務必完全依照；分隔標記各自獨立一行，前後不要加任何其他說明文字）`,
    "```",
    `===章節===`,
    `# 第${n}章 （標題）`,
    `（正文）`,
    `===設定更新===`,
    `（本章新增的角色、已確立的事實、新埋或已回收的伏筆，條列式）`,
    "```",
  ].join("\n");
}

/** 寫入任務檔並回傳絕對路徑 */
export function writeTaskFile(name, content) {
  const file = path.join(DIRS.tasks, name);
  fs.writeFileSync(file, content, "utf8");
  return file;
}

// ---------- 輸出解析 ----------

/** 解析討論發言的狀態標記；找不到時回傳 null（視為「繼續」並記 log） */
export function parseStatus(text) {
  const matches = [...text.matchAll(/狀態：\s*(繼續|完成)/g)];
  return matches.length > 0 ? matches[matches.length - 1][1] : null;
}

/** 解析第 1 循環的分配結果；取最後一次出現的宣告 */
export function parseAllocation(text) {
  const matches = [...text.matchAll(/分配：\s*A\s*=\s*(gpt|gemini)\s*[,，]\s*B\s*=\s*(gpt|gemini)/g)];
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1];
  if (last[1] === last[2]) return null; // 同一人寫兩篇開頭，無效
  return { A: last[1], B: last[2] };
}

/** 解析章節輸出的分隔標記；缺標記時回傳 null（格式錯誤） */
export function parseChapterOutput(text) {
  const m = text.match(/===章節===\s*([\s\S]*?)\s*===設定更新===\s*([\s\S]*?)\s*$/);
  if (!m) return null;
  // 設定更新之後若還有其他 === 開頭的雜訊行，切掉
  let bible = m[2];
  const trailing = bible.indexOf("\n===");
  if (trailing !== -1) bible = bible.slice(0, trailing);
  const chapter = m[1].trim();
  const bibleNotes = bible.trim();
  if (!chapter) return null;
  return { chapter, bibleNotes };
}
