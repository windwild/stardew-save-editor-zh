#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""最小 XNB 解析器：解 LZ4 压缩的 Dictionary<string,string> 资源（星露谷 Strings/Data 文本类）。"""
import json
import struct
import sys
from pathlib import Path

import lz4.block


class R:
    def __init__(self, data: bytes):
        self.d = data
        self.p = 0

    def u8(self):
        v = self.d[self.p]
        self.p += 1
        return v

    def i32(self):
        v = struct.unpack_from("<i", self.d, self.p)[0]
        self.p += 4
        return v

    def varint(self):  # 7-bit encoded int
        result = 0
        shift = 0
        while True:
            b = self.u8()
            result |= (b & 0x7F) << shift
            if not (b & 0x80):
                return result
            shift += 7

    def string(self):
        n = self.varint()
        s = self.d[self.p : self.p + n].decode("utf-8")
        self.p += n
        return s


def read_xnb_dict(path: str) -> dict:
    raw = Path(path).read_bytes()
    assert raw[:3] == b"XNB", f"{path} 不是 XNB"
    flags = raw[5]
    if flags & 0x40:  # LZ4
        decomp_size = struct.unpack_from("<I", raw, 10)[0]
        data = lz4.block.decompress(raw[14:], uncompressed_size=decomp_size)
    elif flags & 0x80:
        raise NotImplementedError("LZX 压缩暂不支持")
    else:
        data = raw[10:]

    r = R(data)
    reader_count = r.varint()
    readers = []
    for _ in range(reader_count):
        readers.append(r.string())
        r.i32()  # version
    r.varint()  # shared resources
    type_id = r.varint()
    assert "DictionaryReader" in readers[type_id - 1], f"顶层不是字典: {readers}"
    count = r.i32()
    out = {}
    for _ in range(count):
        r.varint()  # key 的 type id（StringReader）
        k = r.string()
        r.varint()  # value 的 type id
        v = r.string()
        out[k] = v
    return out


if __name__ == "__main__":
    src, dest = sys.argv[1], sys.argv[2]
    d = read_xnb_dict(src)
    Path(dest).write_text(
        json.dumps({"content": d}, ensure_ascii=False, indent=1), "utf-8"
    )
    print(f"{Path(src).name}: {len(d)} 词条 → {dest}")
