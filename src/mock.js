// mock 模式的假回覆：不呼叫真正的 CLI，用來測試整個狀態機流程。

/** 討論發言的假回覆：第 1 輪標「繼續」、第 2 輪標「完成」，第 1 循環在第 2 輪給出分配 */
export function mockDiscussResponse({ model, cycle, round }) {
  const lines = [];
  lines.push(`（mock）我是 ${model}，這是第 ${cycle} 循環第 ${round} 輪的發言。`);
  if (cycle === 1) {
    if (round === 1) {
      lines.push(`我提議由 gpt 寫故事 A 的開頭、gemini 寫故事 B 的開頭。`);
    } else {
      lines.push(`同意前述安排。`);
      lines.push(`分配：A=gpt, B=gemini`);
    }
  } else {
    lines.push(`我剛寫完的章節埋了一個伏筆（mock），希望對方接續發展。對方上一章的方向我會延續。`);
  }
  lines.push(`狀態：${round >= 2 ? "完成" : "繼續"}`);
  return lines.join("\n");
}

// 每句約 34 個漢字
const SENTENCE = "這是用來測試流程的模擬章節文字，情節在此處持續推進，人物的心境也隨之轉變，故事的脈絡逐漸清晰。";

/**
 * 章節的假回覆。
 * 特例：故事 B 第 2 章的第一次輸出故意過短，用來測試字數驗證的擴寫路徑。
 */
export function mockChapterResponse({ model, story, n, expandAttempt = 0 }) {
  const short = story === "B" && n === 2 && expandAttempt === 0;
  const reps = short ? 8 : 90; // 約 300 字 vs 約 3800 字
  const body = Array.from({ length: reps }, () => SENTENCE).join("\n");
  return [
    `===章節===`,
    `# 第${n}章 模擬章節（${model} 撰寫${expandAttempt > 0 ? `，擴寫第 ${expandAttempt} 次` : ""}）`,
    ``,
    body,
    `===設定更新===`,
    `- （mock）第 ${n} 章新增角色一名`,
    `- （mock）確立事實：測試流程運作正常`,
  ].join("\n");
}
