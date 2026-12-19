import type { Metadata } from "next";
import { Store } from "lucide-react";
import { AdminSection } from "@/components/admin/admin-ui";
import { adminPath } from "@/shared/utils";
import { notFound } from "next/navigation";
import { getItemLocationOverridesForAdmin, getMenuItemForAdmin, listCategoriesForAdmin } from "@/server/services/menu-admin";
import { getLocations } from "@/server/services/restaurants";
import { getAdminRestaurant } from "@/web/admin";
import { requireAdminPage } from "@/web/session";
import { BranchAvailabilityManager } from "@/components/admin/branch-availability-manager";
import { MenuItemForm } from "@/components/admin/menu-item-form";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { instanceRestaurantSlug } from "@/web/instance";

interface EditItemPageProps {
  params: Promise<{ itemId: string }>;
}

export const metadata: Metadata = { title: "Edit item" };

export default async function EditMenuItemPage({ params }: EditItemPageProps) {
  const restaurantSlug = instanceRestaurantSlug();
  const { itemId } = await params;
  const actor = await requireAdminPage("menu.manage", restaurantSlug, { restaurantWide: true }); // the shared menu: owner/admin
  const restaurant = await getAdminRestaurant(restaurantSlug);
  const ctx = { restaurantId: actor.restaurantId, userId: actor.userId, actor: actor.name };

  // branches come from the in-memory snapshot (no round trip), so a multi-branch restaurant's per-branch switches are
  // read in the SAME parallel round as the dish (they used to wait for it: one extra sequential read)
  const locations = await getLocations(restaurant.id, { activeOnly: true });
  const [item, categories, overrides] = await Promise.all([
    getMenuItemForAdmin(restaurant.id, itemId, ctx),
    listCategoriesForAdmin(restaurant.id, ctx),
    locations.length > 1 ? getItemLocationOverridesForAdmin(itemId, ctx) : new Map<string, boolean>(),
  ]);
  if (!item) notFound();

  return (
    <div className="space-y-8">
      <AdminPageHeader backHref={adminPath("/menu")} backLabel="Back to menu" title={item.name} />

      <MenuItemForm item={item} categories={categories} />

      {/* sizes and add-ons are part of MenuItemForm (saved with the dish); a branch switch applies at once */}
      {locations.length > 1 ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
          <AdminSection
            title="Branch availability"
            description="Off at a branch means it can't be ordered there, even though it stays on the restaurant-wide menu."
            icon={Store}
          >
            <BranchAvailabilityManager menuItemId={item.id} locations={locations} overrides={Object.fromEntries([...overrides].sort(([a], [b]) => a.localeCompare(b)))} />
          </AdminSection>
        </div>
      ) : null}
    </div>
  );
}
