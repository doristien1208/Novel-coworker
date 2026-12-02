import fs from "node:fs";
import { STATE_PATH } from "./paths.js";

export const PHASES = ["DISCUSS", "WRITE", "VALIDATE", "PUBLISH", "REVIEW"];

/** 全新專案的初始狀態 */
export function defaultState() {
  return {
    // 目前進行到第幾個循環（1 起算）
    cycle: 1,
    // 目前階段：DISCUSS / WRITE / VALIDATE / PUBLISH / REVIEW / DONE
    phase: "DISCUSS",
    // 故事分配：第 1 循環討論後填入，例如 { "A": "gpt", "B": "gemini" }
    // 意義：A 的第 1 章（以及之後的奇數章）由 assignment.A 撰寫
    assignment: null,
    // 第 1 循環的先發言者（之後每循環交替）
    firstSpeakerCycle1: null,
    // 各循環討論紀錄是否已發布到 Google 文件，鍵為 "01" 這種格式
    discussPublished: {},
    // 本循環討論進度
    discussion: {
      // 本循環先發言者（"gpt" 或 "gemini"）；第 1 循環由腳本隨機決定
      firstSpeaker: null,
      // 已完成的發言數（一輪 = 雙方各一次）
      messagesDone: 0,
      // 各方最後一次的狀態標記：{ gpt: "繼續"|"完成", gemini: ... }
      lastStatus: {},
    },
    // 各章狀態，鍵為 "A/01" 這種格式
    // 值：{ author, saved, published, hanChars, underMin, retries }
    chapters: {},
    // 是否正在等待使用者審查（true 時 run 不前進，需 resume）
    awaitingReview: false,
    // 最近一次已讀取回饋的審查循環（0 = 尚無）
    lastReviewCycle: 0,
    // 全部完成
    finished: false,
  };
}

/** 讀取 state.json；檔案不存在時回傳初始狀態（不自動建檔） */
export function loadState() {
  let raw;
  try {
    raw = fs.readFileSync(STATE_PATH, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return defaultState();
    throw err;
  }
  let state;
  try {
    state = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `state.json 損毀，無法解析：${err.message}\n` +
      `請手動檢查 ${STATE_PATH}，修復或刪除後重新執行。`
    );
  }
  // 補齊新版欄位，讓舊的 state 檔也能用
  return { ...defaultState(), ...state, discussion: { ...defaultState().discussion, ...state.discussion } };
}

/** 原子性寫入 state.json：先寫暫存檔再改名，中途中斷不會留下壞檔 */
export function saveState(state) {
  const tmp = STATE_PATH + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, STATE_PATH);
}

/** 章節在 state.chapters 裡的鍵 */
export function chapterKey(story, n) {
  return `${story}/${String(n).padStart(2, "0")}`;
}

/** 取得某章的狀態紀錄（沒有時回傳 null） */
export function getChapter(state, story, n) {
  return state.chapters[chapterKey(story, n)] ?? null;
}

/** 更新某章的狀態紀錄（合併欄位），回傳新的紀錄 */
export function setChapter(state, story, n, fields) {
  const key = chapterKey(story, n);
  state.chapters[key] = { ...(state.chapters[key] ?? {}), ...fields };
  return state.chapters[key];
}

/** 依分配與章數計算某章作者：奇數章由 assignment[story]，偶數章由另一方 */
export function authorOf(assignment, story, n) {
  if (!assignment) return null;
  const starter = assignment[story];
  const other = starter === "gpt" ? "gemini" : "gpt";
  return n % 2 === 1 ? starter : other;
}
