// 复现用户真实路径：线上站点 + 文件上传控件 + 指定引擎
// 用法：node tests/live-upload.mjs <文件路径> [webkit|chromium] [url]
import { chromium, firefox, webkit } from "playwright";

const file = process.argv[2];
const engine =
  { chromium, firefox, webkit }[process.argv[3] ?? "webkit"] ?? webkit;
const url = process.argv[4] ?? "https://stardew.wwgao.com/";

const browser = await engine.launch();
const page = await browser.newPage();
await page.goto(url, { waitUntil: "load" });
await page.setInputFiles('input[type="file"]', file);
await page.waitForFunction(() => window.__editor?.model, null, { timeout: 30000 });
await page.waitForTimeout(1500); // 等自检跑完
const r = await page.evaluate(() => {
  const c = window.__editor.selfCheck();
  const badge = document.querySelector(".badge")?.textContent;
  return { equal: c.equal, badge, detail: c.detail ?? null };
});
console.log(r.equal ? `✓ 一致 (${r.badge})` : `✗ 差异 (${r.badge}):\n${r.detail}`);
await browser.close();
process.exit(r.equal ? 0 : 1);
