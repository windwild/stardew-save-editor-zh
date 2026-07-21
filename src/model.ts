/**
 * 存档模型：包装已解析的 XMLDocument，暴露类型化的读写接口。
 * 所有写操作都是对原 DOM 的局部修改。
 */

import {
  child,
  children,
  compareText,
  type DiffResult,
  importTemplate,
  isNil,
  makeNilItem,
  num,
  parseXml,
  serializeXml,
  setNum,
  setText,
  text,
  toSaveBytes,
  xsiType,
} from "./xml";
import { buildItemXml, type ItemInfo, lookupItem } from "./itemdb";

export const SKILLS = [
  { key: "farmingLevel", xpIndex: 0, label: "耕种" },
  { key: "fishingLevel", xpIndex: 1, label: "钓鱼" },
  { key: "foragingLevel", xpIndex: 2, label: "采集" },
  { key: "miningLevel", xpIndex: 3, label: "采矿" },
  { key: "combatLevel", xpIndex: 4, label: "战斗" },
] as const;

/** 升到 1~10 级所需累计经验 */
export const XP_TABLE = [100, 380, 770, 1300, 2150, 3300, 4800, 6900, 10000, 15000];

export const QUALITIES = [
  { value: 0, label: "普通" },
  { value: 1, label: "银星" },
  { value: 2, label: "金星" },
  { value: 4, label: "铱星" },
] as const;

const LOC_ZH: Record<string, string> = {
  Farm: "农场",
  FarmHouse: "农舍",
  IslandFarmHouse: "姜岛农舍",
  Greenhouse: "温室",
  Cellar: "地窖",
  Forest: "煤渣森林",
  Town: "鹈鹕镇",
  Beach: "海滩",
  Mountain: "山岭",
  Desert: "沙漠",
  BusStop: "巴士站",
  Backwoods: "后山",
  Railroad: "铁路",
  IslandWest: "姜岛西部",
  IslandNorth: "姜岛北部",
  IslandSouth: "姜岛南部",
  IslandEast: "姜岛东部",
};

const BUILDING_ZH: Record<string, string> = {
  Shed: "棚屋",
  "Big Shed": "大棚屋",
  Barn: "牲口棚",
  "Big Barn": "大牲口棚",
  "Deluxe Barn": "豪华牲口棚",
  Coop: "鸡舍",
  "Big Coop": "大鸡舍",
  "Deluxe Coop": "豪华鸡舍",
  Cabin: "小屋",
  "Slime Hutch": "史莱姆小屋",
  Greenhouse: "温室",
};

export interface SlotView {
  index: number;
  empty: boolean;
  el?: Element;
  xsiType?: string | null;
  name?: string;
  itemId?: string;
  stack?: number;
  quality?: number | null; // null = 该类型无 quality 字段
  bigCraftable?: boolean;
  dbInfo?: ItemInfo;
}

export interface FriendView {
  npc: string;
  points: number;
  hearts: number;
  status: string;
  el: Element; // <Friendship>
}

const INT32_MAX = 2_147_483_647;
/** 游戏对金钱的钳制值（实测：超过后游戏内会被压回） */
const MONEY_CAP = 99_999_999;
const clampInt = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, Math.trunc(Number.isFinite(v) ? v : lo)));

/** 把一个非空 <Item> 元素解析成视图（背包与箱子共用） */
export function parseSlot(el: Element, index: number): SlotView {
  const t = xsiType(el);
  const bigCraftable = text(el, "bigCraftable") === "true";
  const itemId = text(el, "itemId");
  const qEl = child(el, "quality");
  const clothesType = t === "Clothing" ? text(el, "clothesType") : undefined;
  return {
    index,
    empty: false,
    el,
    xsiType: t,
    name: text(el, "name"),
    itemId,
    stack: num(el, "stack", 1),
    quality: qEl ? Number(qEl.textContent) : null,
    bigCraftable,
    dbInfo: lookupItem(t, itemId, bigCraftable, clothesType),
  };
}

export function setSlotStack(slot: SlotView, v: number) {
  if (slot.el) setNum(slot.el, "stack", clampInt(v, 1, 999));
}
export function setSlotQuality(slot: SlotView, v: number) {
  if (!slot.el || slot.quality === null) return;
  if (![0, 1, 2, 4].includes(v)) return; // 红线：品质只有 0/1/2/4
  setNum(slot.el, "quality", v);
}

