import { rm } from "node:fs/promises";
import { defineConfig } from "vite";

export default defineConfig({
  // 相对基路径：可部署在任意子路径（GitHub Pages 项目页等）
  base: "./",
  plugins: [
    {
      // public/dev/ 仅供本地调试（?dev=文件名 自动加载测试存档），
      // 构建后从 dist 移除，避免把私人存档发布出去
      name: "strip-dev-saves",
      apply: "build",
      closeBundle: async () => {
        await rm("dist/dev", { recursive: true, force: true });
      },
    },
  ],
});
