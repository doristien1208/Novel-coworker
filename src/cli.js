#!/usr/bin/env node
import { loadConfig } from "./config.js";
import { loadState, saveState } from "./state.js";
import { printStatus } from "./status.js";
import { runLoop, resume } from "./runner.js";
import { STATE_PATH } from "./paths.js";
import fs from "node:fs";

const USAGE = `用法：node src/cli.js <指令> [選項]

指令：
  status                顯示目前循環、階段、各章字數與發布狀態
  run [--mock] [--until <循環數>]
                        從目前狀態開始執行，直到審查檢查點、錯誤或全部完成
  resume [--mock] [--until <循環數>]
                        讀取審查回饋後繼續
  publish               把尚未發布的章節與討論補發到 Google 文件
  fetch-refs            匯出參考資料到 refs/
  init-state            建立初始 state.json（已存在時不覆蓋）
`;

/** 解析 --mock 與 --until <n> */
function parseRunFlags(rest) {
  const mock = rest.includes("--mock");
  let until = null;
  const i = rest.indexOf("--until");
  if (i !== -1) {
    until = Number.parseInt(rest[i + 1], 10);
    if (!Number.isInteger(until) || until < 1) {
      throw new Error("--until 需要一個正整數循環數");
    }
  }
  return { mock, until };
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);

  switch (command) {
    case "status": {
      const config = loadConfig();
      const state = loadState();
      printStatus(config, state);
      break;
    }
    case "init-state": {
      if (fs.existsSync(STATE_PATH)) {
        console.log(`state.json 已存在，未覆蓋：${STATE_PATH}`);
      } else {
        saveState(loadState()); // loadState 在無檔時回傳初始狀態
        console.log(`已建立初始 state.json：${STATE_PATH}`);
      }
      break;
    }
    case "run": {
      const config = loadConfig();
      await runLoop(config, parseRunFlags(rest));
      break;
    }
    case "resume": {
      const config = loadConfig();
      await resume(config, parseRunFlags(rest));
      break;
    }
    case "publish": {
      const config = loadConfig();
      if (!config.googleDoc.documentId) {
        console.error("config.json 尚未設定 googleDoc.documentId。");
        process.exitCode = 1;
        break;
      }
      const { publishPending } = await import("./publish.js");
      const state = loadState();
      await publishPending(config, state);
      console.log("補發完成。");
      break;
    }
    case "fetch-refs": {
      const config = loadConfig();
      const { fetchRefs } = await import("./fetchRefs.js");
      await fetchRefs(config);
      break;
    }
    case undefined:
    case "help":
    case "--help": {
      console.log(USAGE);
      break;
    }
    default: {
      console.error(`未知的指令：${command}\n`);
      console.log(USAGE);
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error(`錯誤：${err.message}`);
  process.exitCode = 1;
});
