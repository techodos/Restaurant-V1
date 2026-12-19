"use client";

import { memo } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/input";
import type { MenuItem } from "@/shared/contract/models";

/** A size row being edited. `key` is local (React); `id` = an existing row, none = new until the item is saved. */
export interface VariantRow {
  key: string;
  id?: string;
  name: string;
  price: string;
  priceMode: "absolute" | "delta";
}

let seq = 0;
export const newRowKey = () => `new-${++seq}`;

export function toVariantRows(variants: MenuItem["variants"] = []): VariantRow[] {
  return variants.map((variant) => ({ key: variant.id, id: variant.id, name: variant.name, price: variant.price, priceMode: variant.priceMode }));
}

/**
 * The dish's sizes, edited in place and saved with the dish by the item form's "Save changes" (one transaction).
 * `errors` uses the server's keys: `options.variants.<index>.<field>`. Memoised: typing in the dish's own fields does
 * not re-render the size rows (pass stable callbacks).
 */
export const VariantEditor = memo(function VariantEditor({
  rows,
  onChange,
  onRemove,
  errors,
}: {
  rows: VariantRow[];
  onChange: (rows: VariantRow[]) => void;
  onRemove: (row: VariantRow) => void;
  errors: Record<string, string>;
}) {
  const update = (key: string, patch: Partial<VariantRow>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  return (
    <div className="space-y-2">
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--color-muted-ink)]">No sizes: the dish sells at its base price.</p>
      ) : (
        <div className="hidden px-1 text-xs font-medium text-[var(--color-muted-ink)] sm:grid sm:grid-cols-[minmax(0,1fr)_8rem_2.5rem] sm:gap-2">
          <span>Size</span>
          <span>Price</span>
        </div>
      )}
      {rows.map((row, index) => {
        const nameError = errors[`options.variants.${index}.name`];
        const priceError = errors[`options.variants.${index}.price`];
        return (
          <div key={row.key} className="grid grid-cols-[minmax(0,1fr)_2.5rem] gap-2 surface-flat p-2.5 sm:grid-cols-[minmax(0,1fr)_8rem_2.5rem] sm:items-start sm:p-2">
            <div className="min-w-0">
              <Input
                value={row.name}
                onChange={(event) => update(row.key, { name: event.target.value })}
                placeholder="Size name (e.g. Large)"
                aria-label={`Size ${index + 1} name`}
                aria-invalid={Boolean(nameError)}
                autoFocus={!row.id && !row.name}
                maxLength={120}
              />
              <FieldError>{nameError}</FieldError>
            </div>
            <div className="order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1">
              <Input
                value={row.price}
                onChange={(event) => update(row.key, { price: event.target.value })}
                placeholder="Price"
                aria-label={`Size ${index + 1} price`}
                aria-invalid={Boolean(priceError)}
                inputMode="decimal"
              />
              <FieldError>{priceError}</FieldError>
            </div>
            <Button type="button" size="icon" variant="ghost" className="size-10 hover:text-[var(--color-danger)]" onClick={() => onRemove(row)} aria-label={`Remove size ${row.name || index + 1}`}>
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...rows, { key: newRowKey(), name: "", price: "", priceMode: "absolute" }])}
      >
        <Plus className="size-4" aria-hidden /> Add size
      </Button>
    </div>
  );
});
