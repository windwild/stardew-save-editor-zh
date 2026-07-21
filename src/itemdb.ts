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
  /** Object 为字符串（Basic/Minerals…）；Weapon 为数字（0剑 1匕首 2棍棒 4弹弓） */
  type?: string | number;
  spriteIndex?: number;
  menuSpriteIndex?: number; // Tool 专用：菜单图标帧
  texture?: string;
  // Weapon 专属数值（来自 Data/Weapons.xnb）
  minDamage?: number;
  maxDamage?: number;
  knockback?: number;
  speed?: number;
  precision?: number;
  defense?: number;
  areaOfEffect?: number;
  critChance?: number;
  critMultiplier?: number;
  // 穿戴类专属（codegen 补丁产出）
  hairDrawType?: number; // Hat：0 全发 / 1 遮挡 / 2 隐藏
  ignoreHairstyleOffset?: boolean; // Hat
  immunity?: number; // Boots
  colorIndex?: number; // Boots
  canBeDyed?: boolean; // Shirt/Pants
  isPrismatic?: boolean;
  defaultColor?: string; // Pants："R G B"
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

/** 世界残骸/任务物品等玩家无法正常持有的类型，不进物品选择器 */
const HIDDEN_TYPES = new Set(["Litter", "Quest", "asdf", "interactive"]);
/** 个别遗留废弃物品（如未使用的 Lumber） */
const HIDDEN_KEYS = new Set(["Object:30"]);

function isObtainable(v: ItemInfo): boolean {
  if (v._type === "Object" && typeof v.type === "string" && HIDDEN_TYPES.has(v.type))
    return false;
  if (v._type === "Tool" && !(v._key in TOOL_ADD)) return false; // 垃圾桶等走玩家字段
  return !HIDDEN_KEYS.has(`${v._type}:${v._key}`);
}

export function searchItems(
  query: string,
  types: ItemInfo["_type"][],
  limit = 80,
): { results: ItemInfo[]; total: number } {
  const q = query.trim().toLowerCase();
  const results: ItemInfo[] = [];
  let total = 0;
  for (const [name, v] of entries) {
    if (!types.includes(v._type)) continue;
    if (!isObtainable(v)) continue;
    if (
      q &&
      !name.toLowerCase().includes(q) &&
      !v._key.toLowerCase().includes(q) &&
      !displayNameOf(v).includes(query.trim())
    )
      continue;
    total++;
    if (results.length < limit) results.push(v);
  }
  return { results, total };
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
  clothesType?: string,
): ItemInfo | undefined {
  const t = saveXsiType ?? "Object";
  let dbType: string;
  if (t === "Object" || t === "ColoredObject")
    dbType = bigCraftable ? "BigCraftable" : "Object";
  else if (t === "Ring" || t === "CombinedRing")
    dbType = "Object"; // 戒指的数据在 Objects 表里（如 Glow Ring = Object:517）
  else if (t === "MeleeWeapon" || t === "Slingshot") dbType = "Weapon";
  else if (
    ["Axe", "Hoe", "Pickaxe", "WateringCan", "FishingRod", "Pan", "Wand", "MilkPail", "Shears", "GenericTool"].includes(t)
  )
    dbType = "Tool";
  else if (t === "Clothing") dbType = clothesType === "PANTS" ? "Pants" : "Shirt";
  else dbType = t; // Hat/Boots/Trinket/Furniture…
  return byTypeKey.get(`${dbType}:${itemId}`);
}

/** Tool 的菜单图标帧：menuSpriteIndex 为 -1 时表示沿用 spriteIndex（数据表哨兵值） */
function toolMenuIndex(info: ItemInfo): number | undefined {
  const m = info.menuSpriteIndex;
  return m !== undefined && m >= 0 ? m : info.spriteIndex;
}

