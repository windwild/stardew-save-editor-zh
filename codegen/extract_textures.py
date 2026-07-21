#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从移动版 XNB 提取 Texture2D 为 PNG。
移动版特有格式：width/height 的 u32 = (实际尺寸 << 16) | 补齐尺寸。"""
import struct
import sys
from pathlib import Path

import lz4.block
from PIL import Image


def read_texture(path: Path):
    raw = path.read_bytes()
    assert raw[:3] == b"XNB", f"{path} 不是 XNB"
    flags = raw[5]
    if flags & 0x40:
        size = struct.unpack_from("<I", raw, 10)[0]
        data = lz4.block.decompress(raw[14:], uncompressed_size=size)
    elif flags & 0x80:
        raise NotImplementedError(f"{path}: LZX 不支持")
    else:
        data = raw[10:]

    p = 0

    def varint():
        nonlocal p
        r = s = 0
        while True:
            b = data[p]
            p += 1
            r |= (b & 0x7F) << s
            if not (b & 0x80):
                return r
            s += 7

    n = varint()
    readers = []
    for _ in range(n):
        ln = varint()
        readers.append(data[p : p + ln].decode())
        p += ln
        p += 4
    varint()  # shared
    tid = varint()
    assert "Texture2DReader" in readers[tid - 1], f"{path}: 不是纹理 ({readers})"

    fmt = struct.unpack_from("<i", data, p)[0]
    w_packed, h_packed = struct.unpack_from("<II", data, p + 4)
    mips = struct.unpack_from("<I", data, p + 12)[0]
    dsize = struct.unpack_from("<I", data, p + 16)[0]
    p += 20
    assert fmt == 0, f"{path}: surfaceFormat={fmt}（仅支持 RGBA Color）"

    pad_w, real_w = w_packed & 0xFFFF, w_packed >> 16
    pad_h, real_h = h_packed & 0xFFFF, h_packed >> 16
    if real_w == 0:
        real_w = pad_w
    if real_h == 0:
        real_h = pad_h
    assert dsize == pad_w * pad_h * 4, f"{path}: 数据长度不符"

    img = Image.frombytes("RGBA", (pad_w, pad_h), data[p : p + dsize])
    img = img.crop((0, 0, real_w, real_h))
    # 反预乘 alpha（移动版纹理是 premultiplied，浏览器 PNG 需要直通 alpha）
    px = img.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = px[x, y]
            if 0 < a < 255:
                px[x, y] = (
                    min(255, round(r * 255 / a)),
                    min(255, round(g * 255 / a)),
                    min(255, round(b * 255 / a)),
                    a,
                )
    return img, mips


if __name__ == "__main__":
    src, dest = Path(sys.argv[1]), Path(sys.argv[2])
    img, _ = read_texture(src)
    dest.parent.mkdir(parents=True, exist_ok=True)
    img.save(dest)
    print(f"{src.name} → {dest.name}  {img.width}x{img.height}")
