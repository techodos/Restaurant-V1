"use client";

import { memo, useCallback, type Dispatch, type SetStateAction } from "react";
import { CheckSquare, CircleDot, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/input";
import type { MenuAddonGroup } from "@/shared/contract/models";
import { cn } from "@/shared/utils";
import { AdminSwitch } from "@/components/admin/admin-switch";
import { newRowKey } from "@/components/admin/variant-manager";

export interface AddonRow {
  key: string;
  id?: string;
  name: string;
  price: string;
  /** an existing add-on switched off (no UI for it yet): counts against a required group's choices */
  isAvailable: boolean;
}

/** `minSelect` 0 = optional, >= 1 = required; `maxSelect` 1 = radio buttons for the guest, > 1 = checkboxes. */
export interface AddonGroupRow {
  key: string;
  id?: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  isActive: boolean;
  addons: AddonRow[];
}

export function toAddonGroupRows(groups: MenuAddonGroup[] = []): AddonGroupRow[] {
  return groups.map((group) => ({
    key: group.id,
    id: group.id,
    name: group.name,
    minSelect: group.minSelect,
    maxSelect: group.maxSelect,
    isActive: group.isActive,
    addons: group.addons.map((addon) => ({ key: addon.id, id: addon.id, name: addon.name, price: addon.price, isAvailable: addon.isAvailable })),
  }));
}

/** What the guest will see, in words (item-customizer.tsx renders maxSelect 1 as radios, more as checkboxes). */
function guestSees(group: AddonGroupRow): string {
  if (group.maxSelect === 1) return group.minSelect >= 1 ? "Guests must pick 1 (round buttons)." : "Guests may pick 1, or skip (round buttons).";
  const range = group.minSelect >= 1 ? `at least ${group.minSelect}, up to ${group.maxSelect}` : `up to ${group.maxSelect}, or skip`;
  return `Guests tick ${range} (checkboxes).`;
}

const count = (value: string, fallback: number) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * One group. Memoised with key-based callbacks: typing in one option re-renders this card only, not every group of the
 * dish (measured: ~60 ms per keystroke on a 10-group dish with a 4x-throttled CPU before).
 */
const GroupCard = memo(function GroupCard({
  group,
  index,
  onUpdate,
  onRemoveGroup,
  onRemoveAddon,
  errors,
}: {
  group: AddonGroupRow;
  index: number;
  onUpdate: (groupKey: string, patch: Partial<AddonGroupRow> | ((group: AddonGroupRow) => Partial<AddonGroupRow>)) => void;
  onRemoveGroup: (group: AddonGroupRow) => void;
  onRemoveAddon: (groupKey: string, addon: AddonRow) => void;
  errors: Record<string, string>;
}) {
  const onChange = (patch: Partial<AddonGroupRow>) => onUpdate(group.key, patch);
  const onRemove = () => onRemoveGroup(group);
  const prefix = `options.addonGroups.${index}`;
  const several = group.maxSelect > 1;
  const required = group.minSelect >= 1;
  const available = group.addons.filter((addon) => addon.isAvailable).length;
  const updateAddon = (key: string, patch: Partial<AddonRow>) =>
    onUpdate(group.key, (current) => ({ addons: current.addons.map((addon) => (addon.key === key ? { ...addon, ...patch } : addon)) }));

  function setMode(next: "one" | "several") {
    if (next === "one") onChange({ maxSelect: 1, minSelect: required ? 1 : 0 });
    else onChange({ maxSelect: Math.max(2, Math.min(group.addons.length || 2, 3)), minSelect: required ? 1 : 0 });
  }

  const modeButton = (mode: "one" | "several", icon: React.ReactNode, label: string) => {
    const on = (mode === "several") === several;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={on}
        onClick={() => setMode(mode)}
        className={cn(
          "flex min-h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-[calc(var(--radius-brand)-2px)] px-2 text-[13px] font-medium transition-colors sm:px-3 sm:text-sm",
          on ? "bg-[var(--color-surface)] text-[var(--color-ink)] shadow-[0_1px_2px_rgb(0_0_0/0.12)]" : "text-[var(--color-muted-ink)] hover:text-[var(--color-ink)]",
        )}
      >
        {icon}
        {label}
      </button>
    );
  };

  return (
    <div className="surface-flat space-y-4 p-3 sm:p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1.5">
          <Label htmlFor={`${group.key}-name`}>Group name</Label>
          <Input
            id={`${group.key}-name`}
            value={group.name}
            onChange={(event) => onChange({ name: event.target.value })}
            placeholder="e.g. Extra toppings"
            aria-invalid={Boolean(errors[`${prefix}.name`])}
            autoFocus={!group.id && !group.name}
            maxLength={120}
          />
          <FieldError>{errors[`${prefix}.name`]}</FieldError>
        </div>
        <Button type="button" size="icon" variant="ghost" className="mt-6 size-10 shrink-0 hover:text-[var(--color-danger)]" onClick={onRemove} aria-label={`Remove group ${group.name || index + 1}`}>
          <Trash2 className="size-4" aria-hidden />
        </Button>
      </div>

      <div className="space-y-3 rounded-[var(--radius-brand)] bg-[var(--tint)] p-3">
        <div role="radiogroup" aria-label="How many can guests choose" className="flex gap-1 rounded-[var(--radius-brand)] bg-[color-mix(in_srgb,var(--color-ink)_6%,transparent)] p-1">
          {modeButton("one", <CircleDot className="hidden size-4 sm:block" aria-hidden />, "One choice")}
          {modeButton("several", <CheckSquare className="hidden size-4 sm:block" aria-hidden />, "Several choices")}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <label className="flex items-center gap-2.5 text-sm font-medium" htmlFor={`${group.key}-required`}>
            <AdminSwitch
              id={`${group.key}-required`}
              checked={required}
              onChange={(on) => onChange({ minSelect: on ? 1 : 0 })}
              aria-label="Required"
            />
            Required
          </label>
          {several ? (
            <>
              {required ? (
                <label className="flex items-center gap-2 text-sm">
                  At least
                  <Input
                    type="number"
                    min={1}
                    max={group.maxSelect}
                    value={group.minSelect}
                    onChange={(event) => onChange({ minSelect: Math.max(1, count(event.target.value, 1)) })}
                    className="h-10 w-16 px-2 text-center"
                    aria-label="Minimum choices"
                  />
                </label>
              ) : null}
              <label className="flex items-center gap-2 text-sm">
                Up to
                <Input
                  type="number"
                  min={2}
                  max={50}
                  value={group.maxSelect}
                  onChange={(event) => onChange({ maxSelect: Math.max(2, count(event.target.value, 2)) })}
                  className="h-10 w-16 px-2 text-center"
                  aria-label="Maximum choices"
                />
              </label>
            </>
          ) : null}
        </div>
        <p className="text-xs text-[var(--color-muted-ink)]">{guestSees(group)}</p>
        <FieldError>{errors[`${prefix}.minSelect`] ?? errors[`${prefix}.maxSelect`]}</FieldError>
      </div>

      <div className="space-y-2">
        <p className="flex justify-between text-sm font-medium">
          Options <span className="w-[8.5rem] text-xs font-normal text-[var(--color-muted-ink)] sm:w-[10rem]">Extra price</span>
        </p>
        {group.addons.map((addon, addonIndex) => {
          const nameError = errors[`${prefix}.addons.${addonIndex}.name`];
          const priceError = errors[`${prefix}.addons.${addonIndex}.price`];
          return (
            <div key={addon.key} className="grid grid-cols-[minmax(0,1fr)_5.5rem_2.5rem] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_2.5rem]">
              <div className="min-w-0">
                <Input
                  value={addon.name}
                  onChange={(event) => updateAddon(addon.key, { name: event.target.value })}
                  placeholder="Option name (e.g. Extra cheese)"
                  aria-label={`Option ${addonIndex + 1} name`}
                  aria-invalid={Boolean(nameError)}
                  autoFocus={!addon.id && !addon.name && (addonIndex > 0 || Boolean(group.id))}
                  maxLength={120}
                  className="h-10 text-sm"
                />
                <FieldError>{nameError}</FieldError>
              </div>
              <div className="min-w-0">
                <Input
                  value={addon.price}
                  onChange={(event) => updateAddon(addon.key, { price: event.target.value })}
                  placeholder="0 = free"
                  aria-label={`Option ${addonIndex + 1} price`}
                  aria-invalid={Boolean(priceError)}
                  inputMode="decimal"
                  className="h-10 text-sm"
                />
                <FieldError>{priceError}</FieldError>
              </div>
              <Button type="button" size="icon" variant="ghost" className="size-10 hover:text-[var(--color-danger)]" onClick={() => onRemoveAddon(group.key, addon)} aria-label={`Remove option ${addon.name || addonIndex + 1}`}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </div>
          );
        })}
        <FieldError>{errors[`${prefix}.addons`]}</FieldError>
        {group.isActive && group.minSelect > available && group.addons.length >= group.minSelect ? (
          <p role="status" className="text-xs font-medium text-[var(--color-danger)]">
            Only {available} of these options {available === 1 ? "is" : "are"} available, so customers can&apos;t order this item until {group.minSelect} {group.minSelect === 1 ? "is" : "are"}.
          </p>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-[var(--color-brand)]"
          onClick={() => onUpdate(group.key, (current) => ({ addons: [...current.addons, { key: newRowKey(), name: "", price: "0", isAvailable: true }] }))}
        >
          <Plus className="size-4" aria-hidden /> Add option
        </Button>
      </div>
    </div>
  );
});

/**
 * The dish's add-on groups, edited in place and saved with the dish by the item form's "Save changes" (one
 * transaction). `errors` uses the server's keys: `options.addonGroups.<index>.<field>`.
 */
export const AddonGroupEditor = memo(function AddonGroupEditor({
  groups,
  onChange,
  onRemoveGroup,
  onRemoveAddon,
  errors,
}: {
  groups: AddonGroupRow[];
  /** a state setter (functional updates keep the per-group callbacks stable) */
  onChange: Dispatch<SetStateAction<AddonGroupRow[]>>;
  onRemoveGroup: (group: AddonGroupRow) => void;
  onRemoveAddon: (addon: AddonRow) => void;
  errors: Record<string, string>;
}) {
  const onUpdate = useCallback(
    (groupKey: string, patch: Partial<AddonGroupRow> | ((group: AddonGroupRow) => Partial<AddonGroupRow>)) =>
      onChange((current) => current.map((group) => (group.key === groupKey ? { ...group, ...(typeof patch === "function" ? patch(group) : patch) } : group))),
    [onChange],
  );
  const removeAddon = useCallback(
    (groupKey: string, addon: AddonRow) => {
      onRemoveAddon(addon);
      onUpdate(groupKey, (group) => ({ addons: group.addons.filter((candidate) => candidate.key !== addon.key) }));
    },
    [onRemoveAddon, onUpdate],
  );

  return (
    <div className="space-y-3">
      {groups.length === 0 ? <p className="text-sm text-[var(--color-muted-ink)]">No add-ons yet.</p> : null}
      {groups.map((group, index) => (
        <GroupCard key={group.key} group={group} index={index} errors={errors} onUpdate={onUpdate} onRemoveGroup={onRemoveGroup} onRemoveAddon={removeAddon} />
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() =>
          onChange((current) => [...current, { key: newRowKey(), name: "", minSelect: 0, maxSelect: 1, isActive: true, addons: [{ key: newRowKey(), name: "", price: "0", isAvailable: true }] }])
        }
      >
        <Plus className="size-4" aria-hidden /> Add group
      </Button>
    </div>
  );
});