// ---------- 工具升级与附魔 ----------

/** 每个工具族按 upgradeLevel 索引的 itemId（null = 该级不存在） */
export const TOOL_FAMILIES: Record<string, (string | null)[]> = {
  Axe: ["Axe", "CopperAxe", "SteelAxe", "GoldAxe", "IridiumAxe"],
  Pickaxe: ["Pickaxe", "CopperPickaxe", "SteelPickaxe", "GoldPickaxe", "IridiumPickaxe"],
  Hoe: ["Hoe", "CopperHoe", "SteelHoe", "GoldHoe", "IridiumHoe"],
  WateringCan: [
    "WateringCan",
    "CopperWateringCan",
    "SteelWateringCan",
    "GoldWateringCan",
    "IridiumWateringCan",
  ],
  Pan: [null, "Pan", "SteelPan", "GoldPan", "IridiumPan"],
  FishingRod: ["BambooPole", "TrainingRod", "FiberglassRod", "IridiumRod", "AdvancedIridiumRod"],
};

/** 根据槽位当前 itemId 找到所属工具族；找不到返回 null */
export function toolFamilyOf(slot: SlotView): { family: string; level: number } | null {
  const id = slot.itemId ?? "";
  for (const [family, ids] of Object.entries(TOOL_FAMILIES)) {
    const level = ids.indexOf(id);
    if (level >= 0) return { family, level };
  }
  return null;
}

/**
 * 升级工具：itemId / name / upgradeLevel 三处必须一起改
 * （实测：铱斧的 itemId 是 "IridiumAxe"、name 是 "Iridium Axe"）。
 * enName 由调用方从物品库查（Tool:<新itemId> 的英文名）。
 */
export function setToolLevel(slot: SlotView, family: string, level: number, enName: string): boolean {
  const el = slot.el;
  const targetId = TOOL_FAMILIES[family]?.[level];
  if (!el || !targetId) return false;
  setText(el, "itemId", targetId);
  setText(el, "name", enName);
  setNum(el, "upgradeLevel", level);
  return true;
}

export interface EnchantView {
  el: Element;
  className: string; // 如 HaymakerEnchantment
  level: number | null; // 宝石/词缀附魔的 <level>
}

export function listEnchantments(slot: SlotView): EnchantView[] {
  if (!slot.el) return [];
  return children(slot.el, "enchantments").map((el) => {
    const lvEl = child(el, "level");
    return {
      el,
      className: xsiType(el) ?? "?",
      level: lvEl ? Number(lvEl.textContent) : null,
    };
  });
}

/**
 * 添加附魔：插入位置紧跟现有附魔之后；没有附魔时插在 <attachments> 之后
 * （实测锚点：attachments → enchantments* → InitialParentTileIndex）。
 */
export function addEnchantment(slot: SlotView, className: string): boolean {
  const itemEl = slot.el;
  if (!itemEl) return false;
  if (listEnchantments(slot).some((e) => e.className === className)) return false;
  const doc = itemEl.ownerDocument as XMLDocument;
  const el = doc.createElement("enchantments");
  el.setAttributeNS("http://www.w3.org/2001/XMLSchema-instance", "xsi:type", className);
  const existing = children(itemEl, "enchantments");
  const anchor = existing[existing.length - 1] ?? child(itemEl, "attachments");
  if (!anchor) return false;
  anchor.after(el);
  return true;
}

export function removeEnchantment(e: EnchantView) {
  e.el.remove();
}

/** 一个可编辑的物品容器（箱子/冰箱/小冰箱） */
export class Container {
  constructor(
    readonly id: string,
    readonly label: string,
    readonly kind: "chest" | "fridge" | "minifridge",
    readonly capacity: number,
    private readonly itemsEl: Element,
  ) {}

  /** 实际物品（跳过 nil 占位；真实存档的箱子/冰箱列表常含 nil 空洞） */
  items(): SlotView[] {
    return children(this.itemsEl, "Item")
      .filter((el) => !isNil(el))
      .map((el, i) => parseSlot(el, i));
  }

  get count(): number {
    return this.items().length;
  }

