import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin, Mouse } from "lucide-react";
import type { StorefrontContext } from "@/shared/contract/models";
import type { HeroSection as HeroSectionConfig } from "@/shared/contract/sections";
import { resolveImage } from "@/web/media";
import { cn } from "@/shared/utils";
import { CtaLink } from "@/components/storefront/cta-link";
import { serviceStatus } from "@/components/storefront/service-status";
import { CollageHero, DishesHero, EyebrowText, FramedHero } from "@/components/storefront/sections/hero-variants";

const HEIGHTS: Record<string, string> = {
  sm: "min-h-[min(48svh,420px)] md:min-h-[min(58svh,560px)]",
  md: "min-h-[min(62svh,560px)] md:min-h-[min(68svh,640px)]",
  lg: "min-h-[min(70svh,600px)] md:min-h-[min(100svh,900px)]",
  full: "min-h-[min(84svh,700px)] md:min-h-[100svh]",
};

const STATUS_DOT = {
  open: "bg-[var(--color-success)]",
  closing: "bg-[var(--color-warning)]",
  closed: "bg-white/45",
} as const;

/**
 * The cinematic first viewport: the restaurant's own photograph full bleed under a directional scrim,
 * the eyebrow, a serif headline, the introduction and two actions, then a quiet line that reads the
 * real hour from the primary location (open now until, closing soon, or when it opens). When it is the
 * first section of a page the header floats over it (SectionRenderer marks it `data-hero-overlay`).
 * Everything shown comes from the database.
 */
