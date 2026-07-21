/**
 * 星露谷存档编辑器（Web 版）主逻辑。
 * 纯前端：存档只在浏览器内存中处理，不上传任何服务器。
 */

import "./style.css";
import {
  BASE,
  displayNameOf,
  enchantName,
  findByTypeKey,
  getRecipes,
  type ItemInfo,
  loadItemDb,
  loadRecipes,
  npcName,
  recipeDisplay,
  searchItems,
  sheetSize,
  spriteRect,
} from "./itemdb";
import {
  addEnchantment,
  Farmer,
  listEnchantments,
  QUALITIES,
  removeEnchantment,
  SaveModel,
  setSlotQuality,
  setSlotStack,
  setToolLevel,
  SKILLS,
  type SlotView,
  TOOL_FAMILIES,
  toolFamilyOf,
  XP_TABLE,
} from "./model";
import type { DiffResult } from "./xml";

// ---------- 全局状态 ----------
let model: SaveModel | null = null;
let farmerIdx = 0;
let tab: "role" | "skill" | "inv" | "friend" | "recipe" | "chest" | "world" = "role";
let selectedSlot = -1;
let chestId: string | null = null;
let containerCache: import("./model").Container[] | null = null;
let chestItemIdx = -1;
let checkResult: DiffResult | null = null;
let itemDbReady = false;

const app = document.getElementById("app")!;

// ---------- 小工具 ----------
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...kids: (Node | string | null)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") el.className = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids) if (kid != null) el.append(kid);
  return el;
}

let toastTimer: number | undefined;
function toast(msg: string) {
  document.querySelector(".toast")?.remove();
  const el = h("div", { class: "toast" }, msg);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.remove(), 2600);
}

function numberInput(
  value: number,
  onChange: (v: number) => void,
  attrs: Record<string, string> = {},
): HTMLInputElement {
  const input = h("input", { type: "number", value: String(value), ...attrs });
  let lastGood = String(value);
  input.addEventListener("change", () => {
    const v = Number(input.value);
    // 清空/非数字时不静默写入下限，恢复原值并提示
    if (input.value.trim() === "" || !Number.isFinite(v)) {
      input.value = lastGood;
      toast("请输入有效数字");
      return;
    }
    onChange(v);
    lastGood = input.value;
  });
  return input;
}

function field(label: string, control: Node, hint?: string): HTMLElement {
  const wrap = h("div", { class: "field" }, h("label", {}, label), control);
  if (hint) wrap.append(h("div", { class: "hint" }, hint));
  return wrap;
}

function currentFarmer(): Farmer {
  const farmers = model!.farmers();
  return farmers[Math.min(farmerIdx, farmers.length - 1)];
}

/** 物品图标（2 倍像素缩放），无法定位贴图时显示文字兜底 */
function itemIcon(info: ItemInfo | undefined, fallbackName: string): HTMLElement {
  const rect = info && spriteRect(info);
  const size = rect && sheetSize(rect.sheet);
  if (!rect || !size) {
    return h("div", { class: "fallback" }, fallbackName.slice(0, 6));
  }
  const k = rect.w <= 8 ? 4 : 2; // 衬衫图标只有 8px，放大 4 倍
  const el = h("div", { class: "sprite" });
  el.style.width = `${rect.w * k}px`;
  el.style.height = `${rect.h * k}px`;
  el.style.backgroundImage = `url(${BASE}assets/${rect.sheet})`;
  el.style.backgroundSize = `${size.width * k}px ${size.height * k}px`;
  el.style.backgroundPosition = `-${rect.x * k}px -${rect.y * k}px`;
  return el;
}

// ---------- 首屏：选择文件 ----------
function renderDropzone() {
  app.replaceChildren(
    h("h1", {}, "🌱 星露谷存档编辑器"),
    h(
      "div",
      { class: "hint" },
      "支持 1.6 版存档 · 纯本地处理，文件不会离开你的浏览器",
    ),
    (() => {
      const dz = h(
        "div",
        { class: "dropzone" },
        h("div", { class: "big" }, "把主存档文件拖到这里，或点击选择"),
        h(
          "div",
          {},
          "主存档是名字形如 Home_443801252 的那个文件（不是 SaveGameInfo）",
        ),
      );
      const input = h("input", { type: "file", style: "display:none" });
      input.addEventListener("change", () => {
        const f = input.files?.[0];
        if (f) void openFile(f);
      });
      dz.append(input);
      dz.addEventListener("click", () => input.click());
      dz.addEventListener("dragover", (e) => {
        e.preventDefault();
        dz.classList.add("hover");
      });
      dz.addEventListener("dragleave", () => dz.classList.remove("hover"));
      dz.addEventListener("drop", (e) => {
        e.preventDefault();
        dz.classList.remove("hover");
        const f = e.dataTransfer?.files?.[0];
        if (f) void openFile(f);
      });
      return dz;
    })(),
    h(
      "div",
      { class: "footer" },
      "物品/设备数据、贴图与中文文本提取自玩家自己的游戏拷贝 · 部分数据源自 colecrouter/stardew-save-editor（MIT）· 素材版权归 ConcernedApe 所有",
    ),
  );
}

