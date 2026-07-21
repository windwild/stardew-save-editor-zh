# 星露谷存档编辑器（Web 版）

纯前端的星露谷物语 1.6 存档修改器：上传主存档 → 可视化编辑 → 下载写回。
**存档全程只在浏览器本地处理，不经过任何服务器。**

## 开发

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # 产物在 dist/，任意静态托管即可部署
```

调试模式：把测试存档放进 `public/dev/`（已 gitignore），访问
`http://localhost:5173/?dev=文件名` 自动加载。

## 已实现（P0 + 部分 P1）

- 角色：玩家名/农场名、金钱、体力/生命上限、Qi 宝石、赌场币、金核桃、**背包扩容（自动补空槽）**
- 技能：五项技能等级 + 经验值（含升级阈值提示）
- 背包：物品图标渲染（精灵表裁切）、数量/品质编辑、删除、**添加新物品**
  （普通物品/大型设备/武器/弹弓/工具/戒指/帽子/靴子/饰品/服装——除家具外全类型，
  模板全部取自真实存档，数值来自游戏数据）
- 好感度：全村民好感点编辑（头像 + 心数实时显示）
- **中文物品名/NPC 名**：2149 个物品中文显示，搜索支持中文/英文/itemId
  （数据管线：`codegen/build-zh-names.py`，源为游戏 zh-CN 字符串）
- **世界与解锁**：日期（年/季/日）、明日天气（同步 Default 天气上下文）、
  最深矿层、12 项钱包/解锁旗标（写入 mailReceived）
- **箱子与冰箱**：自动扫描全世界容器（地点箱子、农舍/姜岛冰箱、小冰箱、
  棚屋等建筑内部的箱子），物品增删改同背包；大箱子识别 70 格容量
- **配方解锁**：150 打造 + 81 烹饪配方全清单（产物图标 + 中文名），
  单个勾选或一键全解锁（数据来自 `codegen/build-recipes.py`）
- **工具升级**：斧/镐/锄/喷壶/平底锅/钓竿按族升级（正确联动 itemId/name/upgradeLevel 三字段）
- **附魔编辑**：查看/移除任意附魔，按物品类型白名单添加（中文词条名提取自游戏数据）
- 联机档：支持切换编辑农工
- **保真自检**：载入后自动做「导出 vs 原文」逐字符比对，未编辑时应完全一致
- **SaveGameInfo 同步导出**（读档界面数据一致）

## 数据管线（全部可从玩家自己的游戏拷贝复现）

`codegen/` 下四个脚本：`parse_xnb.py`（LZ4 XNB 字典）、`extract_textures.py`
（移动版纹理：packed 尺寸 + 反预乘）、`xnb_reflect.py`（反射序列化通用引擎，
含 ObjectData 等 schema）、`build-iteminfo.py` / `build-zh-names.py` /
`build-recipes.py`（产出 public/data/*.json）。

## 架构要点

- DOM 局部修改（DOMParser → 直接改节点 → XMLSerializer），不做 XML→JSON 往返，
  未编辑的内容逐字节保留
- 与 .NET XmlSerializer 的输出差异在 `src/xml.ts` 统一抹平（`/>` 空格、`&gt;`、XML 声明、BOM）
- 格式规格与红线清单见 `../save-format-notes.md`

## 路线图（P1/P2）

日期与天气 · 钱包/邮件解锁 · 配方 · 箱子与冰箱编辑 · 工具升级与附魔 ·
博物馆/社区中心 · 中文物品名（用游戏 zh-CN 数据重跑 codegen）· iOS 壳（WKWebView 复用本内核）

## 鸣谢与版权

见 [THIRD-PARTY.md](./THIRD-PARTY.md)。游戏素材版权归 ConcernedApe 所有；
本工具为粉丝作品，与 ConcernedApe 无关联。