export function HeroSection({ section, context }: { section: HeroSectionConfig; context: StorefrontContext }) {
  if (section.layout === "split") return <SplitHeroSection section={section} />;
  if (section.layout === "framed") return <FramedHero section={section} context={context} />;
  if (section.layout === "collage") return <CollageHero section={section} context={context} />;
  if (section.layout === "dishes") return <DishesHero section={section} context={context} />;

  const image = resolveImage(section.image?.url) ?? resolveImage(context.restaurant.coverUrl);
  const overlay = section.overlay;
  const centered = section.alignment === "center";
  const compact = section.height === "sm";
  const location = context.primaryLocation;
  const status = location && !compact ? serviceStatus(location.hours, new Date(), context.restaurant.timezone) : null;
  const secondary = section.secondaryCta;
  // phones: the whole photo sits under the header and the text follows it, instead of the photo filling (and cropping to) a tall hero
  const whole = section.phonePhoto === "whole" && Boolean(image);

  return (
    <section
      className={cn(
        "tone-night relative isolate flex flex-col overflow-hidden",
        HEIGHTS[section.height] ?? HEIGHTS.lg,
        whole && "max-md:min-h-0",
      )}
    >
      {image ? (
        <>
          <div
            className={cn(
              "-z-20",
              whole
                ? "relative aspect-[16/9] w-full max-md:[[data-hero-overlay]_&]:mt-[var(--header-h,4.25rem)] md:absolute md:inset-0 md:aspect-auto"
                : "absolute inset-0",
            )}
          >
            <Image
              src={image}
              alt={section.image?.alt ?? ""}
              fill
              priority
              sizes="100vw"
              className="animate-hero object-cover"
            />
            {whole ? <span aria-hidden className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[var(--color-night)] to-transparent md:hidden" /> : null}
          </div>
          {/* phones: the text spans the full width under the photo's middle, so the side-to-side scrim below left half of
              every line on the bright, busy side of the photo — here the photo stays clear at the top and fades to night
              where the type sits */}
          {!centered && !whole ? (
            <span
              aria-hidden
              className="absolute inset-0 -z-10 md:hidden"
              style={{
                background: `linear-gradient(180deg, rgb(0 0 0 / 0.35) 0%, rgb(0 0 0 / ${Math.max(overlay - 0.2, 0.1)}) 18%, rgb(0 0 0 / ${Math.min(overlay + 0.3, 0.82)}) 46%, rgb(0 0 0 / 0.9) 70%, var(--color-night) 100%)`,
              }}
            />
          ) : null}
          {/* directional scrim: dark where the type sits, the photograph left clear on the other side */}
          <span
            aria-hidden
            className={cn("absolute inset-0 -z-10", whole && "max-md:hidden", !centered && !whole && "max-md:hidden")}
            style={{
              background: centered
                ? `linear-gradient(180deg, rgb(0 0 0 / ${Math.min(overlay + 0.2, 0.85)}) 0%, rgb(0 0 0 / ${overlay}) 45%, rgb(0 0 0 / ${Math.min(overlay + 0.25, 0.9)}) 100%)`
                : `linear-gradient(90deg, rgb(0 0 0 / ${Math.min(overlay + 0.3, 0.9)}) 0%, rgb(0 0 0 / ${overlay}) 42%, rgb(0 0 0 / ${Math.max(overlay - 0.35, 0.05)}) 78%), linear-gradient(180deg, rgb(0 0 0 / 0.45) 0%, transparent 28%, transparent 62%, rgb(0 0 0 / 0.55) 100%)`,
            }}
          />
        </>
      ) : (
        <span
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_80%_20%,color-mix(in_srgb,var(--color-brand)_35%,transparent),transparent_60%)]"
        />
      )}

      <div
        className={cn(
          "container-page flex w-full flex-1 flex-col justify-end pb-9 pt-12 md:justify-center md:pb-10 md:pt-20 [[data-hero-overlay]_&]:pt-[calc(var(--header-h,4.25rem)+2.75rem)] md:[[data-hero-overlay]_&]:pt-[calc(var(--header-h,4.25rem)+3rem)]",
          // phones, photo above the text: the photo already starts below the header, so the text needs no header padding
          // (it left ~110px of empty night between the photo and the tagline)
          whole && "max-md:pt-6 max-md:[[data-hero-overlay]_&]:pt-6",
          centered && "items-center text-center",
        )}
      >
        <div className={cn("max-w-[44rem]", centered && "mx-auto")}>
          {section.eyebrow ? (
            <p className={cn("eyebrow animate-rise mb-5 !normal-case text-white/85 md:mb-6", centered && "justify-center")}><EyebrowText text={section.eyebrow} /></p>
          ) : null}
          <h1 className={cn("animate-rise text-white [animation-delay:80ms]", compact ? "display-1" : "display-hero")}>
            {section.title}
          </h1>
          {section.subtitle ? (
            <p
              className={cn(
                "animate-rise mt-6 max-w-[36rem] text-pretty text-[15px] leading-[1.75] text-white/80 [animation-delay:160ms] md:mt-7 md:text-[17px]",
                centered && "mx-auto",
              )}
            >
              {section.subtitle}
            </p>
          ) : null}

          {section.primaryCta || secondary ? (
            <div
              className={cn(
                "animate-rise mt-8 flex flex-wrap items-center gap-x-6 gap-y-4 sm:gap-x-8 [animation-delay:240ms] md:mt-10",
                centered && "justify-center",
              )}
            >
              {section.primaryCta ? <CtaLink cta={{ ...section.primaryCta, style: "primary" }} size="lg" arrow className="px-6 sm:px-8" /> : null}
              {secondary ? (
                <Link
                  href={secondary.href}
                  className="group inline-flex items-center gap-2.5 text-[15px] font-semibold text-white underline decoration-white/40 decoration-1 underline-offset-[7px] transition-[text-decoration-color] duration-200 hover:decoration-white"
                >
                  {/reserv|book|table/i.test(`${secondary.href} ${secondary.label}`) ? (
                    <CalendarDays className="size-[18px] text-[var(--color-brand-accent)]" aria-hidden />
                  ) : (
                    <ArrowRight className="size-[18px] text-[var(--color-brand-accent)]" aria-hidden />
                  )}
                  {secondary.label}
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {!compact ? (
        <div className="container-page relative w-full pb-7 md:pb-10">
          <div className="flex flex-col gap-4 border-t border-white/15 pt-5 text-[13px] text-white/75 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <span className="hidden items-center gap-2.5 label-caps !normal-case font-semibold text-white/70 md:inline-flex">
                <Mouse className="animate-cue size-[18px]" aria-hidden />
                Scroll to explore
              </span>
              {status && location ? (
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="flex items-center gap-2 font-semibold text-white">
                    <span aria-hidden className={cn("relative size-2 rounded-full", STATUS_DOT[status.state])}>
                      {status.state !== "closed" ? (
                        <span className={cn("absolute inset-0 animate-ping rounded-full opacity-70", STATUS_DOT[status.state])} />
                      ) : null}
                    </span>
                    {status.headline}
                  </span>
                  {status.detail ? <span>{status.detail}</span> : null}
                  <span className="flex items-center gap-1.5">
                    <MapPin className="size-3.5" aria-hidden />
                    {[location.name, location.city].filter(Boolean).join(", ")}
                  </span>
                </span>
              ) : null}
            </div>
            {section.highlights.length ? (
              <ul className="hidden flex-wrap gap-x-5 gap-y-1.5 md:flex">
                {section.highlights.map((highlight) => (
                  <li key={highlight} className="flex items-center gap-2">
                    <span aria-hidden className="size-1 rounded-full bg-[var(--color-brand-accent)]" />
                    {highlight}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

/**
 * The light, left-text / right-photo hero (`layout: "split"`): no scrim, no overlay math — just the
 * theme's own paper ground, a serif headline and a floating cutout photo. `cutoutImage` is a
 * transparent-background product shot, a different asset than the regular full-bleed `image`; with none
 * set the text column takes the full width instead of leaving an empty gap. Button styles are fixed
 * (filled ink pill + outline) regardless of what's stored in `primaryCta.style` / `secondaryCta.style` —
 * that is what makes this layout read as this layout.
 */
function SplitHeroSection({ section }: { section: HeroSectionConfig }) {
  const cutout = resolveImage(section.cutoutImage?.url);
  return (
    // data-hero-light: the header floating over this hero switches to dark type instead of its photo scrim
    <section data-hero-light className="tone-paper relative isolate overflow-hidden">
      <div
        className={cn(
          "container-page grid items-center gap-10 py-14 md:py-20 [[data-hero-overlay]_&]:pt-[calc(var(--header-h,4.25rem)+3rem)] md:[[data-hero-overlay]_&]:pt-[calc(var(--header-h,4.25rem)+3.5rem)]",
          cutout ? "grid-cols-1 md:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]" : "grid-cols-1",
        )}
      >
        <div className={cn("max-w-xl", !cutout && "mx-auto text-center")}>
          {section.eyebrow ? (
            <p className={cn("eyebrow animate-rise mb-5 !normal-case md:mb-6", !cutout && "justify-center")}><EyebrowText text={section.eyebrow} /></p>
          ) : null}
          <h1 className="display-hero animate-rise [animation-delay:80ms]">{section.title}</h1>
          {section.subtitle ? (
            <p className="animate-rise mt-6 max-w-[34rem] text-pretty text-[15px] leading-[1.75] text-[var(--color-muted-ink)] [animation-delay:160ms] md:mt-7 md:text-[17px]">
              {section.subtitle}
            </p>
          ) : null}
          {section.primaryCta || section.secondaryCta ? (
            <div className={cn("animate-rise mt-8 flex flex-wrap items-center gap-4 [animation-delay:240ms] md:mt-10", !cutout && "justify-center")}>
              {section.primaryCta ? <CtaLink cta={{ ...section.primaryCta, style: "secondary" }} size="lg" /> : null}
              {section.secondaryCta ? <CtaLink cta={{ ...section.secondaryCta, style: "outline" }} size="lg" /> : null}
            </div>
          ) : null}
        </div>

        {cutout ? (
          <div className="relative mx-auto aspect-square w-full max-w-md md:max-w-none">
            <Image
              src={cutout}
              alt={section.cutoutImage?.alt ?? ""}
              fill
              priority
              sizes="(min-width: 768px) 42vw, 80vw"
              className="animate-rise object-contain [animation-delay:160ms]"
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