async function openFile(file: File) {
  try {
    model = await SaveModel.fromFile(file);
    farmerIdx = 0;
    selectedSlot = -1;
    checkResult = null;
    containerCache = null;
    chestId = null;
    render();
    // 空闲时跑保真自检（未编辑状态下导出应与原文完全一致）
    setTimeout(() => {
      if (!model) return;
      checkResult = model.selfCheck();
      render();
    }, 100);
  } catch (err) {
    toast(String(err instanceof Error ? err.message : err));
  }
}

// ---------- 主界面 ----------
function render() {
  if (!model) return renderDropzone();
  const farmers = model.farmers();
  const farmer = currentFarmer();

  const farmerSelect = h("select", {});
  farmers.forEach((f, i) => {
    const opt = h(
      "option",
      { value: String(i) },
      `${f.name}${f.isHost ? "（主玩家）" : "（农工）"}`,
    );
    if (i === farmerIdx) opt.setAttribute("selected", "");
    farmerSelect.append(opt);
  });
  farmerSelect.addEventListener("change", () => {
    farmerIdx = Number(farmerSelect.value);
    selectedSlot = -1;
    render();
  });

  const checkBadge = !checkResult
    ? h("span", { class: "badge pending" }, "保真自检中…")
    : checkResult.equal
      ? h("span", { class: "badge ok", title: "未编辑时导出与原文件逐字节一致" }, "✓ 保真自检通过")
      : h("span", { class: "badge fail" }, "✗ 自检有差异（见页底）");

  const dlSave = h("button", { class: "primary" }, "⬇ 下载主存档");
  dlSave.addEventListener("click", () => download(false));
  const dlInfo = h("button", {}, "⬇ 下载 SaveGameInfo");
  dlInfo.addEventListener("click", () => download(true));

  const tabsBar = h("div", { class: "tabs" });
  const tabDefs = [
    ["role", "角色"],
    ["skill", "技能"],
    ["inv", "背包"],
    ["chest", "箱子"],
    ["recipe", "配方"],
    ["friend", "好感度"],
    ["world", "世界与解锁"],
  ] as const;
  for (const [key, label] of tabDefs) {
    const b = h("button", { class: tab === key ? "active" : "" }, label);
    b.addEventListener("click", () => {
      tab = key;
      render();
    });
    tabsBar.append(b);
  }

  const body =
    tab === "role"
      ? renderRole(farmer)
      : tab === "skill"
        ? renderSkills(farmer)
        : tab === "inv"
          ? renderInventory(farmer)
          : tab === "chest"
            ? renderChests()
            : tab === "recipe"
              ? renderRecipes(farmer)
              : tab === "friend"
                ? renderFriends(farmer)
                : renderWorld(farmer);

  const parts: (Node | null)[] = [
    h(
      "div",
      { class: "topbar" },
      h("h1", {}, "🌱 星露谷存档编辑器"),
      h(
        "span",
        { class: "meta" },
        `${model.fileName} · ${model.dateLabel} · v${model.gameVersion}`,
      ),
      h("span", { class: "spacer" }),
      farmers.length > 1 ? farmerSelect : null,
      checkBadge,
      dlSave,
      dlInfo,
    ),
    h(
      "div",
      { class: "warn" },
      "改档前请备份原文件。写回设备时同时替换主存档与 SaveGameInfo；若存档目录里有 _SVEMERG（手机中途退出档）且比主档新，游戏可能优先读取它。",
    ),
    tabsBar,
    body,
    checkResult && !checkResult.equal
      ? h(
          "div",
          { class: "panel", style: "margin-top:12px" },
          h("h2", {}, "自检差异详情"),
          h("pre", { class: "diff" }, checkResult.detail ?? ""),
        )
      : null,
    h(
      "div",
      { class: "footer" },
      "物品/设备数据、贴图与中文文本提取自玩家自己的游戏拷贝 · 部分数据源自 colecrouter/stardew-save-editor（MIT）· 素材版权归 ConcernedApe 所有",
    ),
  ];
  app.replaceChildren(...parts.filter((p): p is Node => p !== null));
}

