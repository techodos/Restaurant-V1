import { describe, expect, it } from "vitest";
import { toApiError } from "@/server/errors";
import { addonGroupDraftSchema, categorySchema, menuItemOptionsSchema } from "@/server/validation/menu";
import { slugify } from "@/shared/utils";

/**
 * Menu admin rules that need no database: what a constraint violation tells the admin (errors.ts maps it by
 * constraint name — db/migrations 0004 and 0051) and the add-on group min/max rule at the trust boundary.
 */
const pg = (code: string, constraint?: string) => Object.assign(new Error("db"), { code, constraint });

describe("menu constraint violations -> admin messages", () => {
  it("names the clashing value instead of 'That record already exists.'", () => {
    expect(toApiError(pg("23505", "menu_items_restaurant_id_slug_key"))).toMatchObject({ code: "CONFLICT", message: expect.stringMatching(/menu item already uses this slug/) });
    expect(toApiError(pg("23505", "menu_categories_restaurant_id_slug_key"))).toMatchObject({ code: "CONFLICT", message: expect.stringMatching(/category already uses this slug/) });
    expect(toApiError(pg("23505", "menu_item_variants_menu_item_id_name_key"))).toMatchObject({ code: "CONFLICT", message: expect.stringMatching(/variant with that name/) });
    expect(toApiError(pg("23514", "menu_addon_groups_rule"))).toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("reports another restaurant's (or a deleted) parent as not found (0051 composite FKs)", () => {
    for (const constraint of ["menu_item_variants_item_same_restaurant", "menu_addon_groups_item_same_restaurant", "menu_addons_group_same_restaurant", "menu_items_category_same_restaurant"]) {
      expect(toApiError(pg("23503", constraint)).code).toBe("NOT_FOUND");
    }
  });

  it("tells another restaurant's row apart from another branch's (0029 guard, RB403)", () => {
    const guard = (message: string) => Object.assign(new Error(message), { code: "RB403" });
    expect(toApiError(guard("write outside the current restaurant (menu_item_variants)")).message).toBe("That belongs to another restaurant.");
    expect(toApiError(guard("write outside the caller's branch (orders)")).message).toMatch(/another branch/);
  });

  it("keeps the generic mapping for constraints it does not know", () => {
    expect(toApiError(pg("23505", "something_else_key"))).toEqual({ code: "CONFLICT", message: "That record already exists." });
    expect(toApiError(pg("23503", "order_items_order_id_fkey")).code).toBe("VALIDATION_ERROR");
  });
});

describe("add-on group / size drafts (saved with the dish)", () => {
  const addon = (name: string) => ({ name, price: "0" });

  it("refuses a minimum above the maximum before it reaches the database", () => {
    const result = addonGroupDraftSchema.safeParse({ name: "Sauces", minSelect: 3, maxSelect: 2, addons: [addon("a"), addon("b"), addon("c")] });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toContainEqual(["minSelect"]);
  });

  it("allows several choices (checkboxes): optional up to 3, or at least 2 of 4", () => {
    expect(addonGroupDraftSchema.safeParse({ name: "Toppings", minSelect: 0, maxSelect: 3, addons: [addon("a")] }).success).toBe(true);
    expect(addonGroupDraftSchema.safeParse({ name: "Toppings", minSelect: 2, maxSelect: 4, addons: [addon("a"), addon("b")] }).success).toBe(true);
  });

  it("refuses a required group with fewer options than guests must pick (the dish could never be ordered)", () => {
    const result = addonGroupDraftSchema.safeParse({ name: "Bread", minSelect: 1, maxSelect: 1, addons: [] });
    expect(result.error?.issues[0]).toMatchObject({ path: ["addons"], message: expect.stringMatching(/at least 1 option/) });
  });

  it("flags repeated names case-insensitively at the repeated row", () => {
    const sizes = menuItemOptionsSchema.safeParse({ variants: [{ name: "Large", price: "1" }, { name: " large ", price: "2" }], addonGroups: [] });
    expect(sizes.error?.issues[0]).toMatchObject({ path: ["variants", 1, "name"], message: expect.stringMatching(/already a size called "large"/) });
    const addons = addonGroupDraftSchema.safeParse({ name: "Dips", minSelect: 0, maxSelect: 2, addons: [addon("Mayo"), addon("MAYO")] });
    expect(addons.error?.issues[0]?.path).toEqual(["addons", 1, "name"]);
  });

  it("defaults `removed` to nothing and refuses a non-uuid row id", () => {
    expect(menuItemOptionsSchema.parse({ variants: [], addonGroups: [] }).removed).toEqual({ variants: [], addonGroups: [], addons: [] });
    expect(menuItemOptionsSchema.safeParse({ variants: [{ id: "x", name: "L", price: "1" }], addonGroups: [] }).success).toBe(false);
  });
});

describe("slugify (admin category / item forms)", () => {
  it("keeps Latin names readable and folds accents", () => {
    expect(slugify("  Croffle à la Mode!! ")).toBe("croffle-a-la-mode");
    expect(slugify("QA-AUDIT Grills", "category")).toBe("qa-audit-grills");
  });

  it("gives a non-Latin name a stable, valid slug instead of '' (the form could not be saved)", () => {
    const arabic = slugify("مشاوي", "category");
    expect(arabic).toMatch(/^category-[a-z0-9]+$/);
    expect(slugify("مشاوي", "category")).toBe(arabic);
    expect(slugify("حلويات", "category")).not.toBe(arabic);
    expect(categorySchema.safeParse({ name: "مشاوي", slug: arabic }).success).toBe(true);
    expect(slugify("   ")).toBe("");
  });
});