/** 计算物品图标在精灵表上的裁切区域；未知类型返回 null（UI 显示兜底字符）。 */
export function spriteRect(info: ItemInfo): SpriteRect | null {
  // Tool 的 spriteIndex 是游戏内挥动动画帧，菜单图标要用 menuSpriteIndex
  const idx =
    (info._type === "Tool" ? toolMenuIndex(info) : undefined) ??
    info.spriteIndex ??
    Number(info._key);
  if (!Number.isFinite(idx) || idx < 0) return null;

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
    case "Shirt":
      // shirts.png 左半 128px 为男性帧：每件 8×8，16 件一行，行高 32（四方向）
      return {
        sheet: "shirts.png",
        x: (idx % 16) * 8,
        y: Math.floor(idx / 16) * 32,
        w: 8,
        h: 8,
      };
    case "Pants":
      // pants.png 每条裤子占 192×688 大块，物品图标位于块内 (0, 672) 的 16×16
      return {
        sheet: "pants.png",
        x: (idx % 10) * 192,
        y: Math.floor(idx / 10) * 688 + 672,
        w: 16,
        h: 16,
      };
    default:
      return null; // Furniture/Mannequin 用兜底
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

/**
 * 武器模板——取自真实存档（KKK 毕业档）的镰刀节点，字段顺序与游戏一致。
 * swingTicker 归零；三个 tile index 字段一律用 spriteIndex。
 */
const WEAPON_TEMPLATE =
  '<Item xsi:type="MeleeWeapon"><isLostItem>false</isLostItem><category>-98</category><hasBeenInInventory>true</hasBeenInInventory><name>__NAME__</name><itemId>__ID__</itemId><specialItem>false</specialItem><isRecipe>false</isRecipe><quality>0</quality><stack>1</stack><SpecialVariable>0</SpecialVariable><initialParentTileIndex>__TILE__</initialParentTileIndex><currentParentTileIndex>__TILE__</currentParentTileIndex><indexOfMenuItemView>__TILE__</indexOfMenuItemView><instantUse>false</instantUse><isEfficient>false</isEfficient><animationSpeedModifier>1</animationSpeedModifier><swingTicker>0</swingTicker><upgradeLevel>0</upgradeLevel><numAttachmentSlots>0</numAttachmentSlots><attachments /><InitialParentTileIndex>__TILE__</InitialParentTileIndex><IndexOfMenuItemView>__TILE__</IndexOfMenuItemView><InstantUse>false</InstantUse><IsEfficient>false</IsEfficient><AnimationSpeedModifier>1</AnimationSpeedModifier><type>__TYPE__</type><minDamage>__MIN__</minDamage><maxDamage>__MAX__</maxDamage><speed>__SPEED__</speed><addedPrecision>__PRECISION__</addedPrecision><addedDefense>__DEFENSE__</addedDefense><addedAreaOfEffect>__AOE__</addedAreaOfEffect><knockback>__KNOCKBACK__</knockback><critChance>__CRITC__</critChance><critMultiplier>__CRITM__</critMultiplier><isOnSpecial>false</isOnSpecial></Item>';

/**
 * 工具通用模板（字段结构取自真实存档的 Pan/Wand/WateringCan/FishingRod 节点）。
 * 占位符在 buildToolXml 里填充；attachments/尾部字段按工具种类拼装。
 */
const TOOL_TEMPLATE =
  '<Item xsi:type="__XSITYPE__"><isLostItem>false</isLostItem><category>-99</category><hasBeenInInventory>true</hasBeenInInventory><name>__NAME__</name><itemId>__ID__</itemId><specialItem>false</specialItem><isRecipe>false</isRecipe><quality>0</quality><stack>1</stack><SpecialVariable>0</SpecialVariable><initialParentTileIndex>__TILE__</initialParentTileIndex><currentParentTileIndex>__TILE__</currentParentTileIndex><indexOfMenuItemView>__MENU__</indexOfMenuItemView><instantUse>__INSTANT__</instantUse><isEfficient>__EFF__</isEfficient><animationSpeedModifier>1</animationSpeedModifier><swingTicker>0</swingTicker><upgradeLevel>__LEVEL__</upgradeLevel><numAttachmentSlots>__SLOTS__</numAttachmentSlots>__ATTACHMENTS__<InitialParentTileIndex>__TILE__</InitialParentTileIndex><IndexOfMenuItemView>__MENU__</IndexOfMenuItemView><InstantUse>__INSTANT__</InstantUse><IsEfficient>__EFF__</IsEfficient><AnimationSpeedModifier>1</AnimationSpeedModifier>__EXTRA__</Item>';

interface ToolAddSpec {
  xsi: string;
  level: number;
  kind: "generic" | "can" | "rod";
  instant?: boolean;
  efficient?: boolean;
}

/** 可添加工具白名单（排除垃圾桶等玩家字段类/废弃条目） */
const TOOL_ADD: Record<string, ToolAddSpec> = (() => {
  const out: Record<string, ToolAddSpec> = {};
  const families: [string, string, ToolAddSpec["kind"]][] = [
    ["Axe", "Axe", "generic"],
    ["Pickaxe", "Pickaxe", "generic"],
    ["Hoe", "Hoe", "generic"],
    ["WateringCan", "WateringCan", "can"],
    ["Pan", "Pan", "generic"],
    ["FishingRod", "FishingRod", "rod"],
  ];
  const FAM: Record<string, (string | null)[]> = {
    Axe: ["Axe", "CopperAxe", "SteelAxe", "GoldAxe", "IridiumAxe"],
    Pickaxe: ["Pickaxe", "CopperPickaxe", "SteelPickaxe", "GoldPickaxe", "IridiumPickaxe"],
    Hoe: ["Hoe", "CopperHoe", "SteelHoe", "GoldHoe", "IridiumHoe"],
    WateringCan: ["WateringCan", "CopperWateringCan", "SteelWateringCan", "GoldWateringCan", "IridiumWateringCan"],
    Pan: [null, "Pan", "SteelPan", "GoldPan", "IridiumPan"],
    FishingRod: ["BambooPole", "TrainingRod", "FiberglassRod", "IridiumRod", "AdvancedIridiumRod"],
  };
  for (const [famKey, xsi, kind] of families) {
    FAM[famKey].forEach((id, level) => {
      if (!id) return;
      out[id] = {
        xsi,
        level,
        kind,
        efficient: id === "AdvancedIridiumRod",
      };
    });
  }
  out["ReturnScepter"] = { xsi: "Wand", level: 0, kind: "generic", instant: true };
  out["MilkPail"] = { xsi: "MilkPail", level: 0, kind: "generic" };
  out["Shears"] = { xsi: "Shears", level: 0, kind: "generic" };
  return out;
})();

/** 喷壶各等级的满水量 */
const WATER_BY_LEVEL = [40, 55, 70, 85, 100];
/** 钓竿各等级的附件槽数（竹竿/训练竿 0、玻璃纤维 1、铱竿 2、高级铱竿 3） */
const ROD_SLOTS = [0, 0, 1, 2, 3];

function buildToolXml(info: ItemInfo): string {
  const spec = TOOL_ADD[info._key];
  if (!spec) throw new Error(`该工具暂不支持添加：${info._key}`);
  const tile = String(info.spriteIndex ?? 0);
  const menu = String(toolMenuIndex(info) ?? 0);
  let slots = 0;
  let attachments = "<attachments />";
  let extra = "";
  if (spec.kind === "can") {
    extra = `<isBottomless>false</isBottomless><WaterLeft>${WATER_BY_LEVEL[spec.level]}</WaterLeft><IsBottomless>false</IsBottomless>`;
  } else if (spec.kind === "rod") {
    slots = ROD_SLOTS[spec.level];
    const nils = spec.level >= 4 ? 3 : 2; // 实测：老式竿恒有 2 个占位，高级铱竿 3 个
    attachments = `<attachments>${'<Object xsi:nil="true" />'.repeat(nils)}</attachments>`;
    extra = "<CastDirection>-1</CastDirection>";
  }
  return TOOL_TEMPLATE.replace("__XSITYPE__", () => spec.xsi)
    .replace("__NAME__", () => esc(info.name))
    .replace("__ID__", () => esc(info._key))
    .replaceAll("__TILE__", tile)
    .replaceAll("__MENU__", menu)
    .replaceAll("__INSTANT__", spec.instant ? "true" : "false")
    .replaceAll("__EFF__", spec.efficient ? "true" : "false")
    .replace("__LEVEL__", () => String(spec.level))
    .replace("__SLOTS__", () => String(slots))
    .replace("__ATTACHMENTS__", () => attachments)
    .replace("__EXTRA__", () => extra);
}

/** 生成可插入的武器 XML。数据 Type 0 在存档里写 3（游戏运行时的默认剑类）。 */
function buildWeaponXml(info: ItemInfo): string {
  if (info.type === 4) throw new Error("弹弓暂不支持添加");
  const saveType = info.type === 0 ? 3 : Number(info.type ?? 3);
  const tile = String(info.spriteIndex ?? 0);
  return WEAPON_TEMPLATE.replace("__NAME__", () => esc(info.name))
    .replace("__ID__", () => esc(info._key))
    .replaceAll("__TILE__", tile)
    .replace("__TYPE__", () => String(saveType))
    .replace("__MIN__", () => String(info.minDamage ?? 1))
    .replace("__MAX__", () => String(info.maxDamage ?? 1))
    .replace("__SPEED__", () => String(info.speed ?? 0))
    .replace("__PRECISION__", () => String(info.precision ?? 0))
    .replace("__DEFENSE__", () => String(info.defense ?? 0))
    .replace("__AOE__", () => String(info.areaOfEffect ?? 0))
    .replace("__KNOCKBACK__", () => String(info.knockback ?? 1))
    .replace("__CRITC__", () => String(info.critChance ?? 0.02))
    .replace("__CRITM__", () => String(info.critMultiplier ?? 3));
}

/** 帽子模板（取自真实存档；skipHairDraw 恒为 false，发型行为由 hairDrawType 控制） */
const HAT_TEMPLATE =
  '<Item xsi:type="Hat"><isLostItem>false</isLostItem><category>-95</category><hasBeenInInventory>true</hasBeenInInventory><name>__NAME__</name><itemId>__ID__</itemId><specialItem>false</specialItem><isRecipe>false</isRecipe><quality>0</quality><stack>1</stack><SpecialVariable>0</SpecialVariable><which xsi:nil="true" /><skipHairDraw>false</skipHairDraw><ignoreHairstyleOffset>__IGNORE__</ignoreHairstyleOffset><hairDrawType>__HAIR__</hairDrawType><isPrismatic>false</isPrismatic></Item>';

function buildHatXml(info: ItemInfo): string {
  return HAT_TEMPLATE.replace("__NAME__", () => esc(info.name))
    .replace("__ID__", () => esc(info._key))
    .replace("__IGNORE__", () => (info.ignoreHairstyleOffset ? "true" : "false"))
    .replace("__HAIR__", () => String(info.hairDrawType ?? 1));
}

/** 靴子模板（取自真实存档；indexInTileSheet = 数字 id） */
const BOOTS_TEMPLATE =
  '<Item xsi:type="Boots"><isLostItem>false</isLostItem><category>-97</category><hasBeenInInventory>true</hasBeenInInventory><name>__NAME__</name><itemId>__ID__</itemId><specialItem>false</specialItem><isRecipe>false</isRecipe><quality>0</quality><stack>1</stack><SpecialVariable>0</SpecialVariable><defenseBonus>__DEF__</defenseBonus><immunityBonus>__IMM__</immunityBonus><indexInTileSheet>__ID__</indexInTileSheet><price>__PRICE__</price><indexInColorSheet>__COLOR__</indexInColorSheet></Item>';

function buildBootsXml(info: ItemInfo): string {
  return BOOTS_TEMPLATE.replaceAll("__ID__", esc(info._key))
    .replace("__NAME__", () => esc(info.name))
    .replace("__DEF__", () => String(info.defense ?? 0))
    .replace("__IMM__", () => String(info.immunity ?? 0))
    .replace("__PRICE__", () => String(info.price ?? 0))
    .replace("__COLOR__", () => String(info.colorIndex ?? 0));
}

/** 饰品模板（取自真实存档；generationSeed 固定值，游戏内可用铁砧重掷词缀） */
const TRINKET_TEMPLATE =
  '<Item xsi:type="Trinket"><isLostItem>false</isLostItem><category>0</category><hasBeenInInventory>true</hasBeenInInventory><name>__NAME__</name><parentSheetIndex>__SPRITE__</parentSheetIndex><itemId>__ID__</itemId><specialItem>false</specialItem><isRecipe>false</isRecipe><quality>0</quality><stack>1</stack><SpecialVariable>0</SpecialVariable><tileLocation><X>0</X><Y>0</Y></tileLocation><owner>0</owner><canBeSetDown>false</canBeSetDown><canBeGrabbed>true</canBeGrabbed><isSpawnedObject>false</isSpawnedObject><questItem>false</questItem><isOn>true</isOn><fragility>0</fragility><price>0</price><edibility>-300</edibility><bigCraftable>false</bigCraftable><setOutdoors>false</setOutdoors><setIndoors>false</setIndoors><readyForHarvest>false</readyForHarvest><showNextIndex>false</showNextIndex><flipped>false</flipped><isLamp>false</isLamp><minutesUntilReady>0</minutesUntilReady><boundingBox><X>0</X><Y>0</Y><Width>0</Width><Height>0</Height><Location><X>0</X><Y>0</Y></Location><Size><X>0</X><Y>0</Y></Size></boundingBox><scale><X>0</X><Y>0</Y></scale><uses>0</uses><destroyOvernight>false</destroyOvernight><displayNameOverrideTemplate><string xsi:nil="true" /></displayNameOverrideTemplate><descriptionSubstitutionTemplates /><trinketMetadata><SerializableDictionaryOfStringString /></trinketMetadata><generationSeed>12345</generationSeed></Item>';

function buildTrinketXml(info: ItemInfo): string {
  return TRINKET_TEMPLATE.replace("__NAME__", () => esc(info.name))
    .replace("__SPRITE__", () => String(info.spriteIndex ?? 0))
    .replace("__ID__", () => esc(info._key));
}

/** 弹弓（Weapon 数据里 type=4，但存档节点是独立的 Slingshot 类，带 1 个弹药槽） */
function buildSlingshotXml(info: ItemInfo): string {
  const tile = String(info.spriteIndex ?? 0);
  return TOOL_TEMPLATE.replace("__XSITYPE__", () => "Slingshot")
    .replace("__NAME__", () => esc(info.name))
    .replace("__ID__", () => esc(info._key))
    .replaceAll("__TILE__", tile)
    .replaceAll("__MENU__", tile)
    .replaceAll("__INSTANT__", "false")
    .replaceAll("__EFF__", "false")
    .replace("__LEVEL__", () => "0")
    .replace("__SLOTS__", () => "1")
    .replace("__ATTACHMENTS__", () => '<attachments><Object xsi:nil="true" /></attachments>')
    .replace("__EXTRA__", () => "");
}

/** 服装模板（取自真实存档；颜色为 BGRA 分量 + PackedValue 打包整数） */
const CLOTHING_TEMPLATE =
  '<Item xsi:type="Clothing"><isLostItem>false</isLostItem><category>-100</category><hasBeenInInventory>true</hasBeenInInventory><name>__NAME__</name><itemId>__ID__</itemId><specialItem>false</specialItem><isRecipe>false</isRecipe><quality>0</quality><stack>1</stack><SpecialVariable>0</SpecialVariable><price>__PRICE__</price><indexInTileSheet>__SPRITE__</indexInTileSheet><indexInTileSheetFemale xsi:nil="true" /><clothesType>__CTYPE__</clothesType><dyeable>__DYE__</dyeable><clothesColor><B>__B__</B><G>__G__</G><R>__R__</R><A>255</A><PackedValue>__PACKED__</PackedValue></clothesColor><isPrismatic>__PRIS__</isPrismatic><Price>__PRICE__</Price></Item>';

function buildClothingXml(info: ItemInfo): string {
  const isPants = info._type === "Pants";
  let r = 255, g = 255, b = 255;
  if (isPants && info.defaultColor) {
    const parts = info.defaultColor.split(" ").map(Number);
    if (parts.length >= 3 && parts.every(Number.isFinite)) [r, g, b] = parts;
  }
  const packed = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  return CLOTHING_TEMPLATE.replace("__NAME__", () => esc(info.name))
    .replace("__ID__", () => esc(info._key))
    .replaceAll("__PRICE__", String(info.price ?? 50))
    .replace("__SPRITE__", () => String(info.spriteIndex ?? 0))
    .replace("__CTYPE__", () => (isPants ? "PANTS" : "SHIRT"))
    .replace("__DYE__", () => (info.canBeDyed ? "true" : "false"))
    .replace("__B__", () => String(b))
    .replace("__G__", () => String(g))
    .replace("__R__", () => String(r))
    .replace("__PACKED__", () => String(packed))
    .replace("__PRIS__", () => (info.isPrismatic ? "true" : "false"));
}

/**
 * 戒指模板（取自真实存档）。戒指数据在 Objects 表里（type="Ring"），
 * 但背包节点必须是 xsi:type="Ring"，用 Object 模板生成的戒指无法佩戴。
 */
const RING_TEMPLATE =
  '<Item xsi:type="Ring"><isLostItem>false</isLostItem><category>-96</category><hasBeenInInventory>true</hasBeenInInventory><name>__NAME__</name><parentSheetIndex>__ID__</parentSheetIndex><itemId>__ID__</itemId><specialItem>false</specialItem><isRecipe>false</isRecipe><quality>0</quality><stack>1</stack><SpecialVariable>0</SpecialVariable><price>__PRICE__</price><indexInTileSheet xsi:nil="true" /></Item>';

function buildRingXml(info: ItemInfo): string {
  return RING_TEMPLATE.replaceAll("__ID__", esc(info._key))
    .replace("__NAME__", () => esc(info.name))
    .replace("__PRICE__", () => String(info.price ?? 0));
}

/** 生成可插入背包的新物品 XML。 */
export function buildItemXml(info: ItemInfo, stack: number, quality: number): string {
  if (info._type === "Weapon")
    return info.type === 4 ? buildSlingshotXml(info) : buildWeaponXml(info);
  if (info._type === "Tool") return buildToolXml(info);
  if (info._type === "Hat") return buildHatXml(info);
  if (info._type === "Boots") return buildBootsXml(info);
  if (info._type === "Trinket") return buildTrinketXml(info);
  if (info._type === "Shirt" || info._type === "Pants") return buildClothingXml(info);
  if (info._type === "Object" && info.type === "Ring") return buildRingXml(info);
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
    .replace("__TYPE__", () => esc(String(info.type ?? (bc ? "Crafting" : "Basic"))))
    .replace("__PRICE__", () => String(info.price ?? 0))
    .replace("__EDIBILITY__", () => String(info.edibility ?? -300))
    .replace("__BC__", () => (bc ? "true" : "false"));
}
