import { randomUUID } from "node:crypto";
import { type DbClient } from "@/server/db/database";
import { getDb } from "@/server/db/registry";
import { type RequestContext } from "@/server/context";
import { mapAddonGroup, mapMenuCategory, mapMenuItem, mapVariant, mapAddon, num, str, type Row } from "@/server/db/mappers";
import Decimal from "decimal.js";
import type { MenuAddonGroup, MenuCategory, MenuItem, MenuItemSummary, MenuItemVariant } from "@/shared/contract/models";
import { dec, toMoney } from "@/shared/money";
import { parseAvailabilityWindow } from "@/shared/hours";
import { errors } from "@/server/errors";
import type { OrderableMenuItem } from "@/server/domain/menu-selection";

/**
 * Menu data access. The "summary" projection is what storefront cards and the
 * admin table need (price-from, variant/add-on flags, rating) computed in SQL so
 * the browser never has to load the whole menu to filter it.
 * `requires_selection` = a choice is needed before adding: a size (any available variant; without one the order would
 * silently take the default) or a required add-on group. It drives the add buttons (customize icon / "Customize"
 * instead of the one-tap "+").
 */
export const SUMMARY_COLUMNS = `
  mi.*,
  mc.name as category_name,
  mc.slug as category_slug,
  coalesce((
    select min(case when v.price_mode = 'absolute' then v.price else mi.base_price + v.price end)
    from menu_item_variants v where v.menu_item_id = mi.id and v.is_available
  ), mi.base_price)::numeric(12,2) as price_from,
  exists (select 1 from menu_item_variants v where v.menu_item_id = mi.id and v.is_available) as has_variants,
  exists (select 1 from menu_addon_groups g where g.menu_item_id = mi.id and g.is_active) as has_addons,
  (exists (select 1 from menu_item_variants v where v.menu_item_id = mi.id and v.is_available)
    or exists (select 1 from menu_addon_groups g where g.menu_item_id = mi.id and g.is_active and g.is_required)) as requires_selection,
  (select avg(r.rating)::numeric(3,2) from reviews r where r.menu_item_id = mi.id and r.status = 'approved') as rating_average,
  (select count(*) from reviews r where r.menu_item_id = mi.id and r.status = 'approved') as rating_count
`;

/**
 * What a summary needs from the option tables, worked out from options already in memory — the same rules as the
 * `price_from` / `has_variants` / `has_addons` / `requires_selection` subqueries of SUMMARY_COLUMNS. The storefront
 * snapshot loads every size and group anyway; under RLS each of those per-dish subqueries ran the policy functions
 * on every option row it touched (measured 2026-12-16, 426 dishes as app_runtime: 683 ms of server time → 129 ms).
 */
export function summaryOptionColumns(
  basePrice: string,
  variants: readonly MenuItemVariant[],
  groups: readonly MenuAddonGroup[],
): { price_from: string; has_variants: boolean; has_addons: boolean; requires_selection: boolean } {
  const sizes = variants.filter((variant) => variant.isAvailable);
  const active = groups.filter((group) => group.isActive);
  const prices = sizes.map((variant) => (variant.priceMode === "absolute" ? dec(variant.price) : dec(basePrice).plus(variant.price)));
  return {
    price_from: toMoney(prices.length ? Decimal.min(...prices) : dec(basePrice)),
    has_variants: sizes.length > 0,
    has_addons: active.length > 0,
    requires_selection: sizes.length > 0 || active.some((group) => group.isRequired),
  };
}

/**
 * ONE dish's sizes and add-on groups (each with its add-ons) as two JSON columns of the SAME select as the dish
 * (`item` = the menu_items alias): one statement instead of four sequential ones (measured 2026-12-16: ~275 ms → ~72 ms,
 * the same for a 10-size / 10x8-add-on dish). For single dishes only — a whole menu is transfer-bound and JSON repeats
 * every key, so `listStorefrontMenu` reads plain rows. Ordered like the old per-table reads; prices travel as text so
 * they stay exact decimals. `availableOnly` drops sold-out sizes, inactive groups and unavailable add-ons.
 */
function optionColumnsSql(item: string, availableOnly = false): string {
  return `
  coalesce((select json_agg(json_build_object(
              'id', v.id, 'menu_item_id', v.menu_item_id, 'name', v.name, 'price', v.price::text,
              'price_mode', v.price_mode, 'is_default', v.is_default, 'is_available', v.is_available,
              'sort_order', v.sort_order) order by v.sort_order, v.price)
            from menu_item_variants v where v.menu_item_id = ${item}.id ${availableOnly ? "and v.is_available" : ""}), '[]') as variant_rows,
  coalesce((select json_agg(json_build_object(
              'id', g.id, 'menu_item_id', g.menu_item_id, 'name', g.name, 'description', g.description,
              'is_required', g.is_required, 'min_select', g.min_select, 'max_select', g.max_select,
              'sort_order', g.sort_order, 'is_active', g.is_active,
              'addons', coalesce((select json_agg(json_build_object(
                          'id', a.id, 'addon_group_id', a.addon_group_id, 'name', a.name, 'description', a.description,
                          'price', a.price::text, 'is_default', a.is_default, 'is_available', a.is_available,
                          'max_quantity', a.max_quantity, 'sort_order', a.sort_order) order by a.sort_order, a.name)
                        from menu_addons a where a.addon_group_id = g.id ${availableOnly ? "and a.is_available" : ""}), '[]'))
              order by g.sort_order, g.name)
            from menu_addon_groups g where g.menu_item_id = ${item}.id ${availableOnly ? "and g.is_active" : ""}), '[]') as group_rows`;
}

