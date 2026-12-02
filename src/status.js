import fs from "node:fs";
import { chapterPath } from "./paths.js";
import { getChapter, authorOf } from "./state.js";
import { countHanChars } from "./hanCount.js";

/** 印出目前循環、階段、分配、各章字數與發布狀態 */
export function printStatus(config, state) {
  const lines = [];
  lines.push("=== 雙模型故事接龍：目前狀態 ===");
  lines.push("");

  if (state.finished) {
    lines.push(`流程已全部完成（共 ${config.totalCycles} 個循環）。`);
  } else if (state.awaitingReview) {
    lines.push(`等待審查中：第 ${state.cycle} 循環已發布，請在 Google 文件「審查回饋」分頁留言後執行 resume。`);
  } else {
    lines.push(`目前循環：第 ${state.cycle} / ${config.totalCycles} 循環`);
    lines.push(`目前階段：${state.phase}`);
  }

  if (state.assignment) {
    lines.push(`故事分配：A 的奇數章由 ${state.assignment.A} 撰寫，B 的奇數章由 ${state.assignment.B} 撰寫`);
  } else {
    lines.push("故事分配：尚未決定（第 1 循環討論後確定）");
  }

  if (state.phase === "DISCUSS" && !state.finished && !state.awaitingReview) {
    const d = state.discussion;
    lines.push(`討論進度：已 ${d.messagesDone} 則發言` + (d.firstSpeaker ? `（本循環先發言：${d.firstSpeaker}）` : ""));
  }

  for (const story of ["A", "B"]) {
    const rows = [];
    for (let n = 1; n <= config.totalCycles; n++) {
      const rec = getChapter(state, story, n);
      const file = chapterPath(story, n);
      const fileExists = fs.existsSync(file);
      if (!rec && !fileExists) continue;

      // 字數：優先用 state 裡驗證過的紀錄，沒有就現場計算檔案內容
      let hanChars = rec?.hanChars;
      if (hanChars == null && fileExists) {
        hanChars = countHanChars(fs.readFileSync(file, "utf8"));
      }
      const author = rec?.author ?? authorOf(state.assignment, story, n) ?? "?";
      const flags = [];
      if (rec?.underMin) flags.push("字數不足");
      if (!fileExists && rec?.saved) flags.push("檔案遺失");
      const published = rec?.published ? "已發布" : "未發布";
      rows.push(
        `  第 ${String(n).padStart(2, "0")} 章  作者：${author.padEnd(6)}  字數：${String(hanChars ?? "—").padStart(5)}  ${published}` +
        (flags.length ? `  ⚠ ${flags.join("、")}` : "")
      );
    }
    lines.push("");
    lines.push(`故事 ${story}：` + (rows.length ? "" : "尚無章節"));
    lines.push(...rows);
  }

  console.log(lines.join("\n"));
}
