"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/input";
import { deleteCategoryAction, saveCategoryAction } from "@/app/admin/(dashboard)/menu/actions";
import { useConfirm } from "@/components/ui/confirm-dialog";
import type { MenuCategory } from "@/shared/contract/models";
import { cn, slugify } from "@/shared/utils";
import { StatusPill } from "@/components/admin/admin-ui";
import { AdminSwitchRow } from "@/components/admin/admin-switch";
import { IconPicker } from "@/components/admin/icon-picker";
import { MenuImageField } from "@/components/admin/menu-image-field";
import { Sheet } from "@/components/motion/sheet";

/**
 * Add / edit a category in the product's Sheet (right panel on tablet+, bottom sheet on phones) — not inline in the
 * 17rem sidebar, where the photo field and unlabeled inputs were squeezed. Mounted per open (keyed), so state resets.
 */
function CategoryEditSheet({ open, category, onClose }: { open: boolean; category?: MenuCategory; onClose: () => void }) {
  const formId = useId();
  const [name, setName] = useState(category?.name ?? "");
  const [slug, setSlug] = useState(category?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(category));
  const [icon, setIcon] = useState(category?.icon ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [imageUrl, setImageUrl] = useState(category?.imageUrl ?? "");
  const [isActive, setIsActive] = useState(category?.isActive ?? true);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setErrors({});
    startTransition(() => {
      // description and photo are always sent: "" clears them (no photo = the menu shows one of the dishes' photos)
      saveCategoryAction({ id: category?.id, name, slug, icon: icon || undefined, description: description.trim(), imageUrl: imageUrl.trim(), isActive }).then((result) => {
        if (!result.success) {
          if (result.error.details) {
            setErrors(Object.fromEntries(Object.entries(result.error.details).map(([key, value]) => [key, String(value)])));
          }
          toast.error(result.error.message);
          return;
        }
        toast.success(category ? "Category updated." : "Category added.");
        onClose();
      });
    });
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => (!next && !pending ? onClose() : undefined)}
      title={category ? "Edit category" : "New category"}
      footer={
        <div className="flex gap-2 border-t border-[var(--color-hairline)] px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] md:px-7">
          <Button type="button" variant="ghost" className="flex-1 sm:flex-none" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} className="flex-1 sm:ml-auto sm:flex-none sm:min-w-32" disabled={pending || uploading}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {category ? "Save changes" : "Add category"}
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-5 px-5 pb-6 md:px-7">
        <div className="space-y-1.5">
          <Label htmlFor={`${formId}-name`}>Name</Label>
          <Input
            id={`${formId}-name`}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (!slugTouched) setSlug(slugify(event.target.value, "category"));
            }}
            placeholder="e.g. Coffee"
            maxLength={120}
            autoFocus={!category}
            required
          />
          <FieldError>{errors.name}</FieldError>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${formId}-slug`}>Web address</Label>
          <Input
            id={`${formId}-slug`}
            value={slug}
            onChange={(event) => {
              setSlug(event.target.value);
              setSlugTouched(true);
            }}
            placeholder="coffee"
            spellCheck={false}
            autoCapitalize="none"
            className="font-mono text-[13px]"
            required
          />
          {errors.slug ? <FieldError>{errors.slug}</FieldError> : <FieldHint>Lowercase letters, numbers and hyphens. Filled in from the name.</FieldHint>}
        </div>
        <div className="space-y-1.5">
          <p aria-hidden className="text-sm font-medium">
            Icon <span className="font-normal text-[var(--color-muted-ink)]">(optional)</span>
          </p>
          <IconPicker value={icon} onChange={setIcon} label="Icon" />
          <FieldError>{errors.icon}</FieldError>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${formId}-description`}>
            Description <span className="font-normal text-[var(--color-muted-ink)]">(optional)</span>
          </Label>
          <Textarea
            id={`${formId}-description`}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="One line under the category name on the menu"
          />
          <FieldError>{errors.description}</FieldError>
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-medium">
            Photo <span className="font-normal text-[var(--color-muted-ink)]">(optional)</span>
          </p>
          <MenuImageField value={imageUrl} savedUrl={category?.imageUrl ?? null} onChange={setImageUrl} onBusyChange={setUploading} error={errors.imageUrl} />
          <FieldHint>Without a photo, the menu uses one of this category&apos;s dishes.</FieldHint>
        </div>
        <div className="border-t border-[var(--color-hairline)] pt-4">
          <AdminSwitchRow
            id={`${formId}-active`}
            title="Show on the menu"
            description="Hidden categories and their dishes are not shown to customers."
            checked={isActive}
            onChange={setIsActive}
          />
        </div>
      </form>
    </Sheet>
  );
}

