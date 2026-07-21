#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成 public/data/recipes.json：全部打造/烹饪配方清单（供「配方解锁」页使用）。

输入：IPA 解包目录里的 Data/CraftingRecipes.xnb 与 Data/CookingRecipes.xnb
（用同目录 parse_xnb.py 解析；配方数据无语言变体，产物中文名由前端
通过产物 itemId 在 zh-names.json 里解析）。

用法：python3 codegen/build-recipes.py <解包Content目录>
例如：python3 codegen/build-recipes.py ~/scratch/ipa/Content
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from parse_xnb import read_xnb_dict  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
content = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if not content or not content.exists():
    sys.exit("用法：python3 codegen/build-recipes.py <解包Content目录>")

crafting = read_xnb_dict(str(content / "Data" / "CraftingRecipes.xnb"))
cooking = read_xnb_dict(str(content / "Data" / "CookingRecipes.xnb"))


def product_of(value: str, kind: str) -> tuple[str, bool]:
    parts = value.split("/")
    if kind == "crafting":
        pid = parts[2].split(" ")[0]
        bc = parts[3].strip().lower() == "true"
    else:
        pid = parts[2].split(" ")[0]
        bc = False
    return pid, bc


out = {
    "crafting": [
        {"key": k, "product": product_of(v, "crafting")[0], "bc": product_of(v, "crafting")[1]}
        for k, v in crafting.items()
    ],
    "cooking": [
        {"key": k, "product": product_of(v, "cooking")[0], "bc": False}
        for k, v in cooking.items()
    ],
}

dest = ROOT / "public" / "data" / "recipes.json"
dest.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"打造 {len(out['crafting'])} 条 + 烹饪 {len(out['cooking'])} 条 → {dest}")
