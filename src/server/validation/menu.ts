import { z } from "zod";

const money = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,2})?$/, "Enter an amount like 450 or 450.50");

const slug = z
  .string()
  .trim()
  .min(1, "Enter a slug.")
  .max(120)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens only.");

/**
 * A dish or category photo: an absolute http(s) URL (Supabase Storage, a CDN) OR a same-site path — which is what
 * local storage hands back (`/api/media/<restaurant>/<file>`, integrations/storage.ts) and what the seeds use
 * (`/images/...`). `z.string().url()` alone rejected both, so a dish whose photo was uploaded without Supabase (or any
 * seeded dish) could not be saved again ("Invalid url"). A path must be one leading "/" with no "//", backslash or
 * whitespace, so it can never point off-site.
 */
const imageUrl = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (value) => /^https?:\/\/\S+$/i.test(value) || /^\/(?!\/)[^\s\\]*$/.test(value),
    "Enter an image address (https://…) or upload a photo.",
  );

const availabilityWindow = z
  .object({
    days: z.array(z.number().int().min(0).max(6)).optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  })
  .optional();

export const categorySchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Enter a category name.").max(120),
  slug,
  description: z.string().trim().max(500).optional().or(z.literal("")),
  imageUrl: imageUrl.optional().or(z.literal("")),
  icon: z.string().trim().max(60).optional().or(z.literal("")),
  isActive: z.coerce.boolean().optional(),
  isFeatured: z.coerce.boolean().optional(),
  sortOrder: z.coerce.number().int().optional(),
  availability: availabilityWindow,
});
export type CategoryFormInput = z.infer<typeof categorySchema>;

export const menuItemSchema = z.object({
  id: z.string().uuid().optional(),
  categoryId: z.string().uuid("Choose a category."),
  name: z.string().trim().min(1, "Enter an item name.").max(160),
  slug,
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  shortDescription: z.string().trim().max(240).optional().or(z.literal("")),
  imageUrl: imageUrl.optional().or(z.literal("")),
  basePrice: money,
  compareAtPrice: money.optional().or(z.literal("")),
  prepTimeMinutes: z.coerce.number().int().min(0).max(600).optional(),
  spiceLevel: z.coerce.number().int().min(0).max(3).optional(),
  isActive: z.coerce.boolean().optional(),
  isAvailable: z.coerce.boolean().optional(),
  isFeatured: z.coerce.boolean().optional(),
  isBuffetPackage: z.coerce.boolean().optional(),
  dietaryTags: z.array(z.string().trim().max(40)).optional(),
  allergens: z.array(z.string().trim().max(40)).optional(),
  sortOrder: z.coerce.number().int().optional(),
  availability: availabilityWindow,
  calories: z.coerce.number().int().min(0).optional(),
});
export type MenuItemFormInput = z.infer<typeof menuItemSchema>;

/** Flags names that repeat (trimmed, case-insensitive) at `path(index)`: "Large" and "large" are the same size to a guest. */
function noDuplicateNames(rows: readonly { name: string }[], context: z.RefinementCtx, path: (index: number) => (string | number)[], what: string) {
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    const key = row.name.trim().toLowerCase();
    if (seen.has(key)) context.addIssue({ code: z.ZodIssueCode.custom, path: path(index), message: `There is already ${what} called "${row.name.trim()}".` });
    seen.add(key);
  });
}

const rowId = z.string().uuid().optional();

/** One size of a dish (Regular / Large). `id` = an existing row of this dish; none = new. */
export const variantDraftSchema = z.object({
  id: rowId,
  name: z.string().trim().min(1, "Enter a size name.").max(120),
  price: money,
  priceMode: z.enum(["absolute", "delta"]).optional(),
});

export const addonDraftSchema = z.object({
  id: rowId,
  name: z.string().trim().min(1, "Enter an add-on name.").max(120),
  price: money,
});

/**
 * One add-on group. `minSelect` 0 = optional, >= 1 = required (is_required is derived from it); `maxSelect` 1 = the
 * guest picks one (radio buttons), > 1 = up to that many (checkboxes) — item-customizer.tsx.
 */
export const addonGroupDraftSchema = z
  .object({
    id: rowId,
    name: z.string().trim().min(1, "Enter a group name.").max(120),
    minSelect: z.coerce.number().int().min(0).max(50),
    maxSelect: z.coerce.number().int().min(1, "Allow at least 1 choice.").max(50),
    addons: z.array(addonDraftSchema).max(100),
  })
  .superRefine((group, context) => {
    if (group.minSelect > group.maxSelect) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ["minSelect"], message: "The minimum can't be more than the maximum." });
    }
    if (group.minSelect > group.addons.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["addons"],
        message: `Customers must pick ${group.minSelect}, so add at least ${group.minSelect} option${group.minSelect === 1 ? "" : "s"}.`,
      });
    }
    noDuplicateNames(group.addons, context, (index) => ["addons", index, "name"], "an add-on");
  });

/** A dish's sizes and add-ons, saved with the dish in one transaction (repositories/menu.ts#syncMenuItemOptions). */
export const menuItemOptionsSchema = z
  .object({
    variants: z.array(variantDraftSchema).max(50),
    addonGroups: z.array(addonGroupDraftSchema).max(30),
    removed: z
      .object({
        variants: z.array(z.string().uuid()).max(200).default([]),
        addonGroups: z.array(z.string().uuid()).max(200).default([]),
        addons: z.array(z.string().uuid()).max(500).default([]),
      })
      // the full value (zod 4 does not run the inner defaults for a `{}` default)
      .default({ variants: [], addonGroups: [], addons: [] }),
  })
  .superRefine((options, context) => {
    noDuplicateNames(options.variants, context, (index) => ["variants", index, "name"], "a size");
    noDuplicateNames(options.addonGroups, context, (index) => ["addonGroups", index, "name"], "a group");
  });
export type MenuItemOptionsFormInput = z.infer<typeof menuItemOptionsSchema>;

/** The item form's one save: the dish and (when sent) all of its sizes and add-ons. */
export const menuItemWithOptionsSchema = menuItemSchema.extend({ options: menuItemOptionsSchema.optional() });
