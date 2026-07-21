#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
XNB 反射序列化的通用解析引擎（针对星露谷 1.6 移动版 Data/*.xnb）。

原理：
- 值类型成员（int/bool/float/double/enum/Nullable<int>）内联写入，无前缀
- 引用类型成员（string/List/Dictionary/嵌套类）带 7-bit varint typeId 前缀
  （0 = null，否则按文件头 reader 表分发）
- ReflectiveReader<T> 按 T 的字段声明顺序写字段（基类字段在前）
- List/Dictionary 的元素是否内联，取决于其泛型参数是否值类型
  （从 reader 名字的泛型参数解析）

因此只需为每个反射类提供「字段顺序 + 值类型标注」的 schema，
引用字段一律动态分发，无需硬编码 reader 编号。
"""
from __future__ import annotations

import struct
from pathlib import Path

import lz4.block

VALUE_KINDS = {"int", "bool", "float", "double", "enum", "nint"}

# ---- 1.6.15 移动版各反射类的字段 schema（顺序 = C# 声明顺序，基类在前）----
SCHEMAS: dict[str, list[tuple[str, str]]] = {
    "ObjectData": [
        ("Name", "ref"),
        ("DisplayName", "ref"),
        ("Description", "ref"),
        ("Type", "ref"),
        ("Category", "int"),
        ("Price", "int"),
        ("Texture", "ref"),
        ("SpriteIndex", "int"),
        ("ColorOverlayFromNextIndex", "bool"),
        ("Edibility", "int"),
        ("IsDrink", "bool"),
        ("Buffs", "ref"),
        ("GeodeDropsDefaultItems", "bool"),
        ("GeodeDrops", "ref"),
        ("ArtifactSpotChances", "ref"),
        ("CanBeGivenAsGift", "bool"),
        ("CanBeTrashed", "bool"),
        ("ExcludeFromFishingCollection", "bool"),
        ("ExcludeFromShippingCollection", "bool"),
        ("ExcludeFromRandomSale", "bool"),
        ("ContextTags", "ref"),
        ("CustomFields", "ref"),
    ],
    "BigCraftableData": [
        ("Name", "ref"),
        ("DisplayName", "ref"),
        ("Description", "ref"),
        ("Price", "int"),
        ("Fragility", "int"),
        ("CanBePlacedOutdoors", "bool"),
        ("CanBePlacedIndoors", "bool"),
        ("IsLamp", "bool"),
        ("Texture", "ref"),
        ("SpriteIndex", "int"),
        ("ContextTags", "ref"),
        ("CustomFields", "ref"),
    ],
    "ObjectBuffData": [
        ("Id", "ref"),
        ("BuffId", "ref"),
        ("IconTexture", "ref"),
        ("IconSpriteIndex", "int"),
        ("Duration", "int"),
        ("IsDebuff", "bool"),
        ("GlowColor", "ref"),
        ("CustomAttributes", "ref"),
        ("CustomFields", "ref"),
    ],
    # 实测 18 个 float：11 项基础属性 + 7 项 1.6 新增乘数
    # （字段名不重要——iteminfo 不使用 buff 数值，只需字节数正确）
    "BuffAttributesData": [(f"f{i}", "float") for i in range(18)],
    "WeaponData": [
        ("Name", "ref"),
        ("DisplayName", "ref"),
        ("Description", "ref"),
        ("MinDamage", "int"),
        ("MaxDamage", "int"),
        ("Knockback", "float"),
        ("Speed", "int"),
        ("Precision", "int"),
        ("Defense", "int"),
        ("Type", "int"),
        ("MineBaseLevel", "int"),
        ("MineMinLevel", "int"),
        ("AreaOfEffect", "int"),
        ("CritChance", "float"),
        ("CritMultiplier", "float"),
        ("CanBeLostOnDeath", "bool"),
        ("Texture", "ref"),
        ("SpriteIndex", "int"),
        ("Projectiles", "ref"),
        ("CustomFields", "ref"),
    ],
    "WeaponProjectile": [
        ("Id", "ref"),
        ("Damage", "int"),
        ("Explodes", "bool"),
        ("Bounces", "int"),
        ("MaxDistance", "int"),
        ("Velocity", "int"),
        ("RotationVelocity", "int"),
        ("TailLength", "int"),
        ("FireSound", "ref"),
        ("BounceSound", "ref"),
        ("CollisionSound", "ref"),
        ("MinAngleOffset", "float"),
        ("MaxAngleOffset", "float"),
        ("SpriteIndex", "int"),
        ("Item", "ref"),
    ],
    "GenericSpawnItemData": [
        ("Id", "ref"),
        ("ItemId", "ref"),
        ("RandomItemId", "ref"),
        ("MaxItems", "nint"),
        ("MinStack", "int"),
        ("MaxStack", "int"),
        ("Quality", "int"),
        ("ObjectInternalName", "ref"),
        ("ObjectDisplayName", "ref"),
        ("ObjectColor", "ref"),
        ("ToolUpgradeLevel", "int"),
        ("IsRecipe", "bool"),
        ("StackModifiers", "ref"),
        ("StackModifierMode", "enum"),
        ("QualityModifiers", "ref"),
        ("QualityModifierMode", "enum"),
        ("ModData", "ref"),
        ("PerItemCondition", "ref"),
    ],
    "GenericSpawnItemDataWithCondition": [
        # 基类字段由引擎自动展开
        ("Condition", "ref"),
    ],
    "ObjectGeodeDropData": [
        ("Chance", "double"),
        ("SetFlagOnPickup", "ref"),
        ("Precedence", "int"),
    ],
    "QuantityModifier": [
        ("Id", "ref"),
        ("Condition", "ref"),
        ("Modification", "enum"),
        ("Amount", "float"),
        ("RandomAmount", "ref"),
    ],
}
BASES = {
    "GenericSpawnItemDataWithCondition": "GenericSpawnItemData",
    "ObjectGeodeDropData": "GenericSpawnItemDataWithCondition",
}


def schema_of(cls: str) -> list[tuple[str, str]]:
    chain = []
    c: str | None = cls
    while c:
        chain.append(c)
        c = BASES.get(c)
    fields: list[tuple[str, str]] = []
    for c in reversed(chain):
        fields.extend(SCHEMAS[c])
    return fields


def _generic_args(reader_name: str) -> list[str]:
    """提取 reader 泛型参数的短类名。
    .NET 泛型全名形如 Type`2[[A, asm],[B, asm]]：参数间分隔是 `],[`。"""
    if "[[" not in reader_name:
        return []
    inner = reader_name.split("[[", 1)[1].rsplit("]]", 1)[0]
    return [seg.split(",")[0].split(".")[-1].split("+")[-1] for seg in inner.split("],[")]


VALUE_TYPE_NAMES = {"Int32", "Boolean", "Single", "Double"}


class XnbReflectFile:
    def __init__(self, path: str | Path):
        raw = Path(path).read_bytes()
        assert raw[:3] == b"XNB", f"{path} 不是 XNB"
        flags = raw[5]
        if flags & 0x40:
            size = struct.unpack_from("<I", raw, 10)[0]
            self.d = lz4.block.decompress(raw[14:], uncompressed_size=size)
        elif flags & 0x80:
            raise NotImplementedError("LZX 不支持")
        else:
            self.d = bytes(raw[10:])
        self.p = 0
        n = self.varint()
        self.readers: list[str] = []
        for _ in range(n):
            self.readers.append(self.string())
            self.i32()  # reader 版本
        self.varint()  # 共享资源数

    # ---- 基础读 ----
    def u8(self):
        v = self.d[self.p]
        self.p += 1
        return v

    def i32(self):
        v = struct.unpack_from("<i", self.d, self.p)[0]
        self.p += 4
        return v

    def f32(self):
        v = struct.unpack_from("<f", self.d, self.p)[0]
        self.p += 4
        return v

    def f64(self):
        v = struct.unpack_from("<d", self.d, self.p)[0]
        self.p += 8
        return v

    def varint(self):
        r = s = 0
        while True:
            b = self.u8()
            r |= (b & 0x7F) << s
            if not (b & 0x80):
                return r
            s += 7

    def string(self):
        n = self.varint()
        s = self.d[self.p : self.p + n].decode("utf-8")
        self.p += n
        return s

    # ---- 成员读取 ----
    def read_inline(self, kind: str):
        if kind == "int":
            return self.i32()
        if kind == "bool":
            return bool(self.u8())
        if kind == "float":
            return self.f32()
        if kind == "double":
            return self.f64()
        if kind == "enum":
            return self.i32()
        if kind == "nint":  # Nullable<int>
            return self.i32() if self.u8() else None
        raise ValueError(kind)

    def read_ref(self):
        """带 typeId 前缀的引用成员"""
        tid = self.varint()
        if tid == 0:
            return None
        return self.dispatch(tid)

    def dispatch(self, tid: int):
        name = self.readers[tid - 1]
        if "StringReader" in name:
            return self.string()
        if "Int32Reader" in name and "Nullable" not in name and "List" not in name:
            return self.i32()
        if "BooleanReader" in name:
            return bool(self.u8())
        if "SingleReader" in name:
            return self.f32()
        if "DoubleReader" in name:
            return self.f64()
        if "EnumReader" in name:
            return self.i32()
        if "NullableReader" in name:
            return self.i32() if self.u8() else None
        if ".ListReader" in name:
            (elem,) = _generic_args(name)
            count = self.i32()
            if elem in VALUE_TYPE_NAMES:
                return [self.read_inline(_kind_of(elem)) for _ in range(count)]
            return [self.read_ref() for _ in range(count)]
        if ".DictionaryReader" in name:
            k_t, v_t = _generic_args(name)
            count = self.i32()
            out = {}
            for _ in range(count):
                k = self.read_inline(_kind_of(k_t)) if k_t in VALUE_TYPE_NAMES else self.read_ref()
                v = self.read_inline(_kind_of(v_t)) if v_t in VALUE_TYPE_NAMES else self.read_ref()
                out[k] = v
            return out
        if ".ReflectiveReader" in name:
            (cls,) = _generic_args(name)
            obj = {}
            for fname, kind in schema_of(cls):
                obj[fname] = self.read_inline(kind) if kind in VALUE_KINDS else self.read_ref()
            return obj
        raise NotImplementedError(f"未支持的 reader: {name}")

    def read_root(self):
        tid = self.varint()
        return self.dispatch(tid)

    @property
    def fully_consumed(self) -> bool:
        return self.p == len(self.d)


def _kind_of(short: str) -> str:
    return {"Int32": "int", "Boolean": "bool", "Single": "float", "Double": "double"}[short]