function download(infoFile: boolean) {
  if (!model) return;
  try {
    const bytes = infoFile ? model.exportInfoBytes() : model.exportSaveBytes();
    const blob = new Blob([bytes as BlobPart], { type: "application/octet-stream" });
    const a = h("a", {
      href: URL.createObjectURL(blob),
      download: infoFile ? "SaveGameInfo" : model.fileName,
    });
    document.body.append(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 5000);
    toast(infoFile ? "已导出 SaveGameInfo" : "已导出主存档");
  } catch (err) {
    toast(`导出失败：${err instanceof Error ? err.message : err}`);
  }
}

// ---------- 角色页 ----------
function renderRole(f: Farmer): HTMLElement {
  const nameInput = h("input", { value: f.name });
  nameInput.addEventListener("change", () => {
    f.setName(nameInput.value);
    toast("玩家名已修改");
  });
  const farmInput = h("input", { value: f.farmName });
  farmInput.addEventListener("change", () => {
    f.setFarmName(farmInput.value);
    toast("农场名已修改");
  });

  const backpack = h("select", {});
  for (const size of [12, 24, 36]) {
    const opt = h("option", { value: String(size) }, `${size} 格`);
    if (f.maxItems === size) opt.setAttribute("selected", "");
    backpack.append(opt);
  }
  backpack.addEventListener("change", () => {
    const r = f.resizeBackpack(Number(backpack.value) as 12 | 24 | 36);
    if (!r.ok) {
      toast(r.reason ?? "缩容失败");
      render();
    } else toast("背包容量已调整（空槽已自动补齐）");
  });

  const walnuts = model!.goldenWalnuts;

  return h(
    "div",
    { class: "panel" },
    h("h2", {}, "基础信息"),
    h(
      "div",
      { class: "grid2" },
      field("玩家名", nameInput),
      f.isHost ? field("农场名", farmInput) : null,
      field(
        "金钱",
        numberInput(f.money, (v) => {
          f.money = v;
          toast("金钱已修改");
        }, { min: "0", max: "2147483647" }),
        "上限 2,147,483,647",
      ),
      field(
        "体力上限",
        numberInput(f.maxStamina, (v) => {
          f.maxStamina = v;
        }),
        "初始 270，游戏内合法上限 508",
      ),
      field(
        "生命上限",
        numberInput(f.maxHealth, (v) => {
          f.maxHealth = v;
        }),
      ),
      field("背包容量", backpack, "扩容会自动补空槽"),
      field(
        "Qi 宝石",
        numberInput(f.qiGems, (v) => {
          f.qiGems = v;
        }),
      ),
      field(
        "赌场币",
        numberInput(f.clubCoins, (v) => {
          f.clubCoins = v;
        }),
      ),
      f.isHost
        ? field(
            "金核桃",
            numberInput(walnuts, (v) => {
              model!.goldenWalnuts = v;
            }),
            "全局共享，上限 130",
          )
        : null,
    ),
  );
}

// ---------- 技能页 ----------
function renderSkills(f: Farmer): HTMLElement {
  const rows = SKILLS.map((s) => {
    const level = f.skillLevel(s.key);
    const xp = f.xp(s.xpIndex);
    const next = XP_TABLE.find((t) => t > xp);
    return h(
      "div",
      { class: "skill-row" },
      h("b", { class: "nm" }, s.label),
      field(
        "等级 (0-10)",
        numberInput(level, (v) => {
          f.setSkillLevel(s.key, v);
          toast(`${s.label}等级已修改`);
          render();
        }, { min: "0", max: "10" }),
      ),
      field(
        "经验值",
        numberInput(xp, (v) => {
          f.setXp(s.xpIndex, v);
          toast(`${s.label}经验已修改`);
          render();
        }),
        next ? `下一级需累计 ${next}` : "已满级经验",
      ),
    );
  });
  return h(
    "div",
    { class: "panel" },
    h("h2", {}, "技能"),
    h(
      "div",
      { class: "hint" },
      "推荐只改经验值：下次在游戏里获得该类经验时会自然升级并正常弹出职业选择。直接改等级立即生效，但会跳过职业选择。升级累计经验：100 / 380 / 770 / 1300 / 2150 / 3300 / 4800 / 6900 / 10000 / 15000。",
    ),
    ...rows,
  );
}

