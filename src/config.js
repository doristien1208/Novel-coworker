import fs from "node:fs";
import { CONFIG_PATH } from "./paths.js";

/** 讀取 config.json，缺檔或格式錯誤時直接丟錯（設定是必要條件） */
export function loadConfig() {
  let raw;
  try {
    raw = fs.readFileSync(CONFIG_PATH, "utf8");
  } catch {
    throw new Error(`找不到設定檔：${CONFIG_PATH}`);
  }
  let config;
  try {
    config = JSON.parse(raw);
  } catch (err) {
    throw new Error(`config.json 不是合法的 JSON：${err.message}`);
  }
  validateConfig(config);
  return config;
}

function validateConfig(c) {
  const problems = [];
  if (!Number.isInteger(c.totalCycles) || c.totalCycles < 1) problems.push("totalCycles 必須是正整數");
  if (!Number.isInteger(c.reviewInterval) || c.reviewInterval < 1) problems.push("reviewInterval 必須是正整數");
  if (!Array.isArray(c.alignmentCycles)) problems.push("alignmentCycles 必須是陣列");
  if (!c.discussion || !Number.isInteger(c.discussion.maxRounds)) problems.push("discussion.maxRounds 必須是整數");
  if (!c.chapter || !Number.isInteger(c.chapter.minHanChars) || !Number.isInteger(c.chapter.targetHanChars)) {
    problems.push("chapter.minHanChars 與 chapter.targetHanChars 必須是整數");
  }
  if (!c.timeoutsMinutes || typeof c.timeoutsMinutes.discuss !== "number" || typeof c.timeoutsMinutes.write !== "number") {
    problems.push("timeoutsMinutes.discuss 與 timeoutsMinutes.write 必須是數字");
  }
  if (!Number.isInteger(c.maxRetries) || c.maxRetries < 0) problems.push("maxRetries 必須是非負整數");
  for (const model of ["gpt", "gemini"]) {
    if (!c.cli?.[model]?.command || !Array.isArray(c.cli?.[model]?.args)) {
      problems.push(`cli.${model} 必須包含 command 與 args`);
    }
  }
  if (problems.length > 0) {
    throw new Error(`config.json 設定有誤：\n- ${problems.join("\n- ")}`);
  }
}
