/**
 * SAMPLE reviews for The InBetween Club DEMO tenant (the REVIEWS list in ./seed/data.ts). Applies them to an
 * already-seeded `btwn` tenant WITHOUT a re-seed: inserts the reviews, turns the reviews feature on and adds the
 * "What the members say." section to the home page (before the gallery) when the page has no reviews section yet.
 * Touches nothing else.
 *
 *   npx tsx scripts/db/btwn/reviews.ts            install (re-running replaces its own rows, no duplicates)
 *   npx tsx scripts/db/btwn/reviews.ts --remove   delete exactly those reviews, the section, and switch the feature off
 *
 * These are WRITTEN SAMPLES, not real customers. Never present them as genuine, and remove them before going live.
 */
import pg from "pg";
import { loadEnv } from "../env";
import { HOME_SECTIONS, REVIEWS, SLUG } from "./seed/data";

const remove = process.argv.includes("--remove");
const SECTION = HOME_SECTIONS.find((section) => section.type === "reviews");
if (!SECTION) throw new Error("data.ts has no reviews section on the home page");

loadEnv();
const connectionString = process.env.DATABASE_URL_MIGRATOR ?? process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL_MIGRATOR is required");

const client = new pg.Client({ connectionString });
await client.connect();
try {
  const restaurant = (await client.query<{ id: string }>("select id from restaurants where slug = $1", [SLUG])).rows[0];
  if (!restaurant) throw new Error(`restaurant "${SLUG}" not found: run the btwn seed first`);
  const RID = restaurant.id;
  await client.query("begin");

  // idempotent: this script's own rows are the (author, title) pairs of the sample list
  const removed = await client.query(
    "delete from reviews where restaurant_id = $1 and (author_name, title) in (select a, t from unnest($2::text[], $3::text[]) as x(a, t))",
    [RID, REVIEWS.map((r) => r.author), REVIEWS.map((r) => r.title)],
  );

  const home = (await client.query<{ id: string; sections: { type: string }[] }>(
    "select id, sections from website_pages where restaurant_id = $1 and is_home", [RID],
  )).rows[0];
  if (!home) throw new Error("the btwn home page is missing");
  let sections = home.sections.filter((section) => section.type !== "reviews" || !remove);

  if (remove) {
    await client.query("update restaurants set features = jsonb_set(features, '{reviews}', 'false') where id = $1", [RID]);
    await client.query("update website_pages set sections = $2::jsonb, updated_at = now() where id = $1", [home.id, JSON.stringify(sections)]);
    await client.query("commit");
    console.log(`removed ${removed.rowCount} sample review(s), the home reviews section, and switched reviews off`);
  } else {
    const items = (await client.query<{ id: string; slug: string }>("select id, slug from menu_items where restaurant_id = $1", [RID])).rows;
    const itemId = new Map(items.map((item) => [item.slug, item.id]));
    for (const r of REVIEWS) {
      if (r.itemSlug && !itemId.has(r.itemSlug)) console.warn(`  dish "${r.itemSlug}" not found, saving that review without a dish`);
      await client.query(
        `insert into reviews (restaurant_id, customer_id, menu_item_id, author_name, rating, title, comment, status, is_featured, created_at)
         values ($1, null, $2, $3, $4, $5, $6, $7::review_status, $8, now() - ($9 || ' days')::interval - interval '3 hours')`,
        [RID, r.itemSlug ? (itemId.get(r.itemSlug) ?? null) : null, r.author, r.rating, r.title, r.comment, r.status, r.featured, String(r.daysAgo)],
      );
    }
    await client.query("update restaurants set features = jsonb_set(features, '{reviews}', 'true') where id = $1", [RID]);
    let added = false;
    if (!sections.some((section) => section.type === "reviews")) {
      const at = sections.findIndex((section) => section.type === "gallery");
      sections = at >= 0 ? [...sections.slice(0, at), SECTION, ...sections.slice(at)] : [...sections, SECTION];
      await client.query("update website_pages set sections = $2::jsonb, updated_at = now() where id = $1", [home.id, JSON.stringify(sections)]);
      added = true;
    }
    await client.query("commit");
    console.log(`installed ${REVIEWS.length} sample reviews (replaced ${removed.rowCount}), reviews switched on${added ? ", section added to the home page" : ", home page already had a reviews section"}`);
  }
} catch (error) {
  await client.query("rollback").catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