// ---------- 背包页 ----------
function renderInventory(f: Farmer): HTMLElement {
  const slots = f.slots();
  const grid = h("div", { class: "inv-grid" });
  for (const s of slots) {
    const label = s.dbInfo ? displayNameOf(s.dbInfo) : (s.name ?? "?");
    const cell = h("div", {
      class: `slot${s.index === selectedSlot ? " selected" : ""}`,
      title: s.empty ? "空槽（点击添加物品）" : `${label}（${s.itemId}）`,
    });
    if (s.empty) {
      cell.append(h("span", { class: "plus" }, "＋"));
    } else {
      cell.append(itemIcon(s.dbInfo, label));
      if ((s.stack ?? 1) > 1) cell.append(h("span", { class: "stack" }, String(s.stack)));
      if (s.quality) cell.append(h("span", { class: `q q${s.quality}` }));
    }
    cell.addEventListener("click", () => {
      selectedSlot = s.index;
      render();
      if (s.empty) {
        if (!itemDbReady) return toast("物品数据库还在加载…");
        openItemPicker((info) => f.addItem(s.index, info, 1, 0));
      }
    });
    grid.append(cell);
  }

  const sel = slots.find((s) => s.index === selectedSlot && !s.empty);
  const editor = sel ? renderItemEditor(f, sel) : null;

  return h(
    "div",
    { class: "panel" },
    h("h2", {}, `背包（${f.maxItems} 格）`),
    h(
      "div",
      { class: "hint", style: "margin-bottom:10px" },
      "点击物品编辑数量/品质，点击空槽添加新物品——除家具外全部物品类型均可添加。",
    ),
    grid,
    editor,
  );
}

/** 各类物品可添加的附魔（游戏内合法组合） */
const ADD_ENCHANTS: Record<string, string[]> = {
  MeleeWeapon: [
    "ArtfulEnchantment",
    "BugKillerEnchantment",
    "CrusaderEnchantment",
    "HaymakerEnchantment",
    "VampiricEnchantment",
  ],
  Axe: ["PowerfulEnchantment", "EfficientToolEnchantment", "ShavingEnchantment", "SwiftToolEnchantment"],
  Pickaxe: ["PowerfulEnchantment", "EfficientToolEnchantment", "SwiftToolEnchantment"],
  Hoe: [
    "ArchaeologistEnchantment",
    "EfficientToolEnchantment",
    "GenerousEnchantment",
    "ReachingToolEnchantment",
    "SwiftToolEnchantment",
  ],
  WateringCan: ["BottomlessEnchantment", "EfficientToolEnchantment", "ReachingToolEnchantment"],
  FishingRod: ["AutoHookEnchantment", "EfficientToolEnchantment", "MasterEnchantment", "PreservingEnchantment"],
  Pan: ["ArchaeologistEnchantment", "EfficientToolEnchantment", "GenerousEnchantment"],
};

/** 工具升级 + 附魔编辑区（仅工具/武器显示） */
function renderToolSection(s: SlotView): HTMLElement | null {
  const rows: HTMLElement[] = [];

  // 升级等级（按族切换 itemId/name/upgradeLevel）
  const fam = toolFamilyOf(s);
  if (fam) {
    const sel = h("select", {});
    TOOL_FAMILIES[fam.family].forEach((id, level) => {
      if (!id) return;
      const info = findByTypeKey("Tool", id);
      const opt = h("option", { value: String(level) }, info ? displayNameOf(info) : id);
      if (level === fam.level) opt.setAttribute("selected", "");
      sel.append(opt);
    });
    sel.addEventListener("change", () => {
      const level = Number(sel.value);
      const id = TOOL_FAMILIES[fam.family][level]!;
      const info = findByTypeKey("Tool", id);
      if (setToolLevel(s, fam.family, level, info?.name ?? id)) {
        toast(`已升级为 ${info ? displayNameOf(info) : id}`);
        render();
      }
    });
    rows.push(field("升级等级", sel, "同时改写 itemId/name/upgradeLevel"));
  }

  // 附魔
  const enchantable = fam || s.xsiType === "MeleeWeapon";
  if (enchantable) {
    const list = listEnchantments(s);
    const chips = h("div", { class: "ench-chips" });
    for (const e of list) {
      const chip = h(
        "span",
        { class: "ench-chip", title: e.className },
        `${enchantName(e.className)}${e.level !== null ? ` Lv${e.level}` : ""}`,
      );
      const x = h("button", { class: "ench-del", title: "移除该附魔" }, "×");
      x.addEventListener("click", () => {
        removeEnchantment(e);
        toast(`已移除 ${enchantName(e.className)}`);
        render();
      });
      chip.append(x);
      chips.append(chip);
    }
    if (!list.length) chips.append(h("span", { class: "hint" }, "无附魔"));

    const addable = (ADD_ENCHANTS[fam?.family ?? s.xsiType ?? ""] ?? []).filter(
      (c) => !list.some((e) => e.className === c),
    );
    const addRow = h("div", { style: "display:flex;gap:8px;align-items:center" });
    if (addable.length) {
      const sel = h("select", {});
      for (const c of addable) sel.append(h("option", { value: c }, enchantName(c)));
      const btn = h("button", {}, "添加附魔");
      btn.addEventListener("click", () => {
        if (addEnchantment(s, sel.value)) {
          toast(`已添加 ${enchantName(sel.value)}`);
          render();
        }
      });
      addRow.append(sel, btn);
    }
    rows.push(
      h(
        "div",
        { class: "field", style: "min-width:260px" },
        h("label", {}, "附魔（武器通常只保留一个主附魔）"),
        chips,
        addRow,
      ),
    );
  }

  if (!rows.length) return null;
  return h("div", { class: "toolsec" }, ...rows);
}