  /**
   * 新物品优先填充第一个 nil 空洞（游戏保留物品摆放位置，尾部追加会
   * 超出箱子格数、进游戏后拿不到）；没有空洞时才追加，且以总条目数
   * （含 nil）判断容量。
   */
  addItem(info: ItemInfo, stack: number, quality: number) {
    const doc = this.itemsEl.ownerDocument as XMLDocument;
    const el = importTemplate(doc, buildItemXml(info, stack, quality));
    const slots = children(this.itemsEl, "Item");
    const hole = slots.find((s) => isNil(s));
    if (hole) {
      hole.replaceWith(el);
      return;
    }
    if (slots.length >= this.capacity)
      throw new Error(`容器已满（${this.capacity} 格上限）`);
    this.itemsEl.appendChild(el);
  }

  /** 删除 = 置为 nil 占位，不改变其余物品在游戏内的格子位置 */
  removeItem(slot: SlotView) {
    if (!slot.el) return;
    const doc = this.itemsEl.ownerDocument as XMLDocument;
    slot.el.replaceWith(makeNilItem(doc));
  }
}

/** 一个可编辑的玩家（主玩家或联机农工） */
export class Farmer {
  constructor(
    readonly el: Element,
    readonly isHost: boolean,
  ) {}

  get name(): string {
    return text(this.el, "name");
  }
  get farmName(): string {
    return text(this.el, "farmName");
  }

  // ----- 标量 -----
  get money(): number {
    return num(this.el, "money");
  }
  set money(v: number) {
    setNum(this.el, "money", clampInt(v, 0, MONEY_CAP));
  }
  get qiGems(): number {
    return num(this.el, "qiGems");
  }
  set qiGems(v: number) {
    setNum(this.el, "qiGems", clampInt(v, 0, 999_999));
  }
  get clubCoins(): number {
    return num(this.el, "clubCoins");
  }
  set clubCoins(v: number) {
    setNum(this.el, "clubCoins", clampInt(v, 0, INT32_MAX));
  }
  get maxStamina(): number {
    return num(this.el, "maxStamina");
  }
  set maxStamina(v: number) {
    setNum(this.el, "maxStamina", clampInt(v, 1, 9999));
  }
  get maxHealth(): number {
    return num(this.el, "maxHealth");
  }
  set maxHealth(v: number) {
    setNum(this.el, "maxHealth", clampInt(v, 1, 9999));
  }

  setName(v: string) {
    if (v.trim()) setText(this.el, "name", v.trim());
  }
  setFarmName(v: string) {
    if (v.trim()) setText(this.el, "farmName", v.trim());
  }

  // ----- 技能 -----
  skillLevel(key: string): number {
    return num(this.el, key);
  }
  setSkillLevel(key: string, v: number) {
    setNum(this.el, key, clampInt(v, 0, 10));
  }
  xp(index: number): number {
    const xpEl = child(this.el, "experiencePoints");
    if (!xpEl) return 0;
    const ints = children(xpEl, "int");
    return Number(ints[index]?.textContent ?? 0);
  }
  setXp(index: number, v: number) {
    const xpEl = child(this.el, "experiencePoints");
    if (!xpEl) return;
    const ints = children(xpEl, "int");
    const target = ints[index];
    if (target) target.textContent = String(clampInt(v, 0, 999_999));
  }

  // ----- 背包 -----
  private itemsEl(): Element | null {
    return child(this.el, "items");
  }

  get maxItems(): number {
    return num(this.el, "maxItems", 12);
  }

  slots(): SlotView[] {
    const itemsEl = this.itemsEl();
    if (!itemsEl) return [];
    return children(itemsEl, "Item").map((el, index) =>
      isNil(el) ? ({ index, empty: true } as SlotView) : parseSlot(el, index),
    );
  }

  setStack(slot: SlotView, v: number) {
    setSlotStack(slot, v);
  }
  setQuality(slot: SlotView, v: number) {
    setSlotQuality(slot, v);
  }
  deleteItem(slot: SlotView) {
    if (!slot.el) return;
    const doc = slot.el.ownerDocument as XMLDocument;
    slot.el.replaceWith(makeNilItem(doc));
  }

