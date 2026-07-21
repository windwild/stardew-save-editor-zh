/**
 * 物品数据库：加载 colecrouter/stardew-save-editor 生成的 iteminfo.json
 * （MIT，见 THIRD-PARTY.md），提供检索、图标裁切与「新增物品」模板。
 */

export interface ItemInfo {
  _type:
    | "Object"
    | "BigCraftable"
    | "Boots"
    | "Shirt"
    | "Pants"
    | "Furniture"
    | "Hat"
    | "Weapon"
    | "Tool"
    | "Trinket"
    | "Mannequin";
  _key: string; // 即 itemId（不带 (O)/(BC) 前缀）
  name: string;
  price?: number;
  category?: number;
  edibility?: number;
  type?: string; // Object 的 <type>，如 Basic/Minerals
  spriteIndex?: number;
  menuSpriteIndex?: number; // Tool 专用：菜单图标帧
  texture?: string;
}

export interface SpriteRect {
  sheet: string; // public/assets/ 下的文件名
  x: number;
  y: number;
  w: number;
  h: number;
}

let entries: [string, ItemInfo][] = [];
let sheetSizes = new Map<string, { width: number; height: number }>();
/** `${_type}:${_key}` → info */
const byTypeKey = new Map<string, ItemInfo>();
let zhItems = new Map<string, string>();
let zhNpcs = new Map<string, string>();
let zhEnchants = new Map<string, string>();

/** 部署基路径（支持子路径部署，如 GitHub Pages 项目页） */
export const BASE = import.meta.env.BASE_URL;

export async function loadItemDb(): Promise<void> {
  const [info, dims] = await Promise.all([
    fetch(`${BASE}data/iteminfo.json`).then((r) => r.json()),
    fetch(`${BASE}data/dimensions.json`).then((r) => r.json()),
  ]);
  entries = info as [string, ItemInfo][];
  sheetSizes = new Map(dims as [string, { width: number; height: number }][]);
  byTypeKey.clear();
  for (const [, v] of entries) byTypeKey.set(`${v._type}:${v._key}`, v);
  // 中文名映射（可选文件，加载失败不影响主功能）
  try {
    const zh = await fetch(`${BASE}data/zh-names.json`).then((r) => r.json());
    zhItems = new Map(Object.entries(zh.items as Record<string, string>));
    zhNpcs = new Map(Object.entries(zh.npcs as Record<string, string>));
    if (zh.enchants)
      zhEnchants = new Map(Object.entries(zh.enchants as Record<string, string>));
  } catch {
    /* 保持英文 */
  }
}

/** 附魔类名 → 中文名（如 HaymakerEnchantment → 干草收割机） */
export function enchantName(className: string): string {
  return zhEnchants.get(className) ?? className.replace(/Enchantment$/, "");
}

/** 物品显示名：优先中文 */
export function displayNameOf(info: ItemInfo): string {
  return zhItems.get(`${info._type}:${info._key}`) ?? info.name;
}

export function findByTypeKey(type: string, key: string): ItemInfo | undefined {
  return byTypeKey.get(`${type}:${key}`);
}

// ---------- 配方数据 ----------
export interface RecipeDef {
  key: string; // 配方内部名（存档 cookingRecipes/craftingRecipes 的键）
  product: string; // 产物 itemId
  bc: boolean; // 产物是否大型设备
}

let recipeData: { crafting: RecipeDef[]; cooking: RecipeDef[] } = {
  crafting: [],
  cooking: [],
};

export async function loadRecipes(): Promise<void> {
  try {
    recipeData = await fetch(`${BASE}data/recipes.json`).then((r) => r.json());
  } catch {
    /* 配方页降级为空 */
  }
}

export function getRecipes(kind: "cooking" | "crafting"): RecipeDef[] {
  return recipeData[kind];
}

/** 配方的展示信息：优先用产物的中文名与图标 */
export function recipeDisplay(def: RecipeDef): { name: string; info?: ItemInfo } {
  const info = findByTypeKey(def.bc ? "BigCraftable" : "Object", def.product);
  return { name: info ? displayNameOf(info) : def.key, info };
}

/** NPC 显示名：优先中文 */
export function npcName(en: string): string {
  return zhNpcs.get(en) ?? en;
}

export function sheetSize(
  sheet: string,
): { width: number; height: number } | undefined {
  return sheetSizes.get(sheet);
}