function renderItemEditor(f: Farmer, s: SlotView): HTMLElement {
  const stackInput = numberInput(s.stack ?? 1, (v) => {
    f.setStack(s, v);
    render();
  }, { min: "1", max: "999" });

  const qualitySel = h("select", {});
  for (const q of QUALITIES) {
    const opt = h("option", { value: String(q.value) }, q.label);
    if (s.quality === q.value) opt.setAttribute("selected", "");
    qualitySel.append(opt);
  }
  qualitySel.addEventListener("change", () => {
    f.setQuality(s, Number(qualitySel.value));
    render();
  });

  const delBtn = h("button", { class: "danger" }, "删除物品");
  delBtn.addEventListener("click", () => {
    f.deleteItem(s);
    selectedSlot = -1;
    toast(`已删除 ${s.name}`);
    render();
  });

  return h(
    "div",
    { class: "itemedit" },
    h(
      "div",
      {},
      h("b", {}, s.dbInfo ? displayNameOf(s.dbInfo) : (s.name ?? "?")),
      h(
        "div",
        { class: "hint" },
        `${s.name} · itemId: ${s.itemId} · 类型: ${s.xsiType ?? "Object"}${s.bigCraftable ? "(大型)" : ""}`,
      ),
    ),
    field("数量", stackInput),
    s.quality !== null ? field("品质", qualitySel) : null,
    renderToolSection(s),
    delBtn,
  );
}

function openItemPicker(onPick: (info: ItemInfo) => void) {
  const overlay = h("div", { class: "overlay" });
  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  const search = h("input", { placeholder: "搜索中文名/英文名/itemId，如 铱锭 / iridium / 337", style: "flex:1" });
  const ALL_TYPES: ItemInfo["_type"][] = [
    "Object", "BigCraftable", "Weapon", "Tool", "Hat", "Boots", "Trinket", "Shirt", "Pants",
  ];
  const WEAR_TYPES: ItemInfo["_type"][] = ["Hat", "Boots", "Trinket"];
  const CLOTH_TYPES: ItemInfo["_type"][] = ["Shirt", "Pants"];
  let types: ItemInfo["_type"][] = ALL_TYPES;
  const typeSel = h("select", {});
  typeSel.append(
    h("option", { value: "all" }, "全部"),
    h("option", { value: "Object" }, "普通物品"),
    h("option", { value: "BigCraftable" }, "大型设备"),
    h("option", { value: "Weapon" }, "武器"),
    h("option", { value: "Tool" }, "工具"),
    h("option", { value: "wear" }, "帽子/靴子/饰品"),
    h("option", { value: "cloth" }, "服装"),
  );
  typeSel.addEventListener("change", () => {
    types =
      typeSel.value === "all"
        ? ALL_TYPES
        : typeSel.value === "wear"
          ? WEAR_TYPES
          : typeSel.value === "cloth"
            ? CLOTH_TYPES
            : [typeSel.value as ItemInfo["_type"]];
    refresh();
  });

  const results = h("div", { class: "results" });
  function refresh() {
    results.replaceChildren();
    const { results: found, total } = searchItems(search.value, types);
    for (const info of found) {
      const zh = displayNameOf(info);
      const row = h(
        "div",
        { class: "pick-row" },
        itemIcon(info, zh),
        h("span", {}, zh),
        h("span", { class: "hint" }, zh === info.name ? info._key : `${info.name} · ${info._key}`),
        h("span", { class: "price" }, info.price ? `${info.price}g` : ""),
      );
      row.addEventListener("click", () => {
        try {
          onPick(info);
          close();
          toast(`已添加 ${zh} ×1`);
          render();
        } catch (err) {
          toast(String(err instanceof Error ? err.message : err));
        }
      });
      results.append(row);
    }
    if (!results.children.length)
      results.append(h("div", { class: "hint" }, "没有匹配的物品"));
    else if (total > found.length)
      results.append(
        h(
          "div",
          { class: "hint", style: "padding:8px;text-align:center" },
          `共 ${total} 个匹配，已显示前 ${found.length} 个——继续输入关键词缩小范围`,
        ),
      );
  }
  search.addEventListener("input", refresh);
  refresh();

  overlay.append(
    h(
      "div",
      { class: "modal" },
      h("div", { style: "display:flex;gap:8px" }, search, typeSel),
      results,
    ),
  );
  document.body.append(overlay);
  search.focus();
}