  /** 在指定空槽放入新物品 */
  addItem(slotIndex: number, info: ItemInfo, stack: number, quality: number) {
    const itemsEl = this.itemsEl();
    if (!itemsEl) throw new Error("找不到背包节点");
    const slotEls = children(itemsEl, "Item");
    const target = slotEls[slotIndex];
    if (!target || !isNil(target)) throw new Error("目标槽位不是空槽");
    const doc = itemsEl.ownerDocument as XMLDocument;
    const el = importTemplate(doc, buildItemXml(info, stack, quality));
    target.replaceWith(el);
  }

  /**
   * 背包扩容/缩容：改 maxItems 并补齐/裁剪尾部空槽。
   * 缩容时若尾部槽位有物品则拒绝。
   */
  resizeBackpack(target: 12 | 24 | 36): { ok: boolean; reason?: string } {
    const itemsEl = this.itemsEl();
    if (!itemsEl) return { ok: false, reason: "找不到背包节点" };
    const slotEls = children(itemsEl, "Item");
    if (target < slotEls.length) {
      for (let i = target; i < slotEls.length; i++) {
        if (!isNil(slotEls[i]))
          return { ok: false, reason: `第 ${i + 1} 格有物品，请先清空再缩容` };
      }
      for (let i = target; i < slotEls.length; i++) slotEls[i].remove();
    } else {
      const doc = itemsEl.ownerDocument as XMLDocument;
      for (let i = slotEls.length; i < target; i++)
        itemsEl.appendChild(makeNilItem(doc));
    }
    setNum(this.el, "maxItems", target);
    return { ok: true };
  }

  // ----- 配方 -----
  private recipesEl(kind: "cooking" | "crafting"): Element | null {
    return child(this.el, kind === "cooking" ? "cookingRecipes" : "craftingRecipes");
  }

  /** 已学会的配方键集合 */
  recipeSet(kind: "cooking" | "crafting"): Set<string> {
    const out = new Set<string>();
    const el = this.recipesEl(kind);
    if (!el) return out;
    for (const item of children(el, "item")) {
      const k = text(child(item, "key"), "string");
      if (k) out.add(k);
    }
    return out;
  }

  setRecipe(kind: "cooking" | "crafting", key: string, on: boolean) {
    const el = this.recipesEl(kind);
    if (!el) return;
    const existing = children(el, "item").filter(
      (item) => text(child(item, "key"), "string") === key,
    );
    if (on && existing.length === 0) {
      const doc = el.ownerDocument as XMLDocument;
      const item = doc.createElement("item");
      const keyEl = doc.createElement("key");
      const str = doc.createElement("string");
      str.textContent = key;
      const valueEl = doc.createElement("value");
      const intEl = doc.createElement("int");
      intEl.textContent = "0";
      keyEl.appendChild(str);
      valueEl.appendChild(intEl);
      item.appendChild(keyEl);
      item.appendChild(valueEl);
      el.appendChild(item);
    } else if (!on) {
      for (const item of existing) item.remove();
    }
  }

  // ----- 矿层与邮件旗标 -----
  get deepestMineLevel(): number {
    return num(this.el, "deepestMineLevel");
  }
  set deepestMineLevel(v: number) {
    setNum(this.el, "deepestMineLevel", clampInt(v, 0, 77377));
  }

  hasMailFlag(flag: string): boolean {
    const mail = child(this.el, "mailReceived");
    if (!mail) return false;
    for (const s of children(mail, "string")) if (s.textContent === flag) return true;
    return false;
  }

  setMailFlag(flag: string, on: boolean) {
    const mail = child(this.el, "mailReceived");
    if (!mail) return;
    const existing = children(mail, "string").filter((s) => s.textContent === flag);
    if (on && existing.length === 0) {
      const doc = mail.ownerDocument as XMLDocument;
      const s = doc.createElement("string");
      s.textContent = flag;
      mail.appendChild(s);
    } else if (!on) {
      for (const s of existing) s.remove();
    }
  }