/** The `variant_rows` / `group_rows` columns of `optionColumnsSql` (or `orderableItemsSql`) → the item's options. */
function mapOptionColumns(row: Row): Pick<MenuItem, "variants" | "addonGroups"> {
  return {
    variants: (row.variant_rows as Row[]).map(mapVariant),
    addonGroups: (row.group_rows as (Row & { addons: Row[] })[]).map((group) => mapAddonGroup(group, group.addons.map(mapAddon))),
  };
}

export interface MenuListFilters {
  categoryId?: string;
  categorySlug?: string;
  search?: string;
  featuredOnly?: boolean;
  availableOnly?: boolean;
  includeInactive?: boolean;
  ids?: string[];
  /** storefront sections address menu items by slug */
  slugs?: string[];
  excludeIds?: string[];
  dietaryTags?: string[];
  limit?: number;
  offset?: number;
  orderBy?: "menu" | "price_asc" | "price_desc" | "name" | "popularity";
}

export function mapMenuItemSummary(row: Row): MenuItemSummary {
  return {
    id: str(row.id),
    name: str(row.name),
    slug: str(row.slug),
    description: str(row.description),
    imageUrl: row.image_url ? str(row.image_url) : null,
    basePrice: num(row.base_price).toFixed(2),
    compareAtPrice: row.compare_at_price === null || row.compare_at_price === undefined ? null : num(row.compare_at_price).toFixed(2),
    isAvailable: Boolean(row.is_available) && Boolean(row.is_active),
    isFeatured: Boolean(row.is_featured),
    isBuffetPackage: Boolean(row.is_buffet_package),
    hasVariants: Boolean(row.has_variants),
    hasAddons: Boolean(row.has_addons),
    requiresSelection: Boolean(row.requires_selection),
    priceFrom: num(row.price_from).toFixed(2),
    prepTimeMinutes: num(row.prep_time_minutes, 15),
    dietaryTags: Array.isArray(row.dietary_tags) ? (row.dietary_tags as string[]) : [],
    spiceLevel: num(row.spice_level),
    categoryId: str(row.category_id),
    categorySlug: row.category_slug ? str(row.category_slug) : undefined,
    categoryName: row.category_name ? str(row.category_name) : undefined,
  };
}

export async function listCategories(
  restaurantId: string,
  ctx: RequestContext = {},
  options: { includeInactive?: boolean; withCounts?: boolean } = {},
): Promise<MenuCategory[]> {
  const rows = await getDb({ restaurantId }).query<Row>(
    ctx,
    `select mc.*, ${
      options.withCounts
        ? `(select count(*) from menu_items mi where mi.category_id = mc.id and mi.is_active) as item_count`
        : "null::int as item_count"
    }
     from menu_categories mc
     where mc.restaurant_id = $1 ${options.includeInactive ? "" : "and mc.is_active"}
     order by mc.sort_order, mc.name`,
    [restaurantId],
  );
  return rows.map(mapMenuCategory);
}

export async function listMenuItems(
  restaurantId: string,
  filters: MenuListFilters = {},
  ctx: RequestContext = {},
): Promise<MenuItemSummary[]> {
  const params: unknown[] = [restaurantId];
  const conditions: string[] = ["mi.restaurant_id = $1"];

  if (!filters.includeInactive) conditions.push("mi.is_active");
  if (filters.availableOnly) conditions.push("mi.is_available");
  if (filters.featuredOnly) conditions.push("mi.is_featured");
  if (filters.categoryId) {
    params.push(filters.categoryId);
    conditions.push(`mi.category_id = $${params.length}`);
  }
  if (filters.categorySlug) {
    params.push(filters.categorySlug);
    conditions.push(`mc.slug = $${params.length}`);
  }
  if (filters.search?.trim()) {
    params.push(`%${filters.search.trim()}%`);
    conditions.push(`(mi.name ilike $${params.length} or mi.description ilike $${params.length} or mc.name ilike $${params.length})`);
  }
  if (filters.ids?.length) {
    params.push(filters.ids);
    conditions.push(`mi.id = any($${params.length}::uuid[])`);
  }
  if (filters.slugs?.length) {
    params.push(filters.slugs);
    conditions.push(`mi.slug = any($${params.length}::text[])`);
  }
  if (filters.excludeIds?.length) {
    params.push(filters.excludeIds);
    conditions.push(`not (mi.id = any($${params.length}::uuid[]))`);
  }
  if (filters.dietaryTags?.length) {
    params.push(filters.dietaryTags);
    conditions.push(`mi.dietary_tags && $${params.length}::text[]`);
  }

  const order =
    filters.orderBy === "price_asc"
      ? "mi.base_price asc, mi.sort_order"
      : filters.orderBy === "price_desc"
        ? "mi.base_price desc, mi.sort_order"
        : filters.orderBy === "name"
          ? "mi.name asc"
          : filters.orderBy === "popularity"
            ? `(select count(*) from order_items oi
                 join orders o on o.id = oi.order_id
                where oi.menu_item_id = mi.id and o.status <> 'cancelled') desc, mi.sort_order`
            : "mc.sort_order, mi.sort_order, mi.name";

  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);
  const offset = Math.max(filters.offset ?? 0, 0);
  params.push(limit);
  const limitParam = `$${params.length}`;
  params.push(offset);
  const offsetParam = `$${params.length}`;

  const rows = await getDb({ restaurantId }).query<Row>(
    ctx,
    `select ${SUMMARY_COLUMNS}
     from menu_items mi
     join menu_categories mc on mc.id = mi.category_id
     where ${conditions.join(" and ")}
     order by ${order}
     limit ${limitParam} offset ${offsetParam}`,
    params,
  );
  return rows.map(mapMenuItemSummary);
}

