import path from "node:path";
import { fileURLToPath } from "node:url";

// 專案根目錄：src/ 的上一層
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const CONFIG_PATH = path.join(ROOT, "config.json");
export const STATE_PATH = path.join(ROOT, "state.json");

export const DIRS = {
  refs: path.join(ROOT, "refs"),
  storyA: path.join(ROOT, "A"),
  storyB: path.join(ROOT, "B"),
  discuss: path.join(ROOT, "discuss"),
  feedback: path.join(ROOT, "feedback"),
  tasks: path.join(ROOT, "tasks"),
  logs: path.join(ROOT, "logs"),
};

/** 故事資料夾路徑，story 為 "A" 或 "B" */
export function storyDir(story) {
  if (story !== "A" && story !== "B") throw new Error(`未知的故事代號：${story}`);
  return story === "A" ? DIRS.storyA : DIRS.storyB;
}

/** 章節檔路徑，例如 chapterPath("A", 3) → A/ch03.md */
export function chapterPath(story, n) {
  return path.join(storyDir(story), `ch${String(n).padStart(2, "0")}.md`);
}

/** 設定檔（bible）路徑 */
export function biblePath(story) {
  return path.join(storyDir(story), "bible.md");
}

/** 討論紀錄路徑，例如 discussPath(1) → discuss/c01.md */
export function discussPath(cycle) {
  return path.join(DIRS.discuss, `c${String(cycle).padStart(2, "0")}.md`);
}

/** 審查回饋快照路徑，例如 feedbackPath(5) → feedback/review_05.md */
export function feedbackPath(cycle) {
  return path.join(DIRS.feedback, `review_${String(cycle).padStart(2, "0")}.md`);
}