/** A category row: a filter link (name + item count) with edit / delete for owner/admin. */
const rowLink = (active: boolean) =>
  cn(
    "flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-brand)] px-2.5 py-2 text-sm transition-colors",
    active ? "bg-[color-mix(in_srgb,var(--color-brand)_10%,var(--color-surface))] font-semibold text-[var(--color-brand)]" : "hover:bg-[var(--tint)]",
  );

export function CategoryManager({
  categories,
  activeId = null,
  baseHref,
  totalItems,
  canManage = true,
}: {
  categories: MenuCategory[];
  /** the category the item list is filtered by; null = all */
  activeId?: string | null;
  /** the menu page; a category filters it with `?category=<id>` (a string: this is a client component) */
  baseHref: string;
  totalItems?: number;
  /** owner/admin edit categories; others only filter by them */
  canManage?: boolean;
}) {
  // the sheet keeps its category while it animates out; `key` remounts the form fresh on each open
  const [sheet, setSheet] = useState<{ open: boolean; category?: MenuCategory; key: number }>({ open: false, key: 0 });
  const openSheet = (category?: MenuCategory) => setSheet((prev) => ({ open: true, category, key: prev.key + 1 }));
  const closeSheet = () => setSheet((prev) => ({ ...prev, open: false }));
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const { confirm, dialog } = useConfirm();

  async function handleDelete(category: MenuCategory) {
    // the server refuses a category that still has items (deleting it would delete every dish in it)
    if (category.itemCount) {
      toast.error(`"${category.name}" still has ${category.itemCount} item${category.itemCount === 1 ? "" : "s"}. Move or delete ${category.itemCount === 1 ? "it" : "them"} first.`);
      return;
    }
    if (!(await confirm({ title: `Delete "${category.name}"?`, description: "The category is removed from the menu. This can't be undone.", variant: "danger", confirmLabel: "Delete" })))
      return;
    setDeletingId(category.id);
    startTransition(() => {
      deleteCategoryAction(category.id).then((result) => {
        setDeletingId(null);
        if (!result.success) {
          toast.error(result.error.message);
          return;
        }
        toast.success("Category deleted.");
      });
    });
  }

  return (
    <div className="space-y-1">
      {dialog}
      <Link href={baseHref} aria-current={activeId === null ? "page" : undefined} className={rowLink(activeId === null)}>
        <span className="flex-1">All items</span>
        {totalItems !== undefined ? <span className="tabular text-xs opacity-70">{totalItems}</span> : null}
      </Link>
      <ul className="space-y-0.5">
        {categories.map((category) => (
            <li key={category.id} className="group flex items-center gap-1">
              <Link href={`${baseHref}?category=${category.id}`} aria-current={activeId === category.id ? "page" : undefined} className={rowLink(activeId === category.id)}>
                <span className="min-w-0 flex-1 truncate">{category.name}</span>
                {!category.isActive ? <StatusPill tone="neutral">Hidden</StatusPill> : null}
                {category.itemCount !== undefined ? <span className="tabular text-xs opacity-70">{category.itemCount}</span> : null}
              </Link>
              {canManage ? (
                <span className="flex shrink-0 items-center opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                  <Button size="icon" variant="ghost" className="size-10 lg:size-8" onClick={() => openSheet(category)} aria-label={`Edit ${category.name}`}>
                    <Pencil className="size-3.5" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-10 lg:size-8 hover:text-[var(--color-danger)]"
                    onClick={() => handleDelete(category)}
                    disabled={deletingId === category.id}
                    aria-label={`Delete ${category.name}`}
                  >
                    {deletingId === category.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Trash2 className="size-3.5" aria-hidden />}
                  </Button>
                </span>
              ) : null}
            </li>
        ))}
      </ul>

      {canManage ? (
        <Button variant="ghost" size="sm" className="mt-1 w-full justify-start text-[var(--color-muted-ink)]" onClick={() => openSheet()}>
          <Plus className="size-4" aria-hidden /> Add category
        </Button>
      ) : null}
      {canManage ? <CategoryEditSheet key={sheet.key} open={sheet.open} category={sheet.category} onClose={closeSheet} /> : null}
    </div>
  );
}