export async function countMenuItems(
  restaurantId: string,
  filters: MenuListFilters = {},
  ctx: RequestContext = {},
): Promise<number> {
  const params: unknown[] = [restaurantId];
  const conditions: string[] = ["mi.restaurant_id = $1"];
  if (!filters.includeInactive) conditions.push("mi.is_active");
  if (filters.availableOnly) conditions.push("mi.is_available");
  if (filters.featuredOnly) conditions.push("mi.is_featured");
  if (filters.search?.trim()) {
    params.push(`%${filters.search.trim()}%`);
    conditions.push(`(mi.name ilike $${params.length} or mi.description ilike $${params.length})`);
  }
  const row = await getDb({ restaurantId }).queryOne<{ count: string }>(
    ctx,
    `select count(*) from menu_items mi join menu_categories mc on mc.id = mi.category_id where ${conditions.join(" and ")}`,
    params,
  );
  return row ? Number.parseInt(row.count, 10) : 0;
}

/** Full item with variants and add-on groups (used by the item modal + checkout). */
export async function getMenuItem(
  restaurantId: string,
  identifier: { id?: string; slug?: string },
  ctx: RequestContext = {},
  options: { includeUnavailable?: boolean } = {},
): Promise<MenuItem | null> {
  const db = getDb({ restaurantId });
  return db.read(ctx, async (tx) => {
    const where: string[] = ["mi.restaurant_id = $1"];
    const params: unknown[] = [restaurantId];
    if (identifier.id) {
      params.push(identifier.id);
      where.push(`mi.id = $${params.length}`);
    } else if (identifier.slug) {
      params.push(identifier.slug);
      where.push(`mi.slug = $${params.length}`);
    } else {
      return null;
    }
    if (!options.includeUnavailable) where.push("mi.is_active");

    // the dish and all its options in ONE statement (it was four sequential ones: dish, sizes, groups, add-ons)
    const row = await tx.queryOne<Row>(
      `select ${SUMMARY_COLUMNS}, ${optionColumnsSql("mi", !options.includeUnavailable)} from menu_items mi
        join menu_categories mc on mc.id = mi.category_id
        where ${where.join(" and ")} limit 1`,
      params,
    );
    if (!row) return null;
    return { ...mapMenuItem(row), ...mapOptionColumns(row) };
  });
}

/** One active menu item in both shapes the storefront renders, read in a single pass. */
export interface StorefrontMenuRecord {
  /** full item; variants and add-on groups include unavailable ones (the UI shows them as sold out) */
  item: MenuItem;
  summary: MenuItemSummary;
  /** order lines on non-cancelled orders, used to rank "popular" items */
  popularity: number;
}

/**
 * The whole active menu for the storefront snapshot in four set-based statements (items, sizes, add-on groups,
 * add-ons) — never one query per item. Shaped for how it actually runs (app_runtime, RLS: every row a query touches
 * runs the policy functions, which Postgres cannot inline), measured 2026-12-16 on a 426-dish / 4,800-option menu:
 *  - the item statement drops SUMMARY_COLUMNS' five per-dish option subqueries (price from, has sizes / add-ons,
 *    requires a choice); `summaryOptionColumns` works them out from the options loaded below (683 → 129 ms server);
 *  - option reads take only the columns the mappers use, by `restaurant_id` (indexed, 0053) — no join through
 *    menu_items, which ran the policies on the dishes again for every statement;
 *  - plain rows, not per-dish JSON: the whole menu is transfer-bound and JSON repeats every key (3.8 s vs 1.8 s).
 * Options of inactive dishes come back too (a few rows) and are simply not attached. One RLS-enforced transaction,
 * like every other storefront read.
 */
export async function listStorefrontMenu(restaurantId: string, ctx: RequestContext = {}): Promise<StorefrontMenuRecord[]> {
  return getDb({ restaurantId }).read(ctx, async (tx) => {
    const items = await tx.query<Row>(
      `select mi.*, mc.name as category_name, mc.slug as category_slug,
         (select avg(r.rating)::numeric(3,2) from reviews r where r.menu_item_id = mi.id and r.status = 'approved') as rating_average,
         (select count(*) from reviews r where r.menu_item_id = mi.id and r.status = 'approved') as rating_count,
         (select count(*) from order_items oi
            join orders o on o.id = oi.order_id
           where oi.menu_item_id = mi.id and o.status <> 'cancelled')::int as popularity
       from menu_items mi
       join menu_categories mc on mc.id = mi.category_id
       where mi.restaurant_id = $1 and mi.is_active
       order by mc.sort_order, mi.sort_order, mi.name`,
      [restaurantId],
    );
    const variants = await tx.query<Row>(
      `select id, menu_item_id, name, price::text as price, price_mode, is_default, is_available, sort_order
         from menu_item_variants where restaurant_id = $1 order by sort_order, price`,
      [restaurantId],
    );
    const groups = await tx.query<Row>(
      `select id, menu_item_id, name, description, is_required, min_select, max_select, sort_order, is_active
         from menu_addon_groups where restaurant_id = $1 order by sort_order, name`,
      [restaurantId],
    );
    const addons = await tx.query<Row>(
      `select id, addon_group_id, name, description, price::text as price, is_default, is_available, max_quantity, sort_order
         from menu_addons where restaurant_id = $1 order by sort_order, name`,
      [restaurantId],
    );

    const variantsByItem = groupBy(variants, (row) => str(row.menu_item_id));
    const groupsByItem = groupBy(groups, (row) => str(row.menu_item_id));
    const addonsByGroup = groupBy(addons, (row) => str(row.addon_group_id));

    return items.map((row) => {
      const { costPrice: _costPrice, ...item } = mapMenuItem(row);
      const itemVariants = (variantsByItem.get(item.id) ?? []).map(mapVariant);
      const addonGroups = (groupsByItem.get(item.id) ?? []).map((group) => mapAddonGroup(group, (addonsByGroup.get(str(group.id)) ?? []).map(mapAddon)));
      return {
        item: { ...item, variants: itemVariants, addonGroups },
        summary: mapMenuItemSummary({ ...row, ...summaryOptionColumns(item.basePrice, itemVariants, addonGroups) }),
        popularity: num(row.popularity),
      };
    });
  });
}

