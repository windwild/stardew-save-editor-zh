// WebKit（Safari 内核）金标准测试：复现/防回归浏览器序列化差异。
// 用法：dev server 运行中执行 `node tests/webkit-golden.mjs`
import { webkit } from "playwright";

const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["Home_443801252", "KKK_387956097"];

const browser = await webkit.launch();
const page = await browser.newPage();
await page.goto("http://localhost:5173/");

let failed = false;
for (const f of files) {
  const r = await page.evaluate(async (name) => {
    const mod = await import("/src/model.ts");
    const buf = await (await fetch(`dev/${name}`)).arrayBuffer();
    const m = mod.SaveModel.fromText(new TextDecoder("utf-8").decode(buf), name);
    const c = m.selfCheck();
    return { equal: c.equal, detail: c.detail ?? null };
  }, f);
  if (r.equal) {
    console.log(`✓ ${f} 一致`);
  } else {
    failed = true;
    console.log(`✗ ${f} 有差异:\n${r.detail}\n`);
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