export function searchItems(
  query: string,
  types: ItemInfo["_type"][],
  limit = 60,
): ItemInfo[] {
  const q = query.trim().toLowerCase();
  const out: ItemInfo[] = [];
  for (const [name, v] of entries) {
    if (!types.includes(v._type)) continue;
    if (
      q &&
      !name.toLowerCase().includes(q) &&
      !v._key.toLowerCase().includes(q) &&
      !displayNameOf(v).includes(query.trim())
    )
      continue;
    out.push(v);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 把存档里的 Item 元素对应到数据库条目。
 * 存档的 xsi:type → 数据库 _type 的映射关系：
 * - Object + <bigCraftable>true</bigCraftable> → BigCraftable
 * - MeleeWeapon → Weapon；Axe/Hoe/Pickaxe/… → Tool
 */
export function lookupItem(
  saveXsiType: string | null,
  itemId: string,
  bigCraftable: boolean,
): ItemInfo | undefined {
  const t = saveXsiType ?? "Object";
  let dbType: string;
  if (t === "Object" || t === "ColoredObject")
    dbType = bigCraftable ? "BigCraftable" : "Object";
  else if (t === "Ring" || t === "CombinedRing")
    dbType = "Object"; // 戒指的数据在 Objects 表里（如 Glow Ring = Object:517）
  else if (t === "MeleeWeapon") dbType = "Weapon";
  else if (
    ["Axe", "Hoe", "Pickaxe", "WateringCan", "FishingRod", "Pan", "Wand", "MilkPail", "Shears", "GenericTool"].includes(t)
  )
    dbType = "Tool";
  else if (t === "Clothing") dbType = "Shirt"; // 粗略；裤子会 miss，走兜底
  else dbType = t; // Hat/Boots/Trinket/Furniture…
  return byTypeKey.get(`${dbType}:${itemId}`);
}

/** 计算物品图标在精灵表上的裁切区域；未知类型返回 null（UI 显示兜底字符）。 */
export function spriteRect(info: ItemInfo): SpriteRect | null {
  // Tool 的 spriteIndex 是游戏内挥动动画帧，菜单图标要用 menuSpriteIndex
  const idx =
    (info._type === "Tool" ? info.menuSpriteIndex : undefined) ??
    info.spriteIndex ??
    Number(info._key);
  if (!Number.isFinite(idx)) return null;

  const grid = (sheet: string, tw: number, th: number, rowH = th): SpriteRect | null => {
    const size = sheetSizes.get(sheet);
    if (!size) return null;
    const perRow = Math.floor(size.width / tw);
    return {
      sheet,
      x: (idx % perRow) * tw,
      y: Math.floor(idx / perRow) * rowH,
      w: tw,
      h: th,
    };
  };

  switch (info._type) {
    case "Object":
      return grid(info.texture ?? "springobjects.png", 16, 16);
    case "Boots":
      return grid("springobjects.png", 16, 16);
    case "BigCraftable":
      return grid(info.texture ?? "Craftables.png", 16, 32);
    case "Weapon":
    case "Tool":
    case "Trinket":
    case "Mannequin":
      return info.texture ? grid(info.texture, 16, 16) : null;
    case "Hat":
      // hats.png 每顶帽子 20×20，四方向纵向排列，取朝下的第一帧
      return grid("hats.png", 20, 20, 80);
    default:
      return null; // Shirt/Pants/Furniture 先用兜底
  }
}

/**
 * 「新增物品」的 Object 模板——从真实存档（1.6.15.1）的铜锭原样提取，
 * 字段顺序与游戏 XmlSerializer 输出一致，勿调整。
 * 占位符：__NAME__ __PSI__ __ID__ __QUALITY__ __STACK__ __TYPE__
 * __CATEGORY__ __PRICE__ __EDIBILITY__ __BC__
 */
const OBJECT_TEMPLATE =
  '<Item xsi:type="Object"><isLostItem>false</isLostItem><category>__CATEGORY__</category><hasBeenInInventory>true</hasBeenInInventory><name>__NAME__</name>__PSI__<itemId>__ID__</itemId><specialItem>false</specialItem><isRecipe>false</isRecipe><quality>__QUALITY__</quality><stack>__STACK__</stack><SpecialVariable>0</SpecialVariable><tileLocation><X>0</X><Y>0</Y></tileLocation><owner>0</owner><type>__TYPE__</type><canBeSetDown>true</canBeSetDown><canBeGrabbed>true</canBeGrabbed><isSpawnedObject>false</isSpawnedObject><questItem>false</questItem><isOn>true</isOn><fragility>0</fragility><price>__PRICE__</price><edibility>__EDIBILITY__</edibility><bigCraftable>__BC__</bigCraftable><setOutdoors>false</setOutdoors><setIndoors>false</setIndoors><readyForHarvest>false</readyForHarvest><showNextIndex>false</showNextIndex><flipped>false</flipped><isLamp>false</isLamp><minutesUntilReady>0</minutesUntilReady><boundingBox><X>0</X><Y>0</Y><Width>0</Width><Height>0</Height><Location><X>0</X><Y>0</Y></Location><Size><X>0</X><Y>0</Y></Size></boundingBox><scale><X>0</X><Y>0</Y></scale><uses>0</uses><destroyOvernight>false</destroyOvernight></Item>';

const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** 生成可插入背包的新物品 XML（仅支持 Object / BigCraftable）。 */
export function buildItemXml(info: ItemInfo, stack: number, quality: number): string {
  if (info._type !== "Object" && info._type !== "BigCraftable")
    throw new Error(`暂不支持新增 ${info._type} 类型物品`);
  const bc = info._type === "BigCraftable";
  const numericId = /^\d+$/.test(info._key);
  // 一律用函数形式替换，避免替换串中的 $& 等模式被展开
  return OBJECT_TEMPLATE.replace("__PSI__", () =>
    numericId ? `<parentSheetIndex>${info._key}</parentSheetIndex>` : "",
  )
    .replace("__CATEGORY__", () => String(info.category ?? (bc ? -9 : 0)))
    .replace("__NAME__", () => esc(info.name))
    .replace("__ID__", () => esc(info._key))
    .replace("__QUALITY__", () => String(quality))
    .replace("__STACK__", () => String(stack))
    .replace("__TYPE__", () => esc(info.type ?? (bc ? "Crafting" : "Basic")))
    .replace("__PRICE__", () => String(info.price ?? 0))
    .replace("__EDIBILITY__", () => String(info.edibility ?? -300))
    .replace("__BC__", () => (bc ? "true" : "false"));
}