function groupBy(rows: readonly Row[], key: (row: Row) => string): Map<string, Row[]> {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const value = key(row);
    const list = grouped.get(value);
    if (list) list.push(row);
    else grouped.set(value, [row]);
  }
  return grouped;
}

/**
 * The projection `resolveMenuSelection` needs for a set of items — item, its category's flags, variants,
 * add-on groups and add-ons — as ONE select (`restaurantParam`/`idsParam` are the placeholders to use).
 * Shared by `loadOrderableItems` and the order transaction's single combined read (`createOrder`).
 *
 * Only the columns the resolver reads are selected, on purpose: on the hosted pooler a response's time
 * grows with its size (measured 2026-09-28: `mi.*` + whole variant/add-on rows ≈ 14 KB took 0.7–2.9 s
 * for five items; this projection is one ordinary round trip, ~0.36 s). Prices travel as text so they
 * stay exact decimals, even inside JSON.
 */
export function orderableItemsSql(restaurantParam: string, idsParam: string, locationParam = "null"): string {
  return `select mi.id, mi.restaurant_id, mi.category_id, mi.name, mi.slug, mi.image_url, mi.base_price::text as base_price,
            mi.is_active,
            (mi.is_available and coalesce((
              select mo.is_available from menu_item_location_overrides mo
              where mo.menu_item_id = mi.id and mo.location_id = ${locationParam}::uuid
            ), true)) as is_available,
            mi.prep_time_minutes, mi.availability, mi.is_buffet_package,
            mc.is_active as category_active, mc.availability as category_availability,
            coalesce((select json_agg(json_build_object(
                        'id', v.id, 'menu_item_id', v.menu_item_id, 'name', v.name, 'price', v.price::text,
                        'price_mode', v.price_mode, 'is_default', v.is_default, 'is_available', v.is_available,
                        'sort_order', v.sort_order))
                      from menu_item_variants v where v.menu_item_id = mi.id), '[]') as variant_rows,
            coalesce((select json_agg(json_build_object(
                        'id', g.id, 'menu_item_id', g.menu_item_id, 'name', g.name, 'min_select', g.min_select,
                        'max_select', g.max_select, 'sort_order', g.sort_order, 'is_active', g.is_active,
                        'addons', coalesce((select json_agg(json_build_object(
                                    'id', a.id, 'addon_group_id', a.addon_group_id, 'name', a.name, 'price', a.price::text,
                                    'is_default', a.is_default, 'is_available', a.is_available,
                                    'max_quantity', a.max_quantity, 'sort_order', a.sort_order))
                                  from menu_addons a where a.addon_group_id = g.id), '[]')))
                      from menu_addon_groups g where g.menu_item_id = mi.id), '[]') as group_rows
       from menu_items mi
       join menu_categories mc on mc.id = mi.category_id
      where mi.restaurant_id = ${restaurantParam} and mi.id = any(${idsParam}::uuid[])`;
}

/** Rows of `orderableItemsSql` (plain columns or the same row as JSON) → resolver input, keyed by item id. */
export function mapOrderableItems(rows: readonly Row[]): Map<string, OrderableMenuItem> {
  const found = new Map<string, OrderableMenuItem>();
  for (const row of rows) {
    const item = { ...mapMenuItem(row), ...mapOptionColumns(row) };
    found.set(item.id, {
      item,
      category: { isActive: Boolean(row.category_active), availability: parseAvailabilityWindow(row.category_availability) },
    });
  }
  return found;
}

/** `orderableItemsSql` on the caller's open transaction. */
export async function loadOrderableItems(
  tx: DbClient,
  restaurantId: string,
  itemIds: readonly string[],
  locationId: string | null = null,
): Promise<Map<string, OrderableMenuItem>> {
  if (itemIds.length === 0) return new Map();
  return mapOrderableItems(
    await tx.query<Row>(orderableItemsSql("$1", "$2", "$3"), [restaurantId, [...new Set(itemIds)], locationId]),
  );
}

/** `loadOrderableItems` in its own read transaction (the storefront cache is off). */
export async function listOrderableItems(
  restaurantId: string,
  itemIds: readonly string[],
  ctx: RequestContext = {},
  locationId: string | null = null,
): Promise<Map<string, OrderableMenuItem>> {
  if (itemIds.length === 0) return new Map();
  return getDb({ restaurantId }).read(ctx, (tx) => loadOrderableItems(tx, restaurantId, itemIds, locationId));
}

export interface CreateMenuItemInput {
  categoryId: string;
  name: string;
  slug: string;
  description?: string | null;
  shortDescription?: string | null;
  imageUrl?: string | null;
  basePrice: string;
  compareAtPrice?: string | null;
  prepTimeMinutes?: number;
  spiceLevel?: number;
  isActive?: boolean;
  isAvailable?: boolean;
  isFeatured?: boolean;
  isBuffetPackage?: boolean;
  dietaryTags?: string[];
  allergens?: string[];
  sortOrder?: number;
  availability?: unknown;
  calories?: number | null;
}

