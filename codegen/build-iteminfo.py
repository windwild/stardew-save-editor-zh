#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
自产 iteminfo：从 IPA 解包的 Data/Objects.xnb 与 Data/BigCraftables.xnb
反射解析（xnb_reflect.py），生成与既有 iteminfo.json 兼容的条目，
覆盖其中的 Object / BigCraftable 类型；其余类型（工具/武器/服装等）
暂沿用原数据。输出前与原数据逐字段交叉验证并打印差异报告。

用法：python3 codegen/build-iteminfo.py <解包Content目录>
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from xnb_reflect import XnbReflectFile  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
content = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if not content or not content.exists():
    sys.exit("用法：python3 codegen/build-iteminfo.py <解包Content目录>")


def parse(path: Path) -> dict:
    f = XnbReflectFile(path)
    d = f.read_root()
    assert f.fully_consumed, f"{path.name} 未耗尽流：{f.p}/{len(f.d)}"
    return d


def fix_texture(t):
    """'TileSheets\\Objects_2' → 'Objects_2.png'；默认表返回 None"""
    if not t:
        return None
    return t.replace("\\", "/").split("/")[-1] + ".png"


objects = parse(content / "Data" / "Objects.xnb")
bigcraft = parse(content / "Data" / "BigCraftables.xnb")
weapons = parse(content / "Data" / "Weapons.xnb")

our_obj_entries = []
for key, v in objects.items():
    e = {
        "_type": "Object",
        "_key": str(key),
        "name": v["Name"],
        "displayName": v["DisplayName"] or v["Name"],
        "description": v["Description"] or "",
        "price": v["Price"],
        "type": v["Type"] or "",
        "category": v["Category"],
        "spriteIndex": v["SpriteIndex"],
        "edibility": v["Edibility"],
    }
    tex = fix_texture(v["Texture"])
    if tex:
        e["texture"] = tex
    our_obj_entries.append((v["Name"], e))

our_bc_entries = []
for key, v in bigcraft.items():
    e = {
        "_type": "BigCraftable",
        "_key": str(key),
        "name": v["Name"],
        "displayName": v["DisplayName"] or v["Name"],
        "description": v["Description"] or "",
        "price": v["Price"],
        "spriteIndex": v["SpriteIndex"],
        "isLamp": v["IsLamp"],
        "canBePlacedIndoors": v["CanBePlacedIndoors"],
        "canBePlacedOutdoors": v["CanBePlacedOutdoors"],
    }
    tex = fix_texture(v["Texture"])
    if tex:
        e["texture"] = tex
    our_bc_entries.append((v["Name"], e))

our_weapon_entries = []
for key, v in weapons.items():
    e = {
        "_type": "Weapon",
        "_key": str(key),
        "name": v["Name"],
        "displayName": v["DisplayName"] or v["Name"],
        "description": v["Description"] or "",
        "type": v["Type"],  # 4 = 弹弓（前端据此排除出可添加列表）
        "minDamage": v["MinDamage"],
        "maxDamage": v["MaxDamage"],
        "knockback": round(v["Knockback"], 6),  # 去掉 float32→double 的精度尾巴
        "speed": v["Speed"],
        "precision": v["Precision"],
        "defense": v["Defense"],
        "areaOfEffect": v["AreaOfEffect"],
        "critChance": round(v["CritChance"], 6),
        "critMultiplier": round(v["CritMultiplier"], 6),
        "spriteIndex": v["SpriteIndex"],
        "texture": fix_texture(v["Texture"]) or "weapons.png",
    }
    our_weapon_entries.append((v["Name"], e))

# ---- 补丁：帽子发型字段 / 靴子价格（供前端生成穿戴模板） ----
import re as _re

ZH_SRC = ROOT / "codegen" / "zh-source"
hats_raw = json.loads((ZH_SRC / "Data_hats.json").read_text("utf-8"))["content"]
boots_raw = json.loads((ZH_SRC / "Data_Boots.json").read_text("utf-8"))["content"]

HAIR_MAP = {"true": 0, "false": 1, "hide": 2}  # 数据字段 → 存档 hairDrawType


def patch_wearables(base_entries):
    n_hat = n_boot = 0
    for _, v in base_entries:
        if v["_type"] == "Hat" and v["_key"] in hats_raw:
            f = hats_raw[v["_key"]].split("/")
            v["hairDrawType"] = HAIR_MAP.get(f[2].strip().lower(), 1)
            v["ignoreHairstyleOffset"] = f[3].strip().lower() == "true"
            n_hat += 1
        elif v["_type"] == "Boots" and v["_key"] in boots_raw:
            f = boots_raw[v["_key"]].split("/")
            v["price"] = int(f[2]) if _re.fullmatch(r"\d+", f[2]) else 0
            n_boot += 1
    print(f"已补丁 帽子 {n_hat} 条（hairDrawType/ignoreHairstyleOffset）、靴子 {n_boot} 条（price）")


# ---- 与既有数据交叉验证 ----
base = json.loads((ROOT / "public" / "data" / "iteminfo.json").read_text("utf-8"))
base_by_key = {f"{v['_type']}:{v['_key']}": (k, v) for k, v in base}

CHECK_FIELDS = ["name", "price", "category", "spriteIndex", "edibility", "type", "texture"]
mismatch, only_ours, checked = [], [], 0
for name, e in our_obj_entries + our_bc_entries:
    k = f"{e['_type']}:{e['_key']}"
    if k not in base_by_key:
        only_ours.append(k)
        continue
    _, b = base_by_key[k]
    checked += 1
    for fld in CHECK_FIELDS:
        if fld in e or fld in b:
            if e.get(fld) != b.get(fld):
                mismatch.append((k, fld, b.get(fld), e.get(fld)))

only_base = [
    k for k, (n, v) in base_by_key.items()
    if v["_type"] in ("Object", "BigCraftable")
    and k not in {f"{e['_type']}:{e['_key']}" for _, e in our_obj_entries + our_bc_entries}
]

print(f"自产 Object {len(our_obj_entries)} 条 + BigCraftable {len(our_bc_entries)} 条")
print(f"与原数据重叠 {checked} 条，字段不一致 {len(mismatch)} 处；"
      f"仅我方 {len(only_ours)} 条，仅原数据 {len(only_base)} 条")
for m in mismatch[:20]:
    print("  差异:", m)
if only_base[:10]:
    print("  仅原数据(样例):", only_base[:10])
if only_ours[:10]:
    print("  仅我方(样例):", only_ours[:10])

# ---- 合并输出：自产 Object/BC/Weapon + 原数据的其余类型（穿戴类打补丁） ----
rest = [[k, v] for k, v in base if v["_type"] not in ("Object", "BigCraftable", "Weapon")]
patch_wearables(rest)
merged = our_obj_entries + our_bc_entries + our_weapon_entries + rest
dest = ROOT / "public" / "data" / "iteminfo.json"
dest.write_text(json.dumps(merged, ensure_ascii=False, separators=(",", ":")), "utf-8")
print(f"已写入 {dest}（{dest.stat().st_size // 1024} KB，共 {len(merged)} 条）")