  // ----- 好感度 -----
  friends(): FriendView[] {
    const data = child(this.el, "friendshipData");
    if (!data) return [];
    const out: FriendView[] = [];
    for (const item of children(data, "item")) {
      const npc = text(child(item, "key"), "string");
      const fEl = child(item, "value") && child(child(item, "value")!, "Friendship");
      if (!npc || !fEl) continue;
      const points = num(fEl, "Points");
      out.push({
        npc,
        points,
        hearts: Math.floor(points / 250),
        status: text(fEl, "Status") || "Friendly",
        el: fEl,
      });
    }
    return out.sort((a, b) => b.points - a.points);
  }

  setFriendPoints(f: FriendView, v: number) {
    setNum(f.el, "Points", clampInt(v, 0, 3750));
  }
}

export class SaveModel {
  private constructor(
    readonly doc: XMLDocument,
    readonly originalText: string,
    readonly fileName: string,
  ) {}

  static async fromFile(file: File): Promise<SaveModel> {
    const buf = await file.arrayBuffer();
    return SaveModel.fromText(new TextDecoder("utf-8").decode(buf), file.name);
  }

  static fromText(textContent: string, fileName: string): SaveModel {
    const doc = parseXml(textContent);
    const root = doc.documentElement;
    if (root.tagName !== "SaveGame")
      throw new Error(
        root.tagName === "Farmer"
          ? "这是 SaveGameInfo（玩家摘要），请上传主存档文件（文件名形如 农场名_数字）"
          : `不是星露谷存档（根元素 ${root.tagName}）`,
      );
    const version = text(root, "gameVersion");
    if (!version.startsWith("1.6"))
      throw new Error(`暂只支持 1.6 存档，检测到版本：${version || "未知(可能早于1.5)"}`);
    return new SaveModel(doc, textContent, fileName);
  }

  get root(): Element {
    return this.doc.documentElement;
  }

  // 世界信息
  get gameVersion(): string {
    return text(this.root, "gameVersion");
  }
  get dateLabel(): string {
    const seasons: Record<string, string> = {
      spring: "春",
      summer: "夏",
      fall: "秋",
      winter: "冬",
    };
    const season = seasons[text(this.root, "currentSeason")] ?? "?";
    return `第 ${num(this.root, "year")} 年${season}季第 ${num(this.root, "dayOfMonth")} 天`;
  }
  get goldenWalnuts(): number {
    return num(this.root, "goldenWalnuts");
  }
  set goldenWalnuts(v: number) {
    setNum(this.root, "goldenWalnuts", clampInt(v, 0, 130));
  }

  // ----- 日期与天气 -----
  /** 所有玩家节点（主玩家 + 农工），用于同步 *ForSaveGame 读档界面字段 */
  private allFarmerEls(): Element[] {
    return this.farmers().map((f) => f.el);
  }

  get year(): number {
    return num(this.root, "year", 1);
  }
  set year(v: number) {
    const y = clampInt(v, 1, 999);
    setNum(this.root, "year", y);
    for (const el of this.allFarmerEls()) setNum(el, "yearForSaveGame", y);
  }
  get season(): string {
    return text(this.root, "currentSeason");
  }
  set season(v: string) {
    const seasons = ["spring", "summer", "fall", "winter"];
    const idx = seasons.indexOf(v);
    if (idx < 0) return;
    setText(this.root, "currentSeason", v);
    // 读档列表显示用：player.seasonForSaveGame 是数字（0=春）
    for (const el of this.allFarmerEls()) setNum(el, "seasonForSaveGame", idx);
  }
  get dayOfMonth(): number {
    return num(this.root, "dayOfMonth", 1);
  }
  set dayOfMonth(v: number) {
    const d = clampInt(v, 1, 28);
    setNum(this.root, "dayOfMonth", d);
    for (const el of this.allFarmerEls()) setNum(el, "dayOfMonthForSaveGame", d);
  }

  get weatherTomorrow(): string {
    return text(this.root, "weatherForTomorrow") || "Sun";
  }
  /** 同时写根字段与 locationWeather 里 Default 上下文（含大小写成对字段） */
  set weatherTomorrow(v: string) {
    setText(this.root, "weatherForTomorrow", v);
    const lw = child(this.root, "locationWeather");
    if (!lw) return;
    for (const item of children(lw, "item")) {
      const key = text(child(item, "key"), "string");
      if (key !== "Default") continue;
      const valueEl = child(item, "value");
      const weatherEl = valueEl && child(valueEl, "LocationWeather");
      if (!weatherEl) continue;
      const netField = child(weatherEl, "weatherForTomorrow");
      if (netField) setText(netField, "string", v);
      setText(weatherEl, "WeatherForTomorrow", v);
    }
  }

