import Link from "next/link";
import Image from "next/image";
import { formatMoney } from "@/shared/money";
import { resolveMenuImage } from "@/web/media";
import type { MenuItemSummary } from "@/shared/contract/models";
import { cn } from "@/shared/utils";
import { BranchReadyQuickAdd, QuickAddButton } from "./quick-add-button";
import { GridAddBar } from "./grid-add-bar";
import { SpiceLevel } from "./spice-level";

interface DishTileProps {
  item: MenuItemSummary;
  restaurantSlug: string;
  currencySymbol: string;
  locale: string;
  showPrepTime?: boolean;
  orderType?: string | undefined;
  /**
   * "card": photograph above a text panel (featured rails, related dishes).
   * "row": the printed-menu line: name, dotted leader, price, description, thumbnail (menu chapters).
   */
  layout?: "card" | "row";
  /** larger type for signature placements */
  size?: "md" | "lg";
  /**
   * Multi-branch ordering, outside the menu (home page sections): the tile opens the Menu page at this
   * dish's category, and the add control appears only once the customer's branch is chosen.
   */
  browseOnly?: boolean;
  /** switched off at the customer's chosen branch (the item itself is still on the menu elsewhere) */
  offAtBranch?: boolean;
  /** "card" layout only: a footer row of price + Add pill / stepper / Customize (the grid menu layout), instead of the floating + over the photo */
  inlineAdd?: boolean;
}

/**
 * One dish. The photograph and the name open the dish sheet (intercepted route); the add control adds a
 * simple dish straight to the cart, or opens the sheet when the dish needs a choice.
 */