// ---------- 好感页 ----------
function renderFriends(f: Farmer): HTMLElement {
  const rows = f.friends().map((fr) => {
    const img = h("img", { src: `${BASE}assets/portraits/${fr.npc}.png`, alt: "" });
    img.addEventListener("error", () => {
      img.style.visibility = "hidden";
    });
    const portrait = h("div", { class: "portrait" }, img);
    const hearts = h("span", { class: "hearts" });
    const renderHearts = (pts: number) => {
      const n = Math.floor(pts / 250);
      hearts.replaceChildren(
        h("span", {}, "♥".repeat(Math.min(n, 14))),
        h("span", { class: "off" }, "♥".repeat(Math.max(0, 14 - n))),
        ` ${n}`,
      );
    };
    renderHearts(fr.points);
    const input = numberInput(fr.points, (v) => {
      f.setFriendPoints(fr, v);
      renderHearts(Math.min(3750, Math.max(0, v)));
      toast(`${fr.npc} 好感已修改`);
    }, { min: "0", max: "3750" });
    const zh = npcName(fr.npc);
    return h(
      "div",
      { class: "friend-row" },
      portrait,
      h("b", { class: "nm" }, zh === fr.npc ? fr.npc : `${zh} ${fr.npc}`),
      h("span", { class: "status" }, fr.status),
      hearts,
      field("好感点 (250=1♥)", input),
    );
  });
  return h(
    "div",
    { class: "panel" },
    h("h2", {}, "好感度"),
    h(
      "div",
      { class: "hint" },
      "普通村民上限 2500（10♥）、恋爱对象 2750、配偶 3750（14♥）。改 Status 不等于真结婚，此处只开放好感点数。",
    ),
    rows.length ? h("div", {}, ...rows) : h("div", { class: "hint" }, "该玩家还没有好感数据"),
  );
}

// ---------- 世界与解锁页 ----------
const WALLET_FLAGS: [string, string][] = [
  ["HasRustyKey", "生锈的钥匙（下水道）"],
  ["HasSkullKey", "头骨钥匙"],
  ["HasUnlockedSkullDoor", "头骨洞窟门已开"],
  ["HasClubCard", "俱乐部会员卡（赌场）"],
  ["HasDarkTalisman", "黑暗护符"],
  ["HasMagicInk", "魔法墨水"],
  ["HasSpecialCharm", "特殊护符（永久好运）"],
  ["HasTownKey", "小镇钥匙"],
  ["HasDwarvishTranslationGuide", "矮人语翻译指南"],
  ["HasMagnifyingGlass", "放大镜（秘密纸条）"],
  ["ccDoorUnlock", "社区中心开门"],
  ["guildMember", "冒险家公会会员"],
];

const WEATHERS: [string, string][] = [
  ["Sun", "晴天"],
  ["Rain", "雨天"],
  ["Storm", "雷雨"],
  ["Wind", "大风"],
  ["Snow", "下雪"],
  ["GreenRain", "绿雨（1.6）"],
];

