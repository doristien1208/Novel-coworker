import fs from "node:fs";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import { ROOT, DIRS } from "./paths.js";

/** 額度用盡：不是一般錯誤，呼叫端應保存狀態後以「可接續的暫停」結束 */
export class QuotaError extends Error {
  constructor(model, detail) {
    super(`${model} 的訂閱額度可能已用盡，請稍後再執行以接續。\n訊息摘錄：${detail}`);
    this.name = "QuotaError";
  }
}

/** 重試用盡後仍失敗 */
export class InvokeError extends Error {
  constructor(model, detail) {
    super(`呼叫 ${model} 失敗（重試已用盡）：${detail}`);
    this.name = "InvokeError";
  }
}

// 各家額度用盡的訊息樣式不同，遇到新樣式再補
const QUOTA_PATTERNS = [
  /usage limit/i,
  /rate limit/i,
  /quota/i,
  /RESOURCE_EXHAUSTED/i,
  /too many requests/i,
  /429/,
];

function looksLikeQuotaError(text) {
  return QUOTA_PATTERNS.some((p) => p.test(text));
}

/** 把含空白或引號的參數加引號，組成 Windows shell 可用的指令字串 */
function buildCommandLine(command, args) {
  return [command, ...args]
    .map((a) => (/[\s"]/.test(a) ? `"${a.replaceAll('"', '\\"')}"` : a))
    .join(" ");
}

/** 單次子程序呼叫（不含重試），回傳 { exitCode, stdout, stderr, durationMs, timedOut } */
function spawnOnce(command, args, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(buildCommandLine(command, args), [], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"], // 關閉 stdin：codex exec 在 stdin 開著時會等輸入不退出
      shell: process.platform === "win32",
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));

    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);

    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, stdout, stderr, durationMs: Date.now() - started, timedOut });
    });
  });
}

/** Windows 上經 shell 啟動的子程序要連子孫一起殺，否則 CLI 本體會變孤兒程序 */
function killTree(pid) {
  if (process.platform === "win32") {
    try {
      execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" });
    } catch {
      /* 程序可能已結束 */
    }
  } else {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* 程序可能已結束 */
    }
  }
}

/** 從原始 stdout 取出模型回覆文字；格式錯誤時丟 Error */
function extractResponse(model, modelConfig, stdout) {
  if (modelConfig.responseFormat === "json") {
    // agy --output-format json：單一 JSON 物件，回覆在 .response
    let parsed;
    try {
      parsed = JSON.parse(stdout.trim());
    } catch {
      throw new Error(`無法解析 ${model} 的 JSON 輸出（前 200 字元）：${stdout.slice(0, 200)}`);
    }
    if (parsed.status && parsed.status !== "SUCCESS") {
      throw new Error(`${model} 回報狀態 ${parsed.status}：${String(parsed.response ?? "").slice(0, 200)}`);
    }
    return String(parsed.response ?? "").trim();
  }
  // codex exec：最終回覆就是 stdout（活動紀錄在 stderr）
  return stdout.trim();
}

function timestamp() {
  return new Date().toISOString().replaceAll(":", "-").replace(/\..+/, "");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 呼叫一個模型完成一個任務。
 *
 * @param {object} opts
 * @param {"gpt"|"gemini"} opts.model
 * @param {string} opts.taskFilePath  已寫好的任務說明檔（tasks/ 下）
 * @param {"discuss"|"write"} opts.phase  決定逾時長度
 * @param {string} opts.label  log 檔名用的識別字，如 "c01-discuss-r1"
 * @param {object} opts.config  config.json 內容
 * @param {boolean} [opts.mock]  mock 模式：不呼叫 CLI，直接回傳 mockResponse
 * @param {string} [opts.mockResponse]
 * @returns {Promise<string>} 模型回覆文字
 * @throws {QuotaError} 額度用盡（呼叫端應保存狀態後結束）
 * @throws {InvokeError} 重試用盡仍失敗
 */
export async function invokeModel({ model, taskFilePath, phase, label, config, mock = false, mockResponse = "" }) {
  const modelConfig = config.cli[model];
  if (!modelConfig) throw new Error(`config.json 缺少 cli.${model} 設定`);

  const relTask = path.relative(ROOT, taskFilePath).replaceAll("\\", "/");
  const prompt = `請讀取 ${relTask} 並依照指示完成，只輸出要求的內容。`;
  const args = modelConfig.args.map((a) => (a === "{PROMPT}" ? prompt : a));
  const timeoutMs = (phase === "write" ? config.timeoutsMinutes.write : config.timeoutsMinutes.discuss) * 60_000;
  const maxAttempts = 1 + config.maxRetries;
  const retryWaitMs = (config.retryWaitSeconds ?? 30) * 1000;

  if (mock) {
    writeLog({ label, model, mock: true, taskFile: relTask, response: mockResponse });
    return mockResponse;
  }

  let lastDetail = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const result = await spawnOnce(modelConfig.command, args, timeoutMs);
    const logBase = {
      label,
      model,
      attempt,
      taskFile: relTask,
      command: buildCommandLine(modelConfig.command, args),
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      durationMs: result.durationMs,
      stdout: result.stdout,
      stderr: result.stderr,
    };

    // 額度用盡只在「呼叫失敗」時判定：成功取得完整回覆的呼叫，
    // 就算 stdout/stderr 夾帶 quota 等字樣（例如模型讀檔日誌印出
    // node_modules\googleapis\...\quota_v1.js 這類路徑）也不算額度問題。
    const throwQuota = () => {
      writeLog({ ...logBase, outcome: "quota" });
      const detail = (result.stderr || result.stdout).slice(0, 300);
      throw new QuotaError(model, detail);
    };

    if (result.timedOut) {
      lastDetail = `逾時（${timeoutMs / 60000} 分鐘）`;
      writeLog({ ...logBase, outcome: "timeout" });
    } else if (result.exitCode !== 0) {
      if (looksLikeQuotaError(result.stdout) || looksLikeQuotaError(result.stderr)) throwQuota();
      lastDetail = `exit=${result.exitCode}，stderr 摘錄：${result.stderr.slice(0, 300)}`;
      writeLog({ ...logBase, outcome: "error" });
    } else {
      let response = null;
      let parseError = null;
      try {
        response = extractResponse(model, modelConfig, result.stdout);
        if (!response) throw new Error("回覆內容是空的");
      } catch (err) {
        parseError = err.message;
      }
      if (response && !(response.length < 200 && looksLikeQuotaError(response))) {
        writeLog({ ...logBase, outcome: "ok", response });
        return response;
      }
      // exit 0 但沒有可用回覆：若輸出帶額度特徵（或回覆只剩短短的額度訊息）則視為額度用盡
      if (looksLikeQuotaError(result.stdout) || looksLikeQuotaError(result.stderr)) throwQuota();
      lastDetail = parseError ?? "回覆過短且異常";
      writeLog({ ...logBase, outcome: "bad-output", parseError: lastDetail });
    }

    if (attempt < maxAttempts) {
      console.error(`  ${model} 第 ${attempt} 次呼叫失敗（${lastDetail}），${retryWaitMs / 1000} 秒後重試…`);
      await sleep(retryWaitMs);
    }
  }
  throw new InvokeError(model, lastDetail);
}

/** 每次呼叫的完整紀錄存進 logs/ */
function writeLog(entry) {
  const file = path.join(DIRS.logs, `${timestamp()}_${entry.label}_${entry.model}.json`);
  fs.writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...entry }, null, 2), "utf8");
}