export async function createMenuItem(
  restaurantId: string,
  input: CreateMenuItemInput,
  ctx: RequestContext,
  /** the dish's sizes / add-ons, written in the same transaction */
  options?: MenuItemOptionsInput,
): Promise<MenuItem> {
  const db = getDb({ restaurantId });
  return db.write(ctx, async (tx) => {
    const row = await tx.queryOne<Row>(
      `insert into menu_items
         (restaurant_id, category_id, name, slug, description, short_description, image_url, base_price,
          compare_at_price, prep_time_minutes, spice_level, is_active, is_available, is_featured,
          dietary_tags, allergens, sort_order, availability, calories, is_buffet_package)
       values ($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9::numeric,coalesce($10,15),coalesce($11,0),
               coalesce($12,true),coalesce($13,true),coalesce($14,false),coalesce($15::text[],'{}'),coalesce($16::text[],'{}'),
               coalesce($17, (select coalesce(max(sort_order),0)+1 from menu_items where category_id = $2)),
               coalesce($18::jsonb,'{}'::jsonb), $19, coalesce($20,false))
       returning *`,
      [
        restaurantId, input.categoryId, input.name, input.slug, input.description ?? null,
        input.shortDescription ?? null, input.imageUrl ?? null, input.basePrice,
        input.compareAtPrice ?? null, input.prepTimeMinutes ?? null, input.spiceLevel ?? null,
        input.isActive ?? null, input.isAvailable ?? null, input.isFeatured ?? null,
        input.dietaryTags ?? null, input.allergens ?? null, input.sortOrder ?? null,
        input.availability === undefined ? null : JSON.stringify(input.availability), input.calories ?? null,
        input.isBuffetPackage ?? null,
      ],
    );
    if (!row) throw new Error("Menu item insert failed");
    const item = mapMenuItem(row);
    if (options) {
      await syncMenuItemOptions(tx, restaurantId, item.id, options);
      await withOptions(tx, item);
    }
    return item;
  });
}

/** Optional columns a patch can clear: a key present with `null` empties it; an absent key keeps the stored value. */
const CLEARABLE_ITEM_FIELDS = ["description", "shortDescription", "imageUrl", "compareAtPrice"] as const;

/**
 * Updates one item. Returns the saved item plus the photo address it had BEFORE this statement (same statement, via the
 * CTE's snapshot), so the caller can clean up an uploaded photo that was replaced or removed.
 */
export async function updateMenuItem(
  itemId: string,
  patch: Partial<CreateMenuItemInput> & { categoryId?: string },
  ctx: RequestContext,
  /** the dish's sizes / add-ons, written in the same transaction */
  options?: MenuItemOptionsInput,
): Promise<{ item: MenuItem; previousImageUrl: string | null }> {
  const db = getDb(ctx);
  // `coalesce` alone could never clear these: emptying the photo, description or compare-at price in the form was ignored
  const cleared = CLEARABLE_ITEM_FIELDS.filter((key) => key in patch);
  return db.write(ctx, async (tx) => {
    const row = await tx.queryOne<Row>(
      `with previous as (select image_url from menu_items where id = $1)
       update menu_items set
         category_id = coalesce($2, category_id),
         name = coalesce($3, name),
         slug = coalesce($4, slug),
         description = case when 'description' = any($21::text[]) then $5 else description end,
         short_description = case when 'shortDescription' = any($21::text[]) then $6 else short_description end,
         image_url = case when 'imageUrl' = any($21::text[]) then $7 else image_url end,
         base_price = coalesce($8::numeric, base_price),
         compare_at_price = case when 'compareAtPrice' = any($21::text[]) then $9::numeric else compare_at_price end,
         prep_time_minutes = coalesce($10, prep_time_minutes),
         spice_level = coalesce($11, spice_level),
         is_active = coalesce($12, is_active),
         is_available = coalesce($13, is_available),
         is_featured = coalesce($14, is_featured),
         dietary_tags = coalesce($15, dietary_tags),
         allergens = coalesce($16, allergens),
         sort_order = coalesce($17, sort_order),
         availability = coalesce($18::jsonb, availability),
         calories = coalesce($19, calories),
         is_buffet_package = coalesce($20, is_buffet_package)
       where id = $1
       returning menu_items.*, (select image_url from previous) as previous_image_url`,
      [
        itemId, patch.categoryId ?? null, patch.name ?? null, patch.slug ?? null, patch.description ?? null,
        patch.shortDescription ?? null, patch.imageUrl ?? null, patch.basePrice ?? null,
        patch.compareAtPrice ?? null, patch.prepTimeMinutes ?? null, patch.spiceLevel ?? null,
        patch.isActive ?? null, patch.isAvailable ?? null, patch.isFeatured ?? null,
        patch.dietaryTags ?? null, patch.allergens ?? null, patch.sortOrder ?? null,
        patch.availability === undefined ? null : JSON.stringify(patch.availability), patch.calories ?? null,
        patch.isBuffetPackage ?? null, cleared,
      ],
    );
    if (!row) throw errors.notFound("Menu item");
    const item = mapMenuItem(row);
    if (options) {
      await syncMenuItemOptions(tx, str(row.restaurant_id), itemId, options);
      await withOptions(tx, item);
    }
    return { item, previousImageUrl: row.previous_image_url ? str(row.previous_image_url) : null };
  });
}

/** Deletes one item; returns the photo address it had, for clean-up of an uploaded photo. */
export async function deleteMenuItem(itemId: string, ctx: RequestContext): Promise<string | null> {
  return getDb(ctx).write(ctx, async (tx) => {
    const row = await tx.queryOne<Row>(`delete from menu_items where id = $1 returning image_url`, [itemId]);
    return row?.image_url ? str(row.image_url) : null;
  });
}