function renderWorld(f: Farmer): HTMLElement {
  const m = model!;

  const seasonSel = h("select", {});
  for (const [v, label] of [
    ["spring", "春"],
    ["summer", "夏"],
    ["fall", "秋"],
    ["winter", "冬"],
  ] as const) {
    const opt = h("option", { value: v }, label);
    if (m.season === v) opt.setAttribute("selected", "");
    seasonSel.append(opt);
  }
  seasonSel.addEventListener("change", () => {
    m.season = seasonSel.value;
    toast("季节已修改");
    render();
  });

  const weatherSel = h("select", {});
  for (const [v, label] of WEATHERS) {
    const opt = h("option", { value: v }, label);
    if (m.weatherTomorrow === v) opt.setAttribute("selected", "");
    weatherSel.append(opt);
  }
  weatherSel.addEventListener("change", () => {
    m.weatherTomorrow = weatherSel.value;
    toast("明日天气已修改");
  });

  const flags = h(
    "div",
    { class: "grid2" },
    ...WALLET_FLAGS.map(([flag, label]) => {
      const cb = h("input", { type: "checkbox" });
      if (f.hasMailFlag(flag)) cb.setAttribute("checked", "");
      cb.addEventListener("change", () => {
        f.setMailFlag(flag, cb.checked);
        toast(`${label} 已${cb.checked ? "解锁" : "撤销"}`);
      });
      const row = h("label", { style: "display:flex;gap:8px;align-items:center;cursor:pointer" }, cb, label);
      return row;
    }),
  );

  return h(
    "div",
    { class: "panel" },
    h("h2", {}, "日期与天气"),
    h(
      "div",
      { class: "grid2" },
      field(
        "年份",
        numberInput(m.year, (v) => {
          m.year = v;
          toast("年份已修改");
          render();
        }, { min: "1" }),
      ),
      field("季节", seasonSel),
      field(
        "日期 (1-28)",
        numberInput(m.dayOfMonth, (v) => {
          m.dayOfMonth = v;
          toast("日期已修改");
          render();
        }, { min: "1", max: "28" }),
      ),
      field("明日天气", weatherSel, "同时写入 Default 天气上下文"),
      field(
        "最深矿层",
        numberInput(f.deepestMineLevel, (v) => {
          f.deepestMineLevel = v;
          toast("矿层已修改");
        }),
        "120=矿洞见底，121+ 为骷髅洞穴",
      ),
    ),
    h("div", { class: "hint", style: "margin-top:8px" },
      "改日期不会补跑每日事件（节日/作物生长按新日期重新推进），建议小步调整。"),
    h("h2", {}, "钱包与解锁（存于当前玩家的邮件旗标）"),
    flags,
  );
}

// ---------- 箱子与冰箱页 ----------
function renderChests(): HTMLElement {
  containerCache ??= model!.containers();
  const containers = containerCache;
  if (!containers.length)
    return h("div", { class: "panel" }, h("h2", {}, "箱子与冰箱"), h("div", { class: "hint" }, "这个存档里还没有可编辑的箱子或冰箱。"));

  if (!chestId || !containers.some((c) => c.id === chestId)) chestId = containers[0].id;
  const current = containers.find((c) => c.id === chestId)!;

  const sel = h("select", { style: "max-width:100%" });
  for (const c of containers) {
    const opt = h("option", { value: c.id }, `${c.label} · ${c.count}/${c.capacity}`);
    if (c.id === chestId) opt.setAttribute("selected", "");
    sel.append(opt);
  }
  sel.addEventListener("change", () => {
    chestId = sel.value;
    chestItemIdx = -1;
    render();
  });

  const items = current.items();
  const grid = h("div", { class: "inv-grid" });
  for (const s of items) {
    const label = s.dbInfo ? displayNameOf(s.dbInfo) : (s.name ?? "?");
    const cell = h("div", {
      class: `slot${s.index === chestItemIdx ? " selected" : ""}`,
      title: `${label}（${s.itemId}）`,
    });
    cell.append(itemIcon(s.dbInfo, label));
    if ((s.stack ?? 1) > 1) cell.append(h("span", { class: "stack" }, String(s.stack)));
    if (s.quality) cell.append(h("span", { class: `q q${s.quality}` }));
    cell.addEventListener("click", () => {
      chestItemIdx = s.index;
      render();
    });
    grid.append(cell);
  }
  if (current.count < current.capacity) {
    const addCell = h("div", { class: "slot", title: "添加物品" }, h("span", { class: "plus" }, "＋"));
    addCell.addEventListener("click", () => {
      if (!itemDbReady) return toast("物品数据库还在加载…");
      openItemPicker((info) => current.addItem(info, 1, 0));
    });
    grid.append(addCell);
  }

  const selItem = items.find((s) => s.index === chestItemIdx);
  let editor: HTMLElement | null = null;
  if (selItem) {
    const stackInput = numberInput(selItem.stack ?? 1, (v) => {
      setSlotStack(selItem, v);
      render();
    }, { min: "1", max: "999" });
    const qualitySel = h("select", {});
    for (const q of QUALITIES) {
      const opt = h("option", { value: String(q.value) }, q.label);
      if (selItem.quality === q.value) opt.setAttribute("selected", "");
      qualitySel.append(opt);
    }
    qualitySel.addEventListener("change", () => {
      setSlotQuality(selItem, Number(qualitySel.value));
      render();
    });
    const delBtn = h("button", { class: "danger" }, "删除物品");
    delBtn.addEventListener("click", () => {
      current.removeItem(selItem);
      chestItemIdx = -1;
      toast("已删除");
      render();
    });
    editor = h(
      "div",
      { class: "itemedit" },
      h(
        "div",
        {},
        h("b", {}, selItem.dbInfo ? displayNameOf(selItem.dbInfo) : (selItem.name ?? "?")),
        h("div", { class: "hint" }, `${selItem.name} · itemId: ${selItem.itemId}`),
      ),
      field("数量", stackInput),
      selItem.quality !== null ? field("品质", qualitySel) : null,
      renderToolSection(selItem),
      delBtn,
    );
  }

  return h(
    "div",
    { class: "panel" },
    h("h2", {}, "箱子与冰箱"),
    h("div", { class: "hint", style: "margin-bottom:8px" },
      `共找到 ${containers.length} 个容器（含农舍冰箱、建筑内箱子）。箱子是变长列表，删除即移除、添加即追加。`),
    field("选择容器", sel),
    h("div", { style: "height:10px" }),
    grid,
    editor,
  );
}

