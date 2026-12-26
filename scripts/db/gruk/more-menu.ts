/**
 * Adds the GRUK DEMO menu extras (the Combos category and the extra burgers, tenders, sides and drinks defined as
 * MORE_CATEGORIES / MORE_ITEMS in ./seed/data.ts) to the EXISTING `gruk` tenant. Additive and reversible: it never
 * re-seeds the tenant, never edits or deletes an existing row, so your DB / super-admin settings stay.
 *
 *   npx tsx scripts/db/gruk/more-menu.ts             insert whatever is missing (re-running adds nothing twice)
 *   npx tsx scripts/db/gruk/more-menu.ts --dry-run   do everything, then roll back (nothing is saved)
 *   npx tsx scripts/db/gruk/more-menu.ts --remove    delete exactly these items again (and the category once empty)
 *
 * These dishes are NOT on GRUK's real menu: they are demo stand-ins so the menu looks full. Tell GRUK, and remove or
 * replace them before the site goes live. A running server shows them after its storefront cache refreshes (or restart).
 */
import { cpSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { loadEnv } from "../env";
import { MORE_CATEGORIES, MORE_ITEMS, SLUG } from "./seed/data";

const remove = process.argv.includes("--remove");
const dryRun = process.argv.includes("--dry-run");

loadEnv();
const connectionString = process.env.DATABASE_URL_MIGRATOR ?? process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL_MIGRATOR is required");

/** `/images/gruk/menu/x.jpg` -> copy scripts/db/gruk/images/menu/x.jpg into public/ unless a file is already there */
function copyNewImages(): number {
  let copied = 0;
  const urls = new Set([...MORE_CATEGORIES.map((c) => c.image), ...MORE_ITEMS.map((i) => i.image)].filter((u): u is string => !!u));
  for (const url of urls) {
    const relative = url.replace(/^\/images\/gruk\//, "");
    const from = path.resolve("scripts", "db", SLUG, "images", relative);
    const to = path.resolve("public", "images", SLUG, relative);
    if (existsSync(to)) continue;
    if (!existsSync(from)) throw new Error(`missing source image ${from}`);
    mkdirSync(path.dirname(to), { recursive: true });
    cpSync(from, to);
    copied += 1;
  }
  return copied;
}

const client = new pg.Client({ connectionString });
await client.connect();
try {
  const restaurant = (await client.query<{ id: string }>("select id from restaurants where slug = $1", [SLUG])).rows[0];
  if (!restaurant) throw new Error(`restaurant "${SLUG}" not found: run the GRUK seed first`);
  const RID = restaurant.id;
  await client.query("begin");

  if (remove) {
    const items = await client.query("delete from menu_items where restaurant_id = $1 and slug = any($2::text[])", [RID, MORE_ITEMS.map((i) => i.slug)]);
    const categories = await client.query(
      `delete from menu_categories c where c.restaurant_id = $1 and c.slug = any($2::text[])
         and not exists (select 1 from menu_items i where i.category_id = c.id)`,
      [RID, MORE_CATEGORIES.map((c) => c.slug)],
    );
    console.log(`removed ${items.rowCount} dish(es) and ${categories.rowCount} empty categor${categories.rowCount === 1 ? "y" : "ies"}`);
  } else {
    const copied = dryRun ? 0 : copyNewImages();
    const categoryId = new Map<string, string>();
    for (const row of (await client.query<{ id: string; slug: string }>("select id, slug from menu_categories where restaurant_id = $1", [RID])).rows) categoryId.set(row.slug, row.id);

    let newCategories = 0;
    for (const category of MORE_CATEGORIES) {
      if (categoryId.has(category.slug)) continue;
      const row = (await client.query<{ id: string }>(
        `insert into menu_categories (restaurant_id, name, slug, description, image_url, icon, sort_order, is_active, is_featured)
         values ($1,$2,$3,$4,$5,$6,(select coalesce(min(sort_order), 1) - 1 from menu_categories where restaurant_id = $1),true,$7) returning id`,
        [RID, category.name, category.slug, category.description, category.image, category.icon, category.featured ?? false],
      )).rows[0]!;
      categoryId.set(category.slug, row.id);
      newCategories += 1;
    }

    const existing = new Set((await client.query<{ slug: string }>("select slug from menu_items where restaurant_id = $1", [RID])).rows.map((r) => r.slug));
    let added = 0;
    for (const [index, item] of MORE_ITEMS.entries()) {
      if (existing.has(item.slug)) continue;
      const catId = categoryId.get(item.category);
      if (!catId) throw new Error(`category "${item.category}" for ${item.slug} not found in the gruk tenant`);
      const row = (await client.query<{ id: string }>(
        `insert into menu_items
           (restaurant_id, category_id, name, slug, description, short_description, image_url, base_price, compare_at_price,
            calories, spice_level, prep_time_minutes, is_active, is_available, is_featured, dietary_tags, allergens, sort_order)
         values ($1,$2,$3,$4,$5,$6,$7,$8::numeric,$9::numeric,$10,$11,$12,true,true,$13,$14,$15,$16) returning id`,
        [
          RID, catId, item.name, item.slug, item.description, item.shortDescription ?? null, item.image, item.price,
          item.compareAtPrice ?? null, item.calories ?? null, item.spiceLevel ?? 0, item.prepTime, item.featured ?? false,
          item.dietaryTags ?? [], item.allergens ?? [], 100 + index, // after the real dishes of the same category
        ],
      )).rows[0]!;
      for (const [i, variant] of (item.variants ?? []).entries()) {
        await client.query(
          `insert into menu_item_variants (restaurant_id, menu_item_id, name, price, price_mode, is_default, is_available, sort_order)
           values ($1,$2,$3,$4::numeric,'absolute',$5,true,$6)`,
          [RID, row.id, variant.name, variant.price, variant.isDefault ?? false, i + 1],
        );
      }
      for (const [g, group] of (item.addonGroups ?? []).entries()) {
        const groupRow = (await client.query<{ id: string }>(
          `insert into menu_addon_groups (restaurant_id, menu_item_id, name, is_required, min_select, max_select, sort_order, is_active)
           values ($1,$2,$3,$4,$5,$6,$7,true) returning id`,
          [RID, row.id, group.name, group.isRequired ?? false, group.minSelect ?? (group.isRequired ? 1 : 0), group.maxSelect ?? 1, g + 1],
        )).rows[0]!;
        for (const [a, addon] of group.addons.entries()) {
          await client.query(
            `insert into menu_addons (restaurant_id, addon_group_id, name, price, is_default, is_available, max_quantity, sort_order)
             values ($1,$2,$3,$4::numeric,$5,true,$6,$7)`,
            [RID, groupRow.id, addon.name, addon.price, addon.isDefault ?? false, addon.maxQuantity ?? 1, a + 1],
          );
        }
      }
      added += 1;
    }
    console.log(`${dryRun ? "[dry run] would add" : "added"} ${added} dish(es) and ${newCategories} categor${newCategories === 1 ? "y" : "ies"}${dryRun ? "" : `, copied ${copied} photo(s)`} (${MORE_ITEMS.length - added} already there)`);
  }

  if (dryRun) {
    await client.query("rollback");
    console.log("[dry run] rolled back, nothing saved");
  } else {
    await client.query("commit");
  }
} catch (error) {
  await client.query("rollback").catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