export async function setMenuItemAvailability(
  itemId: string,
  patch: { isAvailable?: boolean; isActive?: boolean; isFeatured?: boolean },
  ctx: RequestContext,
): Promise<MenuItem> {
  const db = getDb(ctx);
  return db.write(ctx, async (tx) => {
    const row = await tx.queryOne<Row>(
      `update menu_items set
         is_available = coalesce($2, is_available),
         is_active = coalesce($3, is_active),
         is_featured = coalesce($4, is_featured)
       where id = $1 returning *`,
      [itemId, patch.isAvailable ?? null, patch.isActive ?? null, patch.isFeatured ?? null],
    );
    if (!row) throw errors.notFound("Menu item");
    return mapMenuItem(row);
  });
}

/**
 * Positions for a reorder in ONE statement (it was one UPDATE per row, one after another: ~0.35 s per
 * item on the hosted pooler). Position = index in the list, as before; an id listed twice keeps its LAST
 * position, as the old loop did.
 */
function positions(ids: readonly string[]): { ids: string[]; positions: number[] } {
  const last = new Map<string, number>();
  ids.forEach((id, index) => last.set(id, index));
  return { ids: [...last.keys()], positions: [...last.values()] };
}

/** Per-branch availability overrides for one item, keyed by location id (missing = available). */
export async function getItemLocationOverrides(itemId: string, ctx: RequestContext): Promise<Map<string, boolean>> {
  const rows = await getDb(ctx).query<Row>(
    ctx,
    `select location_id, is_available from menu_item_location_overrides where menu_item_id = $1`,
    [itemId],
  );
  return new Map(rows.map((row) => [str(row.location_id), Boolean(row.is_available)]));
}

/**
 * Every "off at this branch" override of a restaurant, as location id -> item ids. The storefront
 * snapshot holds this so a branch's menu can be shown (and the tray previewed) without a database read.
 */
export async function listBranchUnavailableItems(restaurantId: string, ctx: RequestContext): Promise<Record<string, string[]>> {
  const rows = await getDb(ctx).query<Row>(
    ctx,
    `select location_id, menu_item_id from menu_item_location_overrides where restaurant_id = $1 and not is_available`,
    [restaurantId],
  );
  const byLocation: Record<string, string[]> = {};
  for (const row of rows) (byLocation[str(row.location_id)] ??= []).push(str(row.menu_item_id));
  return byLocation;
}

/** One branch's overrides for every item, keyed by item id (missing = available). Admin menu list. */
export async function getLocationItemOverrides(locationId: string, ctx: RequestContext): Promise<Map<string, boolean>> {
  const rows = await getDb(ctx).query<Row>(
    ctx,
    `select menu_item_id, is_available from menu_item_location_overrides where location_id = $1`,
    [locationId],
  );
  return new Map(rows.map((row) => [str(row.menu_item_id), Boolean(row.is_available)]));
}

export async function setItemLocationAvailability(
  restaurantId: string,
  locationId: string,
  itemId: string,
  isAvailable: boolean,
  ctx: RequestContext,
): Promise<boolean> {
  // ONE statement: the branch and the item must both be this restaurant's (ids come from the browser) —
  // nothing is written otherwise and the caller reports NOT_FOUND
  return getDb(ctx).write(ctx, async (tx) => {
    const rows = await tx.query(
      `insert into menu_item_location_overrides (restaurant_id, location_id, menu_item_id, is_available)
       select $1, l.id, mi.id, $4
         from restaurant1s l, menu_items mi
        where l.id = $2 and l.restaurant_id = $1 and mi.id = $3 and mi.restaurant_id = $1
       on conflict (location_id, menu_item_id) do update set is_available = excluded.is_available, updated_at = now()
       returning id`,
      [restaurantId, locationId, itemId, isAvailable],
    );
    return rows.length > 0;
  });
}

export async function reorderMenuItems(itemIds: string[], ctx: RequestContext): Promise<void> {
  if (itemIds.length === 0) return;
  const order = positions(itemIds);
  await getDb(ctx).write(ctx, (tx) =>
    tx.query(
      `update menu_items m set sort_order = x.position
         from unnest($1::uuid[], $2::int[]) as x(id, position)
        where m.id = x.id`,
      [order.ids, order.positions],
    ),
  );
}

export interface CategoryInput {
  name: string;
  slug: string;
  description?: string | null;
  imageUrl?: string | null;
  icon?: string | null;
  isActive?: boolean;
  isFeatured?: boolean;
  sortOrder?: number;
  availability?: unknown;
}

export async function createCategory(
  restaurantId: string,
  input: CategoryInput,
  ctx: RequestContext,
): Promise<MenuCategory> {
  const db = getDb({ restaurantId });
  return db.write(ctx, async (tx) => {
    const row = await tx.queryOne<Row>(
      `insert into menu_categories
         (restaurant_id, name, slug, description, image_url, icon, is_active, is_featured, sort_order, availability)
       values ($1,$2,$3,nullif($4::text,''),nullif($5::text,''),$6,coalesce($7,true),coalesce($8,false),
               coalesce($9, (select coalesce(max(sort_order),0)+1 from menu_categories where restaurant_id = $1)),
               coalesce($10::jsonb,'{}'::jsonb))
       returning *`,
      [
        restaurantId, input.name, input.slug, input.description ?? null, input.imageUrl ?? null,
        input.icon ?? null, input.isActive ?? null, input.isFeatured ?? null, input.sortOrder ?? null,
        input.availability === undefined ? null : JSON.stringify(input.availability),
      ],
    );
    if (!row) throw new Error("Category insert failed");
    return mapMenuCategory(row);
  });
}

