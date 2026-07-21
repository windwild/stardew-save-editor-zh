/**
 * XML 层：负责存档的解析、序列化与保真。
 *
 * 核心原则（见 stardew/save-format-notes.md §7 红线清单）：
 * - 只做 DOM 局部修改，未编辑的节点原样保留
 * - 不重排元素顺序；新增节点一律克隆真实存档的模板
 * - 输出 UTF-8 带 BOM、单行、与 .NET XmlSerializer 风格对齐
 */

export const XSI = "http://www.w3.org/2001/XMLSchema-instance";

const XML_DECL = '<?xml version="1.0" encoding="utf-8"?>';

/** 解析存档文本（BOM 已由 TextDecoder 去除）。解析失败抛错。 */
export function parseXml(text: string): XMLDocument {
  const doc = new DOMParser().parseFromString(text, "text/xml");
  const err = doc.querySelector("parsererror");
  if (err) throw new Error(`XML 解析失败：${err.textContent?.slice(0, 200)}`);
  return doc;
}

/**
 * 序列化为与游戏一致的文本。
 * 浏览器 XMLSerializer 与 .NET 的三处风格差异在这里抹平：
 * - .NET 自闭合标签是 `<tag />`（带空格），浏览器是 `<tag/>`
 * - .NET 在文本节点中不转义 `>`，浏览器会写成 `&gt;`
 * - 浏览器不输出 XML 声明头
 * `&gt;` 的全局回替是安全的：文本中真正的字面量 "&gt;" 会被双重转义为
 * "&amp;gt;"，其中不含 "&gt;" 子串，不会误伤。
 */
const XSI_DECL = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
const XSD_DECL = 'xmlns:xsd="http://www.w3.org/2001/XMLSchema"';

export function serializeXml(doc: XMLDocument): string {
  let s = new XMLSerializer().serializeToString(doc);
  s = s.replaceAll("/>", " />").replaceAll("&gt;", ">");
  // 部分引擎会重排根元素的命名空间声明顺序（用户实测），
  // 规范化为 .NET XmlSerializer 的顺序：xsi 在前、xsd 在后
  for (const root of ["SaveGame", "Farmer"]) {
    s = s.replace(
      `<${root} ${XSD_DECL} ${XSI_DECL}>`,
      `<${root} ${XSI_DECL} ${XSD_DECL}>`,
    );
  }
  if (!s.startsWith("<?xml")) s = XML_DECL + s;
  return s;
}

/** 序列化并编码为下载用字节（前置 BOM）。 */
export function toSaveBytes(text: string): Uint8Array {
  return new TextEncoder().encode("\uFEFF" + text);
}

// ---------- 元素读写小工具 ----------

/** 取直接子元素（不递归），按标签名。 */
export function child(el: Element, tag: string): Element | null {
  for (const c of el.children) if (c.tagName === tag) return c;
  return null;
}

export function children(el: Element, tag: string): Element[] {
  const out: Element[] = [];
  for (const c of el.children) if (c.tagName === tag) out.push(c);
  return out;
}

export function text(el: Element | null, tag: string): string {
  if (!el) return "";
  const c = child(el, tag);
  return c?.textContent ?? "";
}

export function num(el: Element | null, tag: string, fallback = 0): number {
  const t = text(el, tag);
  if (t.trim() === "") return fallback; // 字段缺失或为空时 Number("")===0 会吞掉 fallback
  const n = Number(t);
  return Number.isFinite(n) ? n : fallback;
}

/** 写入子元素文本。子元素必须已存在（我们不凭空创建标量字段，避免顺序问题）。 */
export function setText(el: Element, tag: string, value: string): boolean {
  const c = child(el, tag);
  if (!c) return false;
  c.textContent = value;
  return true;
}

export function setNum(el: Element, tag: string, value: number): boolean {
  return setText(el, tag, String(Math.trunc(value)));
}

// ---------- xsi 属性 ----------

export function xsiType(el: Element): string | null {
  return el.getAttributeNS(XSI, "type") ?? el.getAttribute("xsi:type");
}

export function isNil(el: Element): boolean {
  return (
    el.getAttributeNS(XSI, "nil") === "true" ||
    el.getAttribute("xsi:nil") === "true"
  );
}

/** 创建一个空槽位 `<Item xsi:nil="true" />`。 */
export function makeNilItem(doc: XMLDocument): Element {
  const el = doc.createElement("Item");
  el.setAttributeNS(XSI, "xsi:nil", "true");
  return el;
}

/**
 * 把一段模板 XML 解析后导入目标文档。
 * 模板包在一个声明了 xmlns:xsi 的临时根里，保证前缀可解析。
 */
export function importTemplate(doc: XMLDocument, templateXml: string): Element {
  const wrapped = `<root xmlns:xsi="${XSI}">${templateXml}</root>`;
  const tplDoc = parseXml(wrapped);
  const el = tplDoc.documentElement.firstElementChild;
  if (!el) throw new Error("模板为空");
  return doc.importNode(el, true) as Element;
}

// ---------- 保真自检 ----------

export interface DiffResult {
  equal: boolean;
  /** 第一处差异的上下文（各截 80 字符） */
  detail?: string;
}

/** 逐字符比对原文与导出结果，定位第一处差异。 */
export function compareText(original: string, exported: string): DiffResult {
  if (original === exported) return { equal: true };
  const len = Math.min(original.length, exported.length);
  let i = 0;
  while (i < len && original[i] === exported[i]) i++;
  const ctx = (s: string) =>
    s.slice(Math.max(0, i - 80), i) + "▶" + s.slice(i, i + 80);
  return {
    equal: false,
    detail:
      `长度 原=${original.length} 导出=${exported.length}，首个差异在第 ${i} 字符\n` +
      `原文……${ctx(original)}……\n导出……${ctx(exported)}……`,
  };
}