export function DishTile({
  item,
  restaurantSlug,
  currencySymbol,
  locale,
  showPrepTime = false,
  orderType,
  layout = "card",
  size = "md",
  browseOnly = false,
  offAtBranch = false,
  inlineAdd = false,
}: DishTileProps) {
  if (offAtBranch) item = { ...item, isAvailable: false };
  const image = resolveMenuImage(item.imageUrl, item.categorySlug);
  const href = browseOnly
    ? `/menu${item.categorySlug ? `#${item.categorySlug}` : ""}`
    : `/menu/${item.slug}${orderType ? `?orderType=${orderType}` : ""}`;
  // the dish sheet opens over the page (no scroll); a jump to the menu chapter must scroll to its anchor
  const linkProps = browseOnly ? {} : { scroll: false as const };
  const price = formatMoney(item.priceFrom, { currency: currencySymbol, locale, compact: true });
  const AddControl = browseOnly ? BranchReadyQuickAdd : QuickAddButton;
  const add = (
    <AddControl
      restaurantSlug={restaurantSlug}
      item={{
        id: item.id,
        name: item.name,
        slug: item.slug,
        requiresSelection: item.requiresSelection,
        isAvailable: item.isAvailable,
        basePrice: item.basePrice,
        // already resolved (file-exists check + category fallback) — QuickAddButton is a client
        // component and cannot do that resolution itself (web/media.ts reads the filesystem)
        imageUrl: image,
      }}
      orderType={orderType}
      compact={layout === "row"}
    />
  );
  const badge = !item.isAvailable ? (
    <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/75 px-2.5 py-1 label-caps font-semibold text-white backdrop-blur">
      {offAtBranch ? "Not at this branch" : "Sold out today"}
    </span>
  ) : item.compareAtPrice ? (
    <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-[var(--color-brand-accent)] px-2.5 py-1 label-caps font-semibold text-[var(--color-brand-accent-foreground)]">
      Offer
    </span>
  ) : null;
  const meta =
    item.dietaryTags.length || item.spiceLevel > 0 || showPrepTime ? (
      <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 label-caps font-medium text-[var(--color-muted-ink)]">
        {item.dietaryTags.slice(0, 2).map((tag) => (
          <span key={tag}>{tag}</span>
        ))}
        <SpiceLevel level={item.spiceLevel} />
        {showPrepTime ? <span className="tabular normal-case tracking-normal">{item.prepTimeMinutes} min</span> : null}
      </p>
    ) : null;
  const was = item.compareAtPrice ? (
    <span className="ml-1.5 text-xs font-normal text-[var(--color-muted-ink)] line-through">
      {formatMoney(item.compareAtPrice, { currency: currencySymbol, locale })}
    </span>
  ) : null;

  if (layout === "row") {
    return (
      <article data-dish={item.slug} className="group grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-6 sm:gap-6">
        <div className="min-w-0">
          {/* phones: name on its own line, price under it — beside a 96px photo a shared row wrapped names to 3 lines */}
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
            <h3 className="min-w-0 font-[family-name:var(--font-display)] text-[1.2rem] leading-snug md:text-[1.3rem]">
              <Link href={href} {...linkProps} className="transition-colors duration-200 hover:text-[var(--color-brand-accent)]">
                {item.name}
              </Link>
            </h3>
            <span aria-hidden className="hidden min-w-6 flex-1 translate-y-[-4px] border-b border-dotted border-[var(--rule-strong)] sm:block" />
            <p className="tabular shrink-0 text-[15px] font-semibold">
              {/* a dish with sizes / a required choice: its cheapest price, marked "From" (as the inline-add layout does) */}
              {item.requiresSelection ? <span className="mr-1 label-caps font-medium text-[var(--color-muted-ink)]">From</span> : null}
              {price}
              {was}
            </p>
          </div>
          {item.description ? (
            <p className="mt-1.5 line-clamp-2 max-w-[56ch] text-[14px] leading-relaxed text-[var(--color-muted-ink)]">{item.description}</p>
          ) : null}
          {meta}
        </div>
        <div className="relative size-24 shrink-0 sm:size-28">
          <Link
            href={href}
            {...linkProps}
            tabIndex={-1}
            aria-hidden
            className="plate block !aspect-square size-full"
          >
            {image ? (
              <Image
                src={image}
                alt=""
                fill
                sizes="112px"
                className={cn("zoom-on-hover object-cover", !item.isAvailable && "grayscale")}
              />
            ) : (
              <span className="grid h-full place-items-center font-[family-name:var(--font-display)] text-3xl text-[var(--color-muted-ink)]">
                {item.name.slice(0, 1)}
              </span>
            )}
          </Link>
          <div className="absolute -bottom-2 -right-2">{add}</div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-dish={item.slug}
      className="group flex h-full flex-col overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-hairline)] bg-[var(--color-surface)] transition-[border-color,box-shadow,transform] duration-300 [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-[var(--shadow-card)]"
    >
      <div className="plate reveal-plate !rounded-none">
        <Link href={href} {...linkProps} tabIndex={-1} aria-hidden className="absolute inset-0">
          {image ? (
            <Image
              src={image}
              alt=""
              fill
              sizes={size === "lg" ? "(min-width: 1280px) 300px, (min-width: 640px) 45vw, 78vw" : "(min-width: 1024px) 300px, (min-width: 640px) 33vw, 50vw"}
              className={cn("zoom-on-hover object-cover", !item.isAvailable && "grayscale")}
            />
          ) : (
            <span aria-hidden className="grid h-full place-items-center font-[family-name:var(--font-display)] text-5xl text-[var(--color-muted-ink)]">
              {item.name.slice(0, 1)}
            </span>
          )}
        </Link>
        {badge}
        {inlineAdd ? (
          // the add control lives on the photo's bottom-right corner, so the footer is only the price: it never
          // wraps, and a card in the cart (wider stepper) lines up with the card beside it
          <div className="absolute bottom-2.5 right-2.5 max-w-[calc(100%-1.25rem)]">
            <GridAddBar
                restaurantSlug={restaurantSlug}
                item={{
                  id: item.id,
                  name: item.name,
                  slug: item.slug,
                  requiresSelection: item.requiresSelection,
                  isAvailable: item.isAvailable,
                  basePrice: item.basePrice,
                  imageUrl: image,
                }}
                orderType={orderType}
              />
          </div>
        ) : (
          <div className="absolute bottom-3 right-3">{add}</div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4 md:p-5">
        <h3 className={cn("font-semibold", size === "lg" ? "text-[1.05rem]" : "text-[15px]", "leading-snug")} style={{ fontFamily: "var(--font-sans)" }}>
          <Link href={href} {...linkProps} className="transition-colors duration-200 hover:text-[var(--color-brand)]">
            {item.name}
          </Link>
        </h3>
        {item.description ? (
          <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-[var(--color-muted-ink)]">{item.description}</p>
        ) : null}
        {meta}
        {inlineAdd ? (
          <div className="mt-auto pt-4">
            <div className="h-px bg-[var(--color-hairline)]" />
            <div className="flex items-end pt-3">
              <div className="flex min-w-0 flex-col">
                {item.requiresSelection ? <span className="label-caps text-[var(--color-muted-ink)]">From</span> : null}
                <p className="tabular font-[family-name:var(--font-display)] text-[1.15rem] font-medium leading-tight text-[var(--color-brand)] sm:text-[1.25rem]">
                  {price}
                  {was}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <p className="tabular mt-auto pt-4 text-[15px] font-semibold">
            {item.requiresSelection ? <span className="mr-1 label-caps font-medium text-[var(--color-muted-ink)]">From</span> : null}
            {price}
            {was}
          </p>
        )}
      </div>
    </article>
  );
}
