// Google OAuth：桌面應用程式流程。
// 第一次執行會開瀏覽器授權並存 token.json，之後直接重用。
import fs from "node:fs";
import path from "node:path";
import { google } from "googleapis";
import { authenticate } from "@google-cloud/local-auth";
import { ROOT } from "./paths.js";

export const CREDENTIALS_PATH = path.join(ROOT, "credentials.json");
const TOKEN_PATH = path.join(ROOT, "token.json");

// documents：讀寫接龍文件；drive.readonly：匯出參考資料用
const SCOPES = [
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/drive.readonly",
];

function loadSavedToken() {
  try {
    const token = JSON.parse(fs.readFileSync(TOKEN_PATH, "utf8"));
    return google.auth.fromJSON(token);
  } catch {
    return null;
  }
}

function saveToken(client) {
  const keys = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf8"));
  const key = keys.installed ?? keys.web;
  fs.writeFileSync(
    TOKEN_PATH,
    JSON.stringify({
      type: "authorized_user",
      client_id: key.client_id,
      client_secret: key.client_secret,
      refresh_token: client.credentials.refresh_token,
    }),
    "utf8"
  );
}

/** 取得已授權的 OAuth2 client。缺 credentials.json 時丟出說明清楚的錯誤。 */
export async function authorize() {
  const saved = loadSavedToken();
  if (saved) return saved;
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error(
      `找不到 credentials.json。請到 Google Cloud Console 建立 OAuth 用戶端（應用程式類型：桌面應用程式），` +
      `啟用 Google Docs API 與 Google Drive API，下載 JSON 後存成專案根目錄的 credentials.json。`
    );
  }
  const client = await authenticate({ scopes: SCOPES, keyfilePath: CREDENTIALS_PATH });
  if (client.credentials) saveToken(client);
  return client;
}

/** 取得 Docs 與 Drive API 客戶端 */
export async function getGoogleClients() {
  const auth = await authorize();
  return {
    docs: google.docs({ version: "v1", auth }),
    drive: google.drive({ version: "v3", auth }),
  };
}
