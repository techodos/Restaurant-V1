import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `repositories/menu.ts`: an update can CLEAR the photo, description, short description and compare-at price (it used
 * `coalesce`, so emptying them in the admin form was silently ignored), returns the photo it replaced in the same
 * statement, and deletes return the photo addresses that went with the rows (a category only when it is empty). Also: a stored file's extension follows
 * its MIME type, never the uploaded file name. The database is faked: it records statements and answers by SQL shape.
 */
const { db } = vi.hoisted(() => ({
  db: {
    statements: [] as { sql: string; params: readonly unknown[] }[],
    answer: (() => []) as (sql: string) => Record<string, unknown>[],
  },
}));

vi.mock("@/server/db/registry", () => {
  const client = {
    query: async (sql: string, params: readonly unknown[] = []) => {
      db.statements.push({ sql, params });
      return db.answer(sql);
    },
    queryOne: async (sql: string, params: readonly unknown[] = []) => {
      db.statements.push({ sql, params });
      return db.answer(sql)[0] ?? null;
    },
    queryCount: async (sql: string, params: readonly unknown[] = []) => {
      db.statements.push({ sql, params });
      return Number(db.answer(sql)[0]?.count ?? 0);
    },
  };
  const transaction = async (_ctx: unknown, handler: (tx: typeof client) => Promise<unknown>) => handler(client);
  return { getDb: () => ({ read: transaction, write: transaction }) };
});

const fs = vi.hoisted(() => ({ written: [] as string[] }));
vi.mock("node:fs/promises", () => ({
  mkdir: vi.fn(async () => undefined),
  writeFile: vi.fn(async (file: string) => void fs.written.push(file)),
  unlink: vi.fn(async () => undefined),
}));
vi.mock("@/server/config", () => ({ config: { storage: { bucket: "restaurant-media", supabase: null } } }));

import { deleteCategory, deleteMenuItem, summaryOptionColumns, updateMenuItem } from "@/server/repositories/menu";
import type { MenuItemOptionsInput } from "@/server/repositories/menu";
import { uploadMedia } from "@/server/integrations/storage";

const ctx = { restaurantId: "11111111-1111-4111-8111-111111111111", userId: "u1" };
const row = { id: "item-1", restaurant_id: ctx.restaurantId, category_id: "c", name: "Dish", slug: "dish", base_price: "450", image_url: null, previous_image_url: "https://old.jpg" };

beforeEach(() => {
  db.statements = [];
  db.answer = () => [row];
  fs.written = [];
});

describe("updateMenuItem", () => {
  it("clears the fields the patch names with null, and returns the previous photo from the same statement", async () => {
    const result = await updateMenuItem("item-1", { imageUrl: null, description: null, shortDescription: null, compareAtPrice: null }, ctx);
    expect(db.statements).toHaveLength(1);
    const { sql, params } = db.statements[0]!;
    expect(sql).toMatch(/with previous as \(select image_url from menu_items where id = \$1\)/);
    expect(sql).toMatch(/image_url = case when 'imageUrl' = any\(\$21::text\[\]\) then \$7 else image_url end/);
    expect(sql).not.toMatch(/image_url = coalesce/);
    expect(params[20]).toEqual(["description", "shortDescription", "imageUrl", "compareAtPrice"]);
    expect(result.previousImageUrl).toBe("https://old.jpg");
    expect(result.item.imageUrl).toBeNull();
  });

  it("keeps fields the patch does not name", async () => {
    await updateMenuItem("item-1", { name: "Renamed" }, ctx);
    expect(db.statements[0]!.params[20]).toEqual([]);
  });
});