// ---------- 配方页 ----------
function renderRecipes(f: Farmer): HTMLElement {
  const sections = (
    [
      ["crafting", "打造配方"],
      ["cooking", "烹饪配方"],
    ] as const
  ).map(([kind, title]) => {
    const defs = getRecipes(kind);
    const learned = f.recipeSet(kind);
    const head = h(
      "div",
      { style: "display:flex;align-items:center;gap:12px;margin:16px 0 8px" },
      h("h2", { style: "margin:0" }, `${title}（已学 ${learned.size}/${defs.length}）`),
      (() => {
        const b = h("button", {}, "全部解锁");
        b.addEventListener("click", () => {
          for (const d of defs) f.setRecipe(kind, d.key, true);
          toast(`${title}已全部解锁`);
          render();
        });
        return b;
      })(),
    );
    const list = h("div", { class: "grid2" });
    for (const d of defs) {
      const { name, info } = recipeDisplay(d);
      const cb = h("input", { type: "checkbox" });
      if (learned.has(d.key)) cb.setAttribute("checked", "");
      cb.addEventListener("change", () => {
        f.setRecipe(kind, d.key, cb.checked);
        toast(`${name} 已${cb.checked ? "学会" : "遗忘"}`);
      });
      list.append(
        h(
          "label",
          { class: "recipe-row", title: d.key },
          cb,
          itemIcon(info, name),
          h("span", {}, name),
        ),
      );
    }
    return h("div", {}, head, list);
  });

  return h(
    "div",
    { class: "panel" },
    h("div", { class: "hint" },
      "勾选 = 写入存档的已学配方表（次数 0）。烹饪图鉴的「已做过」次数不受影响。"),
    ...sections,
  );
}

// ---------- 启动 ----------
async function boot() {
  renderDropzone();
  try {
    await Promise.all([loadItemDb(), loadRecipes()]);
    itemDbReady = true;
  } catch {
    toast("物品数据库加载失败，图标与加物品功能不可用");
  }
  // 开发模式：?dev=文件名 自动从 /dev/ 加载测试存档
  const devName = new URLSearchParams(location.search).get("dev");
  if (devName && /^[\w.-]+$/.test(devName)) {
    const resp = await fetch(`dev/${devName}`);
    if (resp.ok) {
      const buf = await resp.arrayBuffer();
      try {
        model = SaveModel.fromText(new TextDecoder("utf-8").decode(buf), devName);
        containerCache = null;
        chestId = null;
        render();
        setTimeout(() => {
          if (!model) return;
          checkResult = model.selfCheck();
          render();
        }, 100);
      } catch (err) {
        toast(String(err instanceof Error ? err.message : err));
      }
    }
  }
  // 调试钩子（golden test 用）
  Object.assign(window as object, {
    __editor: {
      get model() {
        return model;
      },
      export: () => model?.exportText(),
      exportInfo: () => model?.exportSaveGameInfoText(),
      selfCheck: () => model?.selfCheck(),
    },
  });
}

void boot();
