// WRITE 階段：兩個模型平行各寫一章，含格式檢查與字數擴寫；
// VALIDATE 階段：對已存檔的章節做最終覆核並記錄結果。
import fs from "node:fs";
import path from "node:path";
import { ROOT, chapterPath, biblePath, discussPath } from "./paths.js";
import { saveState, getChapter, setChapter, authorOf } from "./state.js";
import { invokeModel } from "./invoke.js";
import { writeTaskContent, expandTaskContent, writeTaskFile, parseChapterOutput } from "./prompts.js";
import { mockChapterResponse } from "./mock.js";
import { countHanChars } from "./hanCount.js";

function nn(n) {
  return String(n).padStart(2, "0");
}

export async function runWritePhase(config, state, { mock }) {
  const n = state.cycle;
  console.log(`  [寫作] 第 ${n} 循環：兩篇章節平行撰寫…`);
  await Promise.all(["A", "B"].map((story) => writeOneChapter(config, state, story, n, { mock })));
  state.phase = "VALIDATE";
  saveState(state);
}

async function writeOneChapter(config, state, story, n, { mock }) {
  if (getChapter(state, story, n)?.saved) {
    console.log(`  [寫作] 故事 ${story} 第 ${n} 章已存檔，略過`);
    return;
  }
  const author = authorOf(state.assignment, story, n);
  const discussFileRel = path.relative(ROOT, discussPath(n)).replaceAll("\\", "/");

  // 初稿（格式錯誤時重試一次）
  let parsed = null;
  for (let formatAttempt = 0; formatAttempt <= 1; formatAttempt++) {
    const taskFile = writeTaskFile(
      `c${nn(n)}_write_${story}_${author}${formatAttempt > 0 ? "_fmt-retry" : ""}.md`,
      writeTaskContent({ model: author, story, n, config, discussFileRel })
    );
    const response = await invokeModel({
      model: author,
      taskFilePath: taskFile,
      phase: "write",
      label: `c${nn(n)}-write-${story}${formatAttempt > 0 ? "-fmt-retry" : ""}`,
      config,
      mock,
      mockResponse: mock ? mockChapterResponse({ model: author, story, n }) : "",
    });
    parsed = parseChapterOutput(response);
    if (parsed) break;
    console.warn(`  [寫作] 故事 ${story} 第 ${n} 章輸出缺少分隔標記（${author}），格式重試…`);
  }
  if (!parsed) {
    throw new Error(`故事 ${story} 第 ${n} 章：${author} 的輸出缺少分隔標記，格式重試後仍失敗。請檢查 logs/ 後重新執行。`);
  }

  // 字數驗證與擴寫（最多兩次）
  let hanChars = countHanChars(parsed.chapter);
  const maxExpands = 2;
  for (let expandAttempt = 1; hanChars < config.chapter.minHanChars && expandAttempt <= maxExpands; expandAttempt++) {
    console.log(`  [驗證] 故事 ${story} 第 ${n} 章只有 ${hanChars} 字（低於 ${config.chapter.minHanChars}），要求 ${author} 擴寫（第 ${expandAttempt} 次）…`);
    const taskFile = writeTaskFile(
      `c${nn(n)}_expand_${story}_${author}_try${expandAttempt}.md`,
      expandTaskContent({ model: author, story, n, config, actualCount: hanChars, draft: parsed.chapter, bibleNotes: parsed.bibleNotes })
    );
    const response = await invokeModel({
      model: author,
      taskFilePath: taskFile,
      phase: "write",
      label: `c${nn(n)}-expand-${story}-try${expandAttempt}`,
      config,
      mock,
      mockResponse: mock ? mockChapterResponse({ model: author, story, n, expandAttempt }) : "",
    });
    const reparsed = parseChapterOutput(response);
    if (!reparsed) {
      console.warn(`  [驗證] 擴寫輸出缺少分隔標記，保留原稿繼續`);
      continue;
    }
    const newCount = countHanChars(reparsed.chapter);
    if (newCount > hanChars) {
      parsed = reparsed;
      hanChars = newCount;
    } else {
      console.warn(`  [驗證] 擴寫後字數未增加（${newCount}），保留較長的版本`);
    }
  }
  const underMin = hanChars < config.chapter.minHanChars;
  if (underMin) {
    console.warn(`  [驗證] 故事 ${story} 第 ${n} 章擴寫後仍只有 ${hanChars} 字，照樣存檔並標記字數不足`);
  }

  // 存檔：章節（開頭標作者與循環）＋ bible 附加
  const header = `> 作者：${author}｜第 ${n} 循環\n\n`;
  fs.writeFileSync(chapterPath(story, n), header + parsed.chapter + "\n", "utf8");
  const bibleEntry = `\n## 第 ${n} 章 設定更新（作者：${author}）\n\n${parsed.bibleNotes}\n`;
  fs.appendFileSync(biblePath(story), bibleEntry, "utf8");

  setChapter(state, story, n, { author, saved: true, published: false, hanChars, underMin });
  saveState(state);
  console.log(`  [寫作] 故事 ${story} 第 ${n} 章存檔完成（${author}，${hanChars} 字${underMin ? "，字數不足" : ""}）`);
}

/** VALIDATE：覆核兩章檔案存在、重新計數並寫回 state */
export function runValidatePhase(config, state) {
  const n = state.cycle;
  for (const story of ["A", "B"]) {
    const rec = getChapter(state, story, n);
    const file = chapterPath(story, n);
    if (!rec?.saved || !fs.existsSync(file)) {
      throw new Error(`驗證失敗：故事 ${story} 第 ${n} 章未存檔。請重新執行 run。`);
    }
    const hanChars = countHanChars(fs.readFileSync(file, "utf8"));
    setChapter(state, story, n, { hanChars, underMin: hanChars < config.chapter.minHanChars });
  }
  state.phase = "PUBLISH";
  saveState(state);
  console.log(`  [驗證] 第 ${n} 循環兩章驗證完成`);
}