describe("deletes return the photos that went with the rows", () => {
  it("deleteMenuItem returns the item's photo", async () => {
    db.answer = () => [{ image_url: "https://dish.jpg" }];
    expect(await deleteMenuItem("item-1", ctx)).toBe("https://dish.jpg");
    expect(db.statements[0]!.sql).toMatch(/returning image_url/);
    db.answer = () => [];
    expect(await deleteMenuItem("gone", ctx)).toBeNull();
  });

  it("deleteCategory deletes an EMPTY category (row locked first) and returns its own photo", async () => {
    db.answer = (sql) => (/for update/.test(sql) ? [{ id: "cat-1" }] : /count\(\*\)/.test(sql) ? [{ count: 0 }] : [{ image_url: "https://cat.jpg" }]);
    expect(await deleteCategory("cat-1", ctx)).toEqual(["https://cat.jpg"]);
    expect(db.statements.map((s) => s.sql)).toEqual([
      expect.stringMatching(/from menu_categories where id = \$1 and restaurant_id = coalesce\(app\.current_restaurant_id\(\), restaurant_id\) for update/),
      expect.stringMatching(/select count\(\*\) from menu_items where category_id = \$1/),
      expect.stringMatching(/delete from menu_categories where id = \$1 returning image_url/),
    ]);
  });

  it("deleteCategory refuses a category that still has items (the FK would cascade and delete every dish in it)", async () => {
    db.answer = (sql) => (/for update/.test(sql) ? [{ id: "cat-1" }] : /count\(\*\)/.test(sql) ? [{ count: 3 }] : []);
    await expect(deleteCategory("cat-1", ctx)).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringMatching(/still has 3 items/) });
    expect(db.statements.some((s) => /delete from/.test(s.sql))).toBe(false);
  });

  it("deleteCategory of another restaurant's (or an already deleted) category deletes nothing", async () => {
    db.answer = () => [];
    expect(await deleteCategory("cat-x", ctx)).toEqual([]);
    expect(db.statements).toHaveLength(1);
  });
});

describe("updateMenuItem with options: the dish, its sizes and add-ons in ONE transaction, set-based", () => {
  const V = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", G = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", A = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd", E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const options: MenuItemOptionsInput = {
    variants: [{ id: V, name: "Regular", price: "400" }, { name: "Large", price: "600" }],
    addonGroups: [
      { id: G, name: "Toppings", minSelect: 0, maxSelect: 3, addons: [{ id: A, name: "Cheese", price: "50" }, { name: "Olives", price: "40" }] },
      { name: "Crust", minSelect: 1, maxSelect: 1, addons: [{ name: "Thin", price: "0" }] },
    ],
    removed: { variants: [D], addonGroups: [], addons: [E] },
  };
  const flat = (sql: string) => sql.replace(/\s+/g, " ");
  /** the fake database: the item statement returns the dish; an UPDATE ... returning id echoes every id it was sent */
  const answer = (sql: string, params: readonly unknown[]) =>
    /with previous/.test(sql) ? [row] : /^\s*update menu_(item_variants|addon_groups|addons)/.test(sql) ? (params.find(Array.isArray) as string[]).map((id) => ({ id })) : [];

  beforeEach(() => {
    db.answer = () => [row];
  });

  async function run(input: MenuItemOptionsInput) {
    const statements: { sql: string; params: readonly unknown[] }[] = [];
    db.answer = (sql) => {
      const params = db.statements.at(-1)!.params;
      statements.push({ sql: flat(sql), params });
      return answer(sql, params);
    };
    return { result: await updateMenuItem("item-1", { name: "Dish" }, ctx, input), statements };
  }

  it("writes ANY number of rows in one statement per table and kind, deletes first, all pinned to the dish", async () => {
    const { result, statements } = await run(options);
    const kinds = statements.map(({ sql }) => sql.match(/^(with previous|with removed_addons|update menu_\w+|insert into menu_\w+|select coalesce)/)?.[1]);
    expect(kinds).toEqual([
      "with previous", // the dish
      "with removed_addons", // every delete, one statement
      "update menu_item_variants",
      "insert into menu_item_variants",
      "update menu_addon_groups",
      "insert into menu_addon_groups",
      "update menu_addons",
      "insert into menu_addons",
      "select coalesce", // the saved options, one statement
    ]);
    const [, deletes, variantUpdate, variantInsert, groupUpdate, groupInsert, addonUpdate, addonInsert] = statements;
    expect(deletes!.params).toEqual(["item-1", [E], [], [D]]);
    expect(deletes!.sql).toMatch(/g\.menu_item_id = \$1.*menu_item_id = \$1.*menu_item_id = \$1/);
    expect(variantUpdate!.sql).toMatch(/where v\.id = x\.id and v\.menu_item_id = \$1/);
    expect(variantUpdate!.params).toEqual(["item-1", [V], ["Regular"], ["400"], ["absolute"], [1]]);
    expect(variantInsert!.params).toEqual(["item-1", ctx.restaurantId, ["Large"], ["600"], ["absolute"], [2]]);
    expect(groupUpdate!.sql).toMatch(/is_required = x\.min_select > 0/);
    expect(groupUpdate!.params).toEqual(["item-1", [G], ["Toppings"], [0], [3], [1]]);
    const newGroupId = (groupInsert!.params[2] as string[])[0]!;
    expect(newGroupId).toMatch(/^[0-9a-f-]{36}$/); // made here, so its add-ons go in the same add-on insert
    expect(addonUpdate!.sql).toMatch(/where a\.id = x\.id and a\.addon_group_id = x\.group_id/);
    expect(addonUpdate!.params).toEqual([[A], [G], ["Cheese"], ["50"], [1]]);
    expect(addonInsert!.params).toEqual([ctx.restaurantId, [G, newGroupId], ["Olives", "Thin"], ["40", "0"], [2, 1]]);
    expect(Array.isArray(result.item.variants) && Array.isArray(result.item.addonGroups)).toBe(true);
  });

  it("skips the statements it does not need (an edit of existing rows only: dish + 3 updates + re-read)", async () => {
    const { statements } = await run({ variants: [{ id: V, name: "Regular", price: "450" }], addonGroups: [{ id: G, name: "Toppings", minSelect: 0, maxSelect: 2, addons: [{ id: A, name: "Cheese", price: "55" }] }], removed: { variants: [], addonGroups: [], addons: [] } });
    expect(statements).toHaveLength(5);
  });

  it("fails the whole save when an edited row was deleted elsewhere (nothing silently re-created)", async () => {
    db.answer = (sql) => (/with previous/.test(sql) ? [row] : []);
    await expect(updateMenuItem("item-1", { name: "Dish" }, ctx, { ...options, removed: { variants: [], addonGroups: [], addons: [] } })).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: expect.stringMatching(/The size "Regular" was deleted in another tab/),
    });
  });

  it("without options touches nothing but the dish", async () => {
    await updateMenuItem("item-1", { name: "Dish" }, ctx);
    expect(db.statements).toHaveLength(1);
  });
});

