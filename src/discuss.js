// DISCUSS 階段：輪流呼叫兩個模型發言，附加到 discuss/cNN.md。
import fs from "node:fs";
import path from "node:path";
import { ROOT, discussPath } from "./paths.js";
import { saveState } from "./state.js";
import { invokeModel } from "./invoke.js";
import { discussTaskContent, writeTaskFile, parseStatus, parseAllocation, otherModel } from "./prompts.js";
import { mockDiscussResponse } from "./mock.js";
import { feedbackPath } from "./paths.js";

function appendDiscuss(cycle, text) {
  fs.appendFileSync(discussPath(cycle), text, "utf8");
}

function nn(n) {
  return String(n).padStart(2, "0");
}

export async function runDiscussPhase(config, state, { mock }) {
  const n = state.cycle;
  const discussFileRel = path.relative(ROOT, discussPath(n)).replaceAll("\\", "/");

  // 決定本循環先發言者：第 1 循環隨機並記錄，之後逐循環交替
  if (!state.discussion.firstSpeaker) {
    if (n === 1) {
      state.firstSpeakerCycle1 = Math.random() < 0.5 ? "gpt" : "gemini";
      state.discussion.firstSpeaker = state.firstSpeakerCycle1;
      fs.writeFileSync(
        discussPath(1),
        `# 第 1 循環討論\n\n> 先發言者由腳本隨機決定：${state.firstSpeakerCycle1}\n`,
        "utf8"
      );
    } else {
      state.discussion.firstSpeaker = n % 2 === 1 ? state.firstSpeakerCycle1 : otherModel(state.firstSpeakerCycle1);
      if (!fs.existsSync(discussPath(n))) {
        fs.writeFileSync(discussPath(n), `# 第 ${n} 循環討論\n\n> 本循環先發言者：${state.discussion.firstSpeaker}\n`, "utf8");
      }
    }
    saveState(state);
  }

  const order = [state.discussion.firstSpeaker, otherModel(state.discussion.firstSpeaker)];
  const maxMessages = config.discussion.maxRounds * 2;
  const alignment = config.alignmentCycles.includes(n);
  // 剛結束審查的下一個循環，必須回應該次回饋
  const mustAddressFeedback =
    state.lastReviewCycle > 0 && n === state.lastReviewCycle + 1 && fs.existsSync(feedbackPath(state.lastReviewCycle))
      ? `feedback/review_${nn(state.lastReviewCycle)}.md`
      : null;

  while (state.discussion.messagesDone < maxMessages) {
    // 雙方都已標記完成（且都至少發言過一次）→ 提前結束
    if (
      state.discussion.messagesDone >= 2 &&
      state.discussion.lastStatus.gpt === "完成" &&
      state.discussion.lastStatus.gemini === "完成"
    ) {
      break;
    }
    const idx = state.discussion.messagesDone;
    const speaker = order[idx % 2];
    const round = Math.floor(idx / 2) + 1;

    const taskFile = writeTaskFile(
      `c${nn(n)}_discuss_r${round}_${speaker}.md`,
      discussTaskContent({
        model: speaker,
        cycle: n,
        round,
        isFirstMessage: idx === 0,
        config,
        alignment,
        mustAddressFeedback,
        assignment: state.assignment,
        discussFileRel,
      })
    );

    console.log(`  [討論] 第 ${n} 循環 第 ${round} 輪：${speaker} 發言中…`);
    const response = await invokeModel({
      model: speaker,
      taskFilePath: taskFile,
      phase: "discuss",
      label: `c${nn(n)}-discuss-r${round}`,
      config,
      mock,
      mockResponse: mock ? mockDiscussResponse({ model: speaker, cycle: n, round }) : "",
    });

    let status = parseStatus(response);
    if (!status) {
      console.warn(`  [討論] ${speaker} 的發言缺少狀態標記，視為「繼續」`);
      status = "繼續";
    }

    appendDiscuss(n, `\n## 第 ${round} 輪｜${speaker}\n\n${response}\n`);
    state.discussion.messagesDone = idx + 1;
    state.discussion.lastStatus[speaker] = status;
    saveState(state);
  }

  // 第 1 循環：確定分配
  if (n === 1 && !state.assignment) {
    const record = fs.readFileSync(discussPath(1), "utf8");
    let allocation = parseAllocation(record);
    if (allocation) {
      console.log(`  [討論] 分配結果：A=${allocation.A}, B=${allocation.B}`);
    } else {
      const a = Math.random() < 0.5 ? "gpt" : "gemini";
      allocation = { A: a, B: otherModel(a) };
      appendDiscuss(1, `\n> 兩輪討論結束仍無一致的分配結果，由腳本隨機分配：A=${allocation.A}, B=${allocation.B}\n`);
      console.log(`  [討論] 無一致分配結果，腳本隨機分配：A=${allocation.A}, B=${allocation.B}`);
    }
    state.assignment = allocation;
  }

  state.phase = "WRITE";
  saveState(state);
  console.log(`  [討論] 第 ${n} 循環討論完成（共 ${state.discussion.messagesDone} 則發言）`);
}
