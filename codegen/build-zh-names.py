#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
生成 public/data/zh-names.json：物品/NPC 的中文名映射。

输入：
- public/data/iteminfo.json（英文物品库，含 displayName 本地化 token）
- codegen/zh-source/*.json（游戏解包的 zh-CN 字符串，xnbcli 格式，词条在 content 里）

输出结构：
{ "items": { "<_type>:<_key>": "中文名", ... }, "npcs": { "Abigail": "阿比盖尔", ... } }

用法：python3 codegen/build-zh-names.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "codegen" / "zh-source"


def load(name: str) -> dict:
    return json.loads((SRC / name).read_text(encoding="utf-8-sig"))["content"]


# token 里的文件名 → 词条表
STRINGS = {
    "Objects": load("Strings_Objects.json"),
    "BigCraftables": load("Strings_BigCraftables.json"),
    "Weapons": load("Strings_Weapons.json"),
    "Tools": load("Strings_Tools.json"),
    "Furniture": load("Strings_Furniture.json"),
    "Shirts": load("Strings_Shirts.json"),
    "Pants": load("Strings_Pants.json"),
    "1_6_Strings": load("Strings_1_6_Strings.json"),
}
BOOTS = load("Data_Boots.json")  # "504": "Sneakers/描述/.../运动鞋"（末段中文名）
HATS = load("Data_hats.json")    # "0": "Cowboy Hat/描述/false/true//牛仔帽"
NPCS = load("Strings_NPCNames.json")

TOKEN = re.compile(r"\[LocalizedText Strings\\([^:\]]+):([^\]]+)\]")

iteminfo = json.loads((ROOT / "public" / "data" / "iteminfo.json").read_text("utf-8"))

items: dict[str, str] = {}
missed: list[str] = []

for _, info in iteminfo:
    key = f"{info['_type']}:{info['_key']}"
    zh = None
    m = TOKEN.fullmatch(info.get("displayName") or "")
    if m:
        table, entry = m.group(1), m.group(2)
        zh = STRINGS.get(table, {}).get(entry)
    elif info["_type"] == "Boots":
        raw = BOOTS.get(info["_key"])
        if raw:
            zh = raw.split("/")[-1]
    elif info["_type"] == "Hat":
        raw = HATS.get(info["_key"])
        if raw:
            zh = raw.split("/")[-1]
    if zh and zh != info["name"]:
        items[key] = zh
    else:
        missed.append(key)

# 附魔：类名 → 中文（词条键是显示名，如 "Auto-Hook"；Reaching 词条键为 Expansive）
ENCH = load("Strings_EnchantmentNames.json")
ENCH_CLASS_TO_KEY = {
    "ArtfulEnchantment": "Artful",
    "BugKillerEnchantment": "Bug Killer",
    "CrusaderEnchantment": "Crusader",
    "HaymakerEnchantment": "Haymaker",
    "VampiricEnchantment": "Vampiric",
    "PowerfulEnchantment": "Powerful",
    "EfficientToolEnchantment": "Efficient",
    "SwiftToolEnchantment": "Swift",
    "ReachingToolEnchantment": "Expansive",
    "BottomlessEnchantment": "Bottomless",
    "ShavingEnchantment": "Shaving",
    "ArchaeologistEnchantment": "Archaeologist",
    "GenerousEnchantment": "Generous",
    "MasterEnchantment": "Master",
    "AutoHookEnchantment": "Auto-Hook",
    "PreservingEnchantment": "Preserving",
    "FisherEnchantment": "Fisher",
    # 武器词缀/宝石锻造（EnchantmentNames 无词条，用意译）
    "AttackEnchantment": "攻击强化",
    "CritEnchantment": "暴击率强化",
    "CritPowerEnchantment": "暴击伤害强化",
    "DefenseEnchantment": "防御强化",
    "LightweightEnchantment": "轻量",
    "SlimeGathererEnchantment": "史莱姆收集",
    "SlimeSlayerEnchantment": "史莱姆杀手",
    "WeaponSpeedEnchantment": "攻速强化",
    "RubyEnchantment": "红宝石锻造",
    "AquamarineEnchantment": "海蓝宝石锻造",
    "JadeEnchantment": "翡翠锻造",
    "EmeraldEnchantment": "绿宝石锻造",
    "AmethystEnchantment": "紫水晶锻造",
    "TopazEnchantment": "黄水晶锻造",
    "DiamondEnchantment": "钻石锻造",
    "GalaxySoulEnchantment": "银河之魂",
}
enchants = {
    cls: (ENCH.get(key, key) if key in ENCH else key)
    for cls, key in ENCH_CLASS_TO_KEY.items()
}

out = {"items": items, "npcs": NPCS, "enchants": enchants}
dest = ROOT / "public" / "data" / "zh-names.json"
dest.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), "utf-8")

print(f"物品总数 {len(iteminfo)}，命中中文名 {len(items)}，未命中 {len(missed)}")
print(f"未命中样例: {missed[:15]}")
print(f"已写入 {dest}（{dest.stat().st_size // 1024} KB）")