describe("summaryOptionColumns (storefront snapshot: SUMMARY_COLUMNS' option rules, in memory)", () => {
  const size = (price: string, priceMode: "absolute" | "delta", isAvailable = true) => ({ id: "v", menuItemId: "i", name: "s", price, priceMode, isDefault: false, isAvailable, sortOrder: 0 });
  const group = (isActive: boolean, isRequired: boolean) => ({ id: "g", menuItemId: "i", name: "g", description: null, isRequired, minSelect: isRequired ? 1 : 0, maxSelect: 1, sortOrder: 0, isActive, addons: [] });

  it("price from = cheapest AVAILABLE size (delta adds to the base), else the base price; exact decimals", () => {
    expect(summaryOptionColumns("450.00", [size("600.00", "absolute"), size("120.10", "delta"), size("100.00", "absolute", false)], []).price_from).toBe("570.10");
    expect(summaryOptionColumns("0.10", [size("0.20", "delta")], []).price_from).toBe("0.30");
    expect(summaryOptionColumns("450.00", [size("100.00", "absolute", false)], [])).toEqual({ price_from: "450.00", has_variants: false, has_addons: false, requires_selection: false });
  });

  it("a choice is required by an available size or an ACTIVE required group", () => {
    expect(summaryOptionColumns("1.00", [], [group(true, false)])).toMatchObject({ has_addons: true, requires_selection: false });
    expect(summaryOptionColumns("1.00", [], [group(true, true)]).requires_selection).toBe(true);
    expect(summaryOptionColumns("1.00", [], [group(false, true)])).toMatchObject({ has_addons: false, requires_selection: false });
    expect(summaryOptionColumns("1.00", [size("2.00", "absolute")], []).requires_selection).toBe(true);
  });
});

describe("stored file names", () => {
  it("take the extension from the MIME type, not the client's file name", async () => {
    const upload = (name: string, type: string) => uploadMedia(ctx.restaurantId, { name, type, size: 10, arrayBuffer: async () => new ArrayBuffer(10) });
    expect((await upload("photo.html", "image/png")).path).toMatch(/^[\w-]+\/[0-9a-f-]{36}\.png$/);
    expect((await upload("IMG_0001.JPEG", "image/jpeg")).url).toMatch(/^\/api\/media\/.+\.jpg$/);
    expect(fs.written.every((file) => !file.endsWith(".html"))).toBe(true);
  });
});
