// 第 2 步驗證用：從子程序呼叫兩個 CLI，確認 stdout 可取得輸出
// 用法：node src/probe.js <gpt|gemini> [prompt]
import { spawn } from "node:child_process";
import { ROOT } from "./paths.js";

const target = process.argv[2];
const prompt = process.argv[3] ?? "請只輸出兩個字母：OK。不要輸出其他任何文字。";

const commands = {
  gpt: {
    command: "codex",
    args: ["exec", "--sandbox", "read-only", "--skip-git-repo-check", "--color", "never", prompt],
  },
  gemini: {
    command: "agy",
    args: ["-p", prompt, "--output-format", "json"],
  },
  "gemini-plan": {
    command: "agy",
    args: ["-p", prompt, "--output-format", "json", "--mode", "plan"],
  },
  "gemini-deny": {
    command: "agy",
    args: [
      "-p", prompt, "--output-format", "json",
      "--settings", JSON.stringify({ permissions: { deny: ["write_file(*)", "command(*)", "mcp(*)", "execute_url(*)"] } }),
    ],
  },
};

const spec = commands[target];
if (!spec) {
  console.error("用法：node src/probe.js <gpt|gemini> [prompt]");
  process.exit(1);
}

const started = Date.now();
// Windows 需經 shell 執行 npm 包裝的 .cmd；自行加引號避免含空白的參數被切開
const quoted = [spec.command, ...spec.args.map((a) => (/[\s"]/.test(a) ? `"${a.replaceAll('"', '\\"')}"` : a))].join(" ");
const child = spawn(quoted, [], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"], // 關閉 stdin：codex exec 在 stdin 開著時會等待輸入不退出
  shell: process.platform === "win32",
  windowsHide: true,
});

let stdout = "";
let stderr = "";
child.stdout.on("data", (d) => (stdout += d));
child.stderr.on("data", (d) => (stderr += d));

const timer = setTimeout(() => {
  console.error("逾時（120 秒），強制結束");
  child.kill();
}, 120_000);

child.on("close", (code) => {
  clearTimeout(timer);
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`=== ${target} 結束，exit=${code}，耗時 ${secs}s ===`);
  console.log(`--- stdout（${stdout.length} 字元）---`);
  console.log(stdout.slice(0, 4000));
  console.log(`--- stderr（${stderr.length} 字元）---`);
  console.log(stderr.slice(0, 2000));
});
