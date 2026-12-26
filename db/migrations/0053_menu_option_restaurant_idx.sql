-- =============================================================================
-- 0053 — Tenant index on the menu option tables
-- =============================================================================
-- Why: the storefront snapshot reads a restaurant's sizes, add-on groups and add-ons with `where restaurant_id = $1`
-- (repositories/menu.ts#listStorefrontMenu) on every rebuild — at startup and after EVERY admin menu write — and none
-- of the three tables had an index leading with restaurant_id (only (menu_item_id, ...) / (addon_group_id, ...) and
-- 0051's unique (id, restaurant_id)). Without it each rebuild scans every restaurant's option rows; with it the read is
-- proportional to this restaurant's menu, however many tenants share the database.
-- Plain CREATE INDEX (migrate.mjs runs each file in a transaction): it blocks writes to these three tables only while
-- it builds — sub-second at today's sizes; on a very large production table build it CONCURRENTLY by hand first.
-- =============================================================================

create index if not exists menu_item_variants_restaurant_idx on menu_item_variants (restaurant_id);
create index if not exists menu_addon_groups_restaurant_idx on menu_addon_groups (restaurant_id);
create index if not exists menu_addons_restaurant_idx on menu_addons (restaurant_id);
