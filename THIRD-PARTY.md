# 第三方内容声明

## colecrouter/stardew-save-editor

`public/data/iteminfo.json` 中 Object/BigCraftable 之外的类型（工具/武器/服装/家具等）
与 `public/data/dimensions.json`、`public/assets/` 中未被替换的贴图，
取自 [colecrouter/stardew-save-editor](https://github.com/colecrouter/stardew-save-editor)
的构建产物（其 `generated/` 与 `static/assets/` 目录），该项目以 MIT 协议发布。
Object 与 BigCraftable 两类条目已由 `codegen/build-iteminfo.py` 从玩家自己的
游戏拷贝（Data/Objects.xnb / Data/BigCraftables.xnb，反射格式解析器
`codegen/xnb_reflect.py`）自产，并与原数据交叉验证（934 条重叠仅 23 处差异，
均为原数据的人为加工项）。原项目协议：

> Copyright ©️ 2024 [Contributors](https://github.com/colecrouter/Stardew-Save-Editor/graphs/contributors)
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## 中文本地化数据与核心贴图（提取自玩家自己的游戏拷贝）

`codegen/zh-source/` 内的 zh-CN 字符串，以及 `public/assets/` 中的
springobjects / Objects_2 / Craftables / tools / weapons / hats 六张精灵表
和全部 NPC 头像，均由项目所有者持有的 iOS 版《星露谷物语》1.6.15.1
安装包直接提取（自研解析器：XNB v5 + LZ4 block + 移动版
「实际尺寸<<16|补齐尺寸」宽高打包 + 反预乘 alpha）。
经 `codegen/build-zh-names.py` 处理生成 `public/data/zh-names.json`。
内容版权归 ConcernedApe LLC 所有，处理方式同下节。
（早期曾用社区仓库 shayderrr/stardew_decomp 的解包文本，已验证与
本机游戏拷贝提取结果 100% 一致后替换为自有来源。）

## Stardew Valley 游戏素材

`public/assets/` 中的精灵表、头像等图像与 `iteminfo.json` 中的物品数据
派生自游戏《Stardew Valley》，版权归 **ConcernedApe LLC** 所有。
本项目作为粉丝工具在合理使用范畴内引用；如版权方提出要求，这些内容可以随时移除
（它们集中在 `public/assets/` 与 `public/data/` 两个目录，且可由游戏文件重新生成）。
