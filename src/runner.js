// 主迴圈：依狀態機推進，任何時候中斷都能從 state.json 接續。
import fs from "node:fs";
import { loadState, saveState } from "./state.js";
import { runDiscussPhase } from "./discuss.js";
import { runWritePhase, runValidatePhase } from "./write.js";
import { runPublishPhase, advanceToNextCycle } from "./publish.js";
import { QuotaError, InvokeError } from "./invoke.js";
import { feedbackPath } from "./paths.js";

function nn(n) {
  return String(n).padStart(2, "0");
}

function printReviewMessage(state, config) {
  const n = state.cycle;
  const isFinal = n >= config.totalCycles;
  console.log("");
  console.log("==========================================================");
  if (isFinal) {
    console.log(`第 ${n} 循環（最後一個循環）已發布，進入最終檢視。`);
    console.log(`請檢視成果；如有最後的回饋請寫在 Google 文件「審查回饋」分頁，`);
    console.log(`然後執行：node src/cli.js resume（將結束整個流程）`);
  } else {
    console.log(`已完成第 ${n} 循環，到達審查檢查點，流程暫停。`);
    console.log(`請在 Google 文件的「審查回饋」分頁寫下回饋（留空也可以），`);
    console.log(`然後執行：node src/cli.js resume 繼續下一個循環`);
  }
  console.log("==========================================================");
}

/** run：從目前狀態開始，直到審查檢查點、錯誤、--until 或全部完成 */
export async function runLoop(config, { mock = false, until = null } = {}) {
  const state = loadState();
  if (state.finished) {
    console.log("流程已全部完成，沒有要執行的工作。");
    return;
  }
  if (state.awaitingReview) {
    printReviewMessage(state, config);
    return;
  }
  if (mock) console.log("（mock 模式：不呼叫真正的 CLI）");

  try {
    while (true) {
      if (until && state.cycle > until) {
        console.log(`已達 --until ${until}，停止。目前在第 ${state.cycle} 循環 ${state.phase}。`);
        return;
      }
      console.log(`\n=== 第 ${state.cycle} / ${config.totalCycles} 循環｜階段：${state.phase} ===`);
      switch (state.phase) {
        case "DISCUSS":
          await runDiscussPhase(config, state, { mock });
          break;
        case "WRITE":
          await runWritePhase(config, state, { mock });
          break;
        case "VALIDATE":
          runValidatePhase(config, state);
          break;
        case "PUBLISH":
          await runPublishPhase(config, state, { mock });
          if (state.awaitingReview) {
            printReviewMessage(state, config);
            return;
          }
          break;
        default:
          throw new Error(`未知的階段：${state.phase}`);
      }
    }
  } catch (err) {
    if (err instanceof QuotaError) {
      saveState(state);
      console.error("");
      console.error("──────────────────────────────────────────");
      console.error(`額度用盡，流程已保存進度並暫停：`);
      console.error(err.message);
      console.error(`稍後重新執行 node src/cli.js run 即可從目前位置接續。`);
      console.error("──────────────────────────────────────────");
      process.exitCode = 0;
      return;
    }
    if (err instanceof InvokeError) {
      saveState(state);
      console.error(`\n呼叫失敗，進度已保存：${err.message}`);
      console.error(`排除問題後重新執行 node src/cli.js run 可從目前位置接續。`);
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}

/** resume：讀取審查回饋、解除等待，然後繼續 run */
export async function resume(config, { mock = false, until = null } = {}) {
  const state = loadState();
  if (!state.awaitingReview) {
    console.log("目前不在等待審查的狀態，直接執行 run 即可。");
    return;
  }
  const n = state.cycle;
  const fbFile = feedbackPath(n);

  if (fs.existsSync(fbFile)) {
    console.log(`已有本機回饋快照，直接使用：feedback/review_${nn(n)}.md`);
  } else if (config.googleDoc.documentId && !mock) {
    // 從 Google 文件「審查回饋」分頁讀取
    let text;
    try {
      const { requireTabs, readTabText } = await import("./gdocs.js");
      const tabIds = await requireTabs(config);
      text = (await readTabText(config.googleDoc.documentId, tabIds[config.googleDoc.tabTitles.review])).trim();
    } catch (err) {
      console.error(`讀取「審查回饋」分頁失敗：${err.message}`);
      console.error(`流程維持等待審查狀態，排除問題後重新執行 resume。`);
      process.exitCode = 1;
      return;
    }
    if (text) {
      fs.writeFileSync(fbFile, `# 第 ${n} 循環審查回饋\n\n${text}\n`, "utf8");
      console.log(`已讀取審查回饋（${text.length} 字元）→ feedback/review_${nn(n)}.md`);
      console.log(`提醒：「審查回饋」分頁不會自動清空；下次審查前請自行清掉舊內容，避免重複讀入。`);
    } else {
      fs.writeFileSync(fbFile, `# 第 ${n} 循環審查回饋\n\n（沒有回饋）\n`, "utf8");
      console.log(`「審查回饋」分頁是空的，視為沒有回饋。`);
    }
  } else {
    fs.writeFileSync(fbFile, `# 第 ${n} 循環審查回饋\n\n（沒有回饋）\n`, "utf8");
    console.log(`未設定 Google 文件，建立空回饋快照：feedback/review_${nn(n)}.md`);
  }

  state.lastReviewCycle = n;
  state.awaitingReview = false;

  if (n >= config.totalCycles) {
    state.finished = true;
    state.phase = "DONE";
    saveState(state);
    console.log(`\n全部 ${config.totalCycles} 個循環完成，流程結束。`);
    return;
  }
  advanceToNextCycle(state);
  saveState(state);
  console.log(`審查完成，從第 ${state.cycle} 循環繼續。`);
  await runLoop(config, { mock, until });
}
