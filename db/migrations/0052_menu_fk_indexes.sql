-- =============================================================================
-- 0052 — Index the order-history columns that point at menu rows
-- =============================================================================
-- Why: deleting a variant or an add-on fires `on delete set null` on order_items.variant_id /
-- order_item_addons.menu_addon_id, and neither column was indexed: every such delete scanned the restaurant's WHOLE
-- order history (it only grows). menu_item_location_overrides is reached by menu_item_id on an item delete (its unique
-- index leads with location_id). Partial indexes: most order lines have no variant, and set-null rows are history.
-- Plain CREATE INDEX (migrate.mjs runs each file in a transaction): it blocks writes to these tables only while it
-- builds — sub-second at today's sizes; on a very large production table build it CONCURRENTLY by hand first.
-- =============================================================================

create index if not exists order_items_variant_idx on order_items (variant_id) where variant_id is not null;
create index if not exists order_item_addons_menu_addon_idx on order_item_addons (menu_addon_id) where menu_addon_id is not null;
create index if not exists menu_item_location_overrides_item_idx on menu_item_location_overrides (menu_item_id);
