"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { adminPath } from "@/shared/utils";
import type { ApiResult } from "@/shared/contract/api";
import type { MenuItem } from "@/shared/contract/models";
import { action, errors } from "@/server/errors";
import { menuItemWithOptionsSchema } from "@/server/validation/menu";
import {
  releaseMenuImages,
  saveMenuItem,
  setItemLocationAvailability,
  uploadMenuImage,
} from "@/server/services/menu-admin";
import { requirePermission, requireRestaurantWidePermission } from "@/web/session";

// Items, prices, variants and add-ons are shared by every branch: owner/admin only. A dish's sizes and add-ons
// are saved WITH the dish (saveMenuItemAction, one transaction), not row by row.
// (requireRestaurantWidePermission). A branch's availability is the one menu write branch managers make.

function normalize(value: string | undefined): string | null {
  return value && value.trim() ? value.trim() : null;
}

export async function saveMenuItemAction(payload: unknown): Promise<ApiResult<MenuItem>> {
  return action(async () => {
    const actor = await requireRestaurantWidePermission("menu.manage");
    const { options, ...input } = menuItemWithOptionsSchema.parse(payload);
    const ctx = { restaurantId: actor.restaurantId, userId: actor.userId, actor: actor.name };
    const { item, replacedImageUrl } = await saveMenuItem(
      actor.restaurantId,
      {
        ...input,
        description: normalize(input.description),
        shortDescription: normalize(input.shortDescription),
        imageUrl: normalize(input.imageUrl),
        compareAtPrice: normalize(input.compareAtPrice),
      },
      ctx,
      options,
    );
    revalidatePath(adminPath("/menu"));
    revalidatePath(adminPath(`/menu/items/${item.id}`));
    // the replaced/removed photo's file is deleted after the response, only if it was uploaded here and is now unused
    if (replacedImageUrl) after(() => releaseMenuImages(actor.restaurantId, [replacedImageUrl], ctx));
    return item;
  });
}

/** One dish photo from the device (multipart `file`) → Supabase Storage + a `media` row; returns the URL for the form. */
export async function uploadMenuImageAction(formData: FormData): Promise<ApiResult<{ url: string }>> {
  return action(async () => {
    const actor = await requireRestaurantWidePermission("menu.manage");
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw errors.validation("Choose a photo to upload.");
    const ctx = { restaurantId: actor.restaurantId, userId: actor.userId, actor: actor.name };
    const media = await uploadMenuImage(actor.restaurantId, file, ctx);
    return { url: media.url };
  });
}

/**
 * The form uploaded a photo and then replaced or removed it before saving: delete that upload again. Only a photo
 * uploaded here that nothing uses is deleted (`releaseMenuImages`), so passing a saved or seeded address is harmless.
 */
export async function discardMenuImageAction(url: string): Promise<ApiResult<null>> {
  return action(async () => {
    const actor = await requireRestaurantWidePermission("menu.manage");
    if (typeof url !== "string" || !url) return null;
    const ctx = { restaurantId: actor.restaurantId, userId: actor.userId, actor: actor.name };
    after(() => releaseMenuImages(actor.restaurantId, [url], ctx));
    return null;
  });
}

export async function setItemLocationAvailabilityAction(
  menuItemId: string,
  locationId: string,
  isAvailable: boolean,
): Promise<ApiResult<null>> {
  return action(async () => {
    const actor = await requirePermission("menu.manage");
    const ctx = { restaurantId: actor.restaurantId, userId: actor.userId, actor: actor.name };
    await setItemLocationAvailability(actor.restaurantId, locationId, menuItemId, isAvailable, ctx, actor);
    // no revalidatePath: it made Next re-render the whole open page into the response (the slow part of a
    // click). Every switch keeps its own state, and the admin pages are dynamic, so a visit reads fresh.
    return null;
  });
}