  /** 扫描全世界的可编辑容器：地点冰箱、玩家箱子、建筑内部的箱子 */
  containers(): Container[] {
    const out: Container[] = [];
    const locs = child(this.root, "locations");
    if (!locs) return out;

    const scanObjects = (owner: Element, place: string, prefix: string) => {
      const objects = child(owner, "objects");
      if (!objects) return;
      let n = 0;
      for (const item of children(objects, "item")) {
        const valueEl = child(item, "value");
        const obj = valueEl && child(valueEl, "Object");
        if (!obj || xsiType(obj) !== "Chest") continue;
        const isFridge = text(obj, "fridge") === "true";
        const isPlayer = text(obj, "playerChest") === "true";
        if (!isFridge && !isPlayer) continue;
        const itemsEl = child(obj, "items");
        if (!itemsEl) continue;
        const tile = child(obj, "tileLocation");
        const pos = tile ? ` (${num(tile, "X")},${num(tile, "Y")})` : "";
        const big = ["BigChest", "BigStoneChest"].includes(text(obj, "itemId"));
        n++;
        out.push(
          new Container(
            `${prefix}:${n}`,
            `${place} · ${isFridge ? "小冰箱" : big ? "大箱子" : "箱子"}${pos}`,
            isFridge ? "minifridge" : "chest",
            big ? 70 : 36,
            itemsEl,
          ),
        );
      }
    };

    for (const loc of children(locs, "GameLocation")) {
      const name = text(loc, "name");
      const place = LOC_ZH[name] ?? name;
      // 农舍/姜岛农舍的主冰箱
      const fridge = child(loc, "fridge");
      if (fridge) {
        const itemsEl = child(fridge, "items");
        if (itemsEl)
          out.push(new Container(`fridge:${name}`, `${place} · 冰箱`, "fridge", 36, itemsEl));
      }
      scanObjects(loc, place, `loc:${name}`);
      // 建筑内部（棚屋/小屋/牲口棚等），只下探一层
      const buildings = child(loc, "buildings");
      if (!buildings) continue;
      let bi = 0;
      for (const b of children(buildings, "Building")) {
        bi++;
        const indoors = child(b, "indoors");
        if (!indoors) continue;
        const btype = text(b, "buildingType");
        const bPlace = `${BUILDING_ZH[btype] ?? btype}${bi}`;
        scanObjects(indoors, bPlace, `bld:${name}:${bi}`);
        const bFridge = child(indoors, "fridge");
        if (bFridge) {
          const fEl = child(bFridge, "items");
          if (fEl)
            out.push(new Container(`bfridge:${name}:${bi}`, `${bPlace} · 冰箱`, "fridge", 36, fEl));
        }
      }
    }
    return out;
  }

  farmers(): Farmer[] {
    const out: Farmer[] = [];
    const playerEl = child(this.root, "player");
    if (playerEl) out.push(new Farmer(playerEl, true));
    const hands = child(this.root, "farmhands");
    if (hands)
      for (const f of children(hands, "Farmer")) {
        if (text(f, "name").trim()) out.push(new Farmer(f, false));
      }
    return out;
  }

  /** 导出主存档文本 */
  exportText(): string {
    return serializeXml(this.doc);
  }

  /** 由主玩家节点生成 SaveGameInfo 文本 */
  exportSaveGameInfoText(): string {
    const playerEl = child(this.root, "player");
    if (!playerEl) throw new Error("找不到 player 节点");
    const shell = parseXml(
      '<Farmer xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" />',
    );
    for (const c of playerEl.children)
      shell.documentElement.appendChild(shell.importNode(c, true));
    return serializeXml(shell);
  }

  exportSaveBytes(): Uint8Array {
    return toSaveBytes(this.exportText());
  }

  exportInfoBytes(): Uint8Array {
    return toSaveBytes(this.exportSaveGameInfoText());
  }

  /** 保真自检：导出与原文逐字符比对（应在未编辑前调用才有金标准意义） */
  selfCheck(): DiffResult {
    return compareText(this.originalText, this.exportText());
  }
}