export async function updateCategory(
  categoryId: string,
  patch: Partial<CategoryInput>,
  ctx: RequestContext,
): Promise<MenuCategory> {
  const db = getDb(ctx);
  return db.write(ctx, async (tx) => {
    const row = await tx.queryOne<Row>(
      `update menu_categories set
         name = coalesce($2, name),
         slug = coalesce($3, slug),
         description = case when $4::text is null then description else nullif($4::text, '') end,
         image_url = case when $5::text is null then image_url else nullif($5::text, '') end,
         icon = coalesce($6, icon),
         is_active = coalesce($7, is_active),
         is_featured = coalesce($8, is_featured),
         sort_order = coalesce($9, sort_order),
         availability = coalesce($10::jsonb, availability)
       where id = $1 returning *`,
      [
        categoryId, patch.name ?? null, patch.slug ?? null, patch.description ?? null, patch.imageUrl ?? null,
        patch.icon ?? null, patch.isActive ?? null, patch.isFeatured ?? null, patch.sortOrder ?? null,
        patch.availability === undefined ? null : JSON.stringify(patch.availability),
      ],
    );
    if (!row) throw errors.notFound("Category");
    return mapMenuCategory(row);
  });
}

/**
 * Deletes an EMPTY category; returns its photo address (for clean-up of an uploaded photo). A category that still has
 * items is refused: the FK would cascade and silently delete every dish in it (the admin's confirm used to promise
 * "Items in it are not deleted"). The category row is locked first, so an item added at the same moment (its insert
 * needs a key-share lock on that row) waits and cannot be cascaded away between the count and the delete. Another
 * restaurant's id, or one already deleted, deletes nothing.
 */
export async function deleteCategory(categoryId: string, ctx: RequestContext): Promise<string[]> {
  return getDb(ctx).write(ctx, async (tx) => {
    const own = await tx.queryOne<Row>(
      `select id from menu_categories where id = $1 and restaurant_id = coalesce(app.current_restaurant_id(), restaurant_id) for update`,
      [categoryId],
    );
    if (!own) return [];
    const items = await tx.queryCount(`select count(*) from menu_items where category_id = $1`, [categoryId]);
    if (items > 0) {
      throw errors.conflict(
        `This category still has ${items} item${items === 1 ? "" : "s"}. Move ${items === 1 ? "it" : "them"} to another category or delete ${items === 1 ? "it" : "them"} first.`,
        { itemCount: items },
      );
    }
    const row = await tx.queryOne<Row>(`delete from menu_categories where id = $1 returning image_url`, [categoryId]);
    return row?.image_url ? [str(row.image_url)] : [];
  });
}

/** Same single-statement reorder as `reorderMenuItems`. */
export async function reorderCategories(categoryIds: string[], ctx: RequestContext): Promise<void> {
  if (categoryIds.length === 0) return;
  const order = positions(categoryIds);
  await getDb(ctx).write(ctx, (tx) =>
    tx.query(
      `update menu_categories c set sort_order = x.position
         from unnest($1::uuid[], $2::int[]) as x(id, position)
        where c.id = x.id`,
      [order.ids, order.positions],
    ),
  );
}

/** A size row as the item form sends it: `id` = an existing row of THIS item, no id = a new row. */
export interface VariantDraft {
  id?: string;
  name: string;
  price: string;
  priceMode?: "absolute" | "delta";
}

export interface AddonDraft {
  id?: string;
  name: string;
  price: string;
}

/** `minSelect` 0 = optional, >= 1 = required; `maxSelect` 1 = one choice (radio), > 1 = several (checkboxes). */
export interface AddonGroupDraft {
  id?: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  addons: AddonDraft[];
}

/**
 * Everything under one dish, saved with the dish by the form's one "Save changes". Rows are listed in display order
 * (their position becomes `sort_order`). Only rows named in `removed` are deleted — never "whatever was not sent" —
 * so a size another admin added after this form loaded survives this save.
 */
export interface MenuItemOptionsInput {
  variants: VariantDraft[];
  addonGroups: AddonGroupDraft[];
  removed: { variants: string[]; addonGroups: string[]; addons: string[] };
}

const STALE = "was deleted in another tab or by another admin. Refresh the page and try again.";

/**
 * Writes a dish's sizes, add-on groups and add-ons inside the CALLER's transaction (the item's own save), so the
 * dish and its options commit together or not at all. Set-based: at most one statement per table and kind (delete /
 * update / insert) however many rows the dish has — it was one statement per row (17 sequential round trips for a
 * dish with 3 sizes and 3 groups of 4, ~1.3 s). Every statement is pinned to `menuItemId` (an id from another dish
 * or restaurant matches nothing; 0051's composite FKs repeat that in the database). Existing rows keep the columns
 * the form does not edit (default size, availability, description, active).
 *
 * Order matters for the per-dish unique names: deletes first, then updates, then inserts — so removing or renaming
 * "Large" and adding a new "Large" in the same save does not clash.
 */
