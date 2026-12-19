-- =============================================================================
-- 0051 — A menu row's parent must belong to the same restaurant
-- =============================================================================
-- Why: admin writes run as app_service (BYPASSRLS). 0029's guard checks the row's OWN restaurant_id against the
-- transaction's restaurant, but not its parent's: the plain FKs (menu_item_id, category_id, addon_group_id) accept an
-- id from ANY restaurant. Ids are public (storefront HTML), so restaurant A's owner could insert a variant, add-on
-- group or add-on under restaurant B's dish (e.g. a 0-priced size that B's checkout would accept, because
-- `orderableItemsSql` reads variants by menu_item_id), or file an item under B's category. Reproduced 2026-12-16 in a
-- rolled-back transaction on the dev database.
--
-- Fix at the root, for every current and future write path: composite FKs (child.parent_id, child.restaurant_id) ->
-- parent (id, restaurant_id). Additive only: no row changes (checked beforehand: 0 mismatched rows in every table),
-- the original single-column FKs and their cascades stay, and the composite FKs cascade the same way.
-- =============================================================================

alter table menu_categories   add constraint menu_categories_id_restaurant_key   unique (id, restaurant_id);
alter table menu_items        add constraint menu_items_id_restaurant_key        unique (id, restaurant_id);
alter table menu_addon_groups add constraint menu_addon_groups_id_restaurant_key unique (id, restaurant_id);

alter table menu_items
  add constraint menu_items_category_same_restaurant
  foreign key (category_id, restaurant_id) references menu_categories (id, restaurant_id) on delete cascade;

alter table menu_item_variants
  add constraint menu_item_variants_item_same_restaurant
  foreign key (menu_item_id, restaurant_id) references menu_items (id, restaurant_id) on delete cascade;

alter table menu_addon_groups
  add constraint menu_addon_groups_item_same_restaurant
  foreign key (menu_item_id, restaurant_id) references menu_items (id, restaurant_id) on delete cascade;

alter table menu_addons
  add constraint menu_addons_group_same_restaurant
  foreign key (addon_group_id, restaurant_id) references menu_addon_groups (id, restaurant_id) on delete cascade;

alter table menu_item_location_overrides
  add constraint menu_item_location_overrides_item_same_restaurant
  foreign key (menu_item_id, restaurant_id) references menu_items (id, restaurant_id) on delete cascade;