export async function syncMenuItemOptions(
  tx: DbClient,
  restaurantId: string,
  menuItemId: string,
  options: MenuItemOptionsInput,
): Promise<void> {
  const { removed } = options;
  if (removed.addons.length || removed.addonGroups.length || removed.variants.length) {
    // one statement; a group's own add-ons go with it (on delete cascade), so listing one of them too is harmless
    await tx.query(
      `with removed_addons as (
         delete from menu_addons a using menu_addon_groups g
          where a.id = any($2::uuid[]) and a.addon_group_id = g.id and g.menu_item_id = $1 returning a.id),
       removed_groups as (delete from menu_addon_groups where id = any($3::uuid[]) and menu_item_id = $1 returning id),
       removed_variants as (delete from menu_item_variants where id = any($4::uuid[]) and menu_item_id = $1 returning id)
       select (select count(*) from removed_addons) + (select count(*) from removed_groups) + (select count(*) from removed_variants) as count`,
      [menuItemId, removed.addons, removed.addonGroups, removed.variants],
    );
  }

  const variants = options.variants.map((variant, index) => ({ ...variant, priceMode: variant.priceMode ?? "absolute", sortOrder: index + 1 }));
  const keptVariants = variants.filter((variant) => variant.id);
  if (keptVariants.length) {
    const updated = await tx.query<Row>(
      `update menu_item_variants v
          set name = x.name, price = x.price, price_mode = x.price_mode, sort_order = x.sort_order
         from unnest($2::uuid[], $3::text[], $4::numeric[], $5::text[], $6::int[]) as x(id, name, price, price_mode, sort_order)
        where v.id = x.id and v.menu_item_id = $1
       returning v.id`,
      [menuItemId, ...columns(keptVariants, ["id", "name", "price", "priceMode", "sortOrder"])],
    );
    assertAllUpdated(keptVariants, updated, (variant) => `The size "${variant.name}"`);
  }
  const newVariants = variants.filter((variant) => !variant.id);
  if (newVariants.length) {
    await tx.query(
      `insert into menu_item_variants (restaurant_id, menu_item_id, name, price, price_mode, sort_order)
       select $2, $1, x.name, x.price, x.price_mode, x.sort_order
         from unnest($3::text[], $4::numeric[], $5::text[], $6::int[]) as x(name, price, price_mode, sort_order)`,
      [menuItemId, restaurantId, ...columns(newVariants, ["name", "price", "priceMode", "sortOrder"])],
    );
  }

  // new groups get their id here, so their add-ons are written in the same set-based statements as everyone else's
  const groups = options.addonGroups.map((group, index) => ({ ...group, isNew: !group.id, id: group.id ?? randomUUID(), sortOrder: index + 1 }));
  const keptGroups = groups.filter((group) => !group.isNew);
  if (keptGroups.length) {
    const updated = await tx.query<Row>(
      `update menu_addon_groups g
          set name = x.name, is_required = x.min_select > 0, min_select = x.min_select, max_select = x.max_select,
              sort_order = x.sort_order
         from unnest($2::uuid[], $3::text[], $4::int[], $5::int[], $6::int[]) as x(id, name, min_select, max_select, sort_order)
        where g.id = x.id and g.menu_item_id = $1
       returning g.id`,
      [menuItemId, ...columns(keptGroups, ["id", "name", "minSelect", "maxSelect", "sortOrder"])],
    );
    assertAllUpdated(keptGroups, updated, (group) => `The add-on group "${group.name}"`);
  }
  const newGroups = groups.filter((group) => group.isNew);
  if (newGroups.length) {
    await tx.query(
      `insert into menu_addon_groups (id, restaurant_id, menu_item_id, name, is_required, min_select, max_select, sort_order)
       select x.id, $2, $1, x.name, x.min_select > 0, x.min_select, x.max_select, x.sort_order
         from unnest($3::uuid[], $4::text[], $5::int[], $6::int[], $7::int[]) as x(id, name, min_select, max_select, sort_order)`,
      [menuItemId, restaurantId, ...columns(newGroups, ["id", "name", "minSelect", "maxSelect", "sortOrder"])],
    );
  }

  // add-ons of every group at once, each pinned to a group just verified (updated) or created under this dish
  const addons = groups.flatMap((group) => group.addons.map((addon, index) => ({ ...addon, groupId: group.id, sortOrder: index + 1 })));
  const keptAddons = addons.filter((addon) => addon.id);
  if (keptAddons.length) {
    const updated = await tx.query<Row>(
      `update menu_addons a
          set name = x.name, price = x.price, sort_order = x.sort_order
         from unnest($1::uuid[], $2::uuid[], $3::text[], $4::numeric[], $5::int[]) as x(id, group_id, name, price, sort_order)
        where a.id = x.id and a.addon_group_id = x.group_id
       returning a.id`,
      columns(keptAddons, ["id", "groupId", "name", "price", "sortOrder"]),
    );
    assertAllUpdated(keptAddons, updated, (addon) => `The add-on "${addon.name}"`);
  }
  const newAddons = addons.filter((addon) => !addon.id);
  if (newAddons.length) {
    await tx.query(
      `insert into menu_addons (restaurant_id, addon_group_id, name, price, sort_order)
       select $1, x.group_id, x.name, x.price, x.sort_order
         from unnest($2::uuid[], $3::text[], $4::numeric[], $5::int[]) as x(group_id, name, price, sort_order)`,
      [restaurantId, ...columns(newAddons, ["groupId", "name", "price", "sortOrder"])],
    );
  }
}

/** Rows → one array per field, in the given order: the parameters of an `unnest(...)` statement. */
function columns<T>(rows: readonly T[], keys: readonly (keyof T)[]): unknown[][] {
  return keys.map((key) => rows.map((row) => row[key]));
}

/** An edited row the statement did not find was deleted elsewhere: the whole save fails (nothing is re-created). */
function assertAllUpdated<T extends { id?: string }>(sent: readonly T[], updated: readonly Row[], label: (row: T) => string): void {
  if (updated.length === sent.length) return;
  const found = new Set(updated.map((row) => str(row.id)));
  const missing = sent.find((row) => !found.has(row.id!));
  throw staleError(missing ? label(missing) : "A size or add-on");
}

/** Attaches the saved sizes / add-ons (with their new ids) so the form keeps editing without a reload: one statement. */
async function withOptions(tx: DbClient, item: MenuItem): Promise<void> {
  const row = await tx.queryOne<Row>(`select ${optionColumnsSql("mi")} from menu_items mi where mi.id = $1`, [item.id]);
  if (row) Object.assign(item, mapOptionColumns(row));
}

function staleError(what: string) {
  return errors.custom("NOT_FOUND", `${what} ${STALE}`);
}
