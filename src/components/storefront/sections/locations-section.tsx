import { ArrowUpRight, MapPin, Phone } from "lucide-react";
import type { StorefrontContext } from "@/shared/contract/models";
import type { LocationsSection as LocationsConfig } from "@/shared/contract/sections";
import { formatHours, groupHours, zonedNow } from "@/shared/hours";
import { cn } from "@/shared/utils";
import { SectionHeading } from "@/components/storefront/section-heading";
import { SectionShell, type SectionTone } from "@/components/storefront/section-shell";
import { serviceStatus } from "@/components/storefront/service-status";
import { getLocations } from "@/server/services/restaurants";

/** one-branch panel: a hairline-ruled label / value row */
const PANEL_ROW = "grid grid-cols-[minmax(0,1fr)] gap-1.5 border-t border-[var(--rule)] py-4 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-6 md:py-5";
const PANEL_LABEL = "pt-0.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-muted-ink)]";
const statusDot = (state: "open" | "closing" | "closed") =>
  state === "open" ? "bg-[var(--color-success)]" : state === "closing" ? "bg-[var(--color-warning)]" : "bg-[var(--rule-strong)]";

/** Every active location as an editorial block: name, live open / closed line, address, phone and the full week of hours. */
export async function LocationsSection({ section, context, tone }: { section: LocationsConfig; context: StorefrontContext; tone?: SectionTone }) {
  const locations = (await getLocations(context.restaurant.id))
    .filter((location) => location.isActive)
    .slice(0, section.limit);

  if (!locations.length) return null;
  const { timezone } = context.restaurant;
  const today = zonedNow(new Date(), timezone).dayKey;
  const mapUrl = context.config.contact.mapEmbedUrl;
  const single = locations.length === 1;

  return (
    <SectionShell tone={tone ?? "paper"}>
      {/* one branch: the heading beside one flat panel (a lone list item under the heading left the right half empty) */}
      <div className={cn(single && "grid grid-cols-[minmax(0,1fr)] gap-8 md:gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-20")}>
      <SectionHeading eyebrow="Visit" title={section.title} subtitle={section.subtitle} />
      <ul className={cn("grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-10", !single && "section-body", locations.length > 1 && "md:grid-cols-2")}>
        {locations.map((location) => {
          const hours = groupHours(formatHours(location.hours, today));
          const status = serviceStatus(location.hours, new Date(), timezone);
          const address = [location.addressLine1, location.addressLine2, location.area, location.city].filter(Boolean).join(", ");
          const directions =
            section.showMap && location.latitude && location.longitude
              ? (mapUrl ?? `https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`)
              : null;
          if (single) {
            return (
              <li key={location.id} className="border-y border-[var(--rule-strong)]">
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-5 md:py-6">
                  <h3 className="display-2">{location.name}</h3>
                  <p className="inline-flex items-center gap-2 rounded-full border border-[var(--rule-strong)] px-3.5 py-1.5 text-[13px] font-semibold">
                    <span aria-hidden className={cn("size-2 rounded-full", statusDot(status.state))} />
                    {status.headline}
                    {status.detail ? <span className="font-normal text-[var(--color-muted-ink)]">{status.detail}</span> : null}
                  </p>
                </div>
                <dl className="text-[15px]">
                  <div className={PANEL_ROW}>
                    <dt className={PANEL_LABEL}>Address</dt>
                    <dd className="flex items-start gap-2.5">
                      <MapPin className="mt-1 size-4 shrink-0 text-[var(--color-brand-accent)]" aria-hidden />
                      <span>{address}</span>
                    </dd>
                  </div>
                  {location.phone ? (
                    <div className={PANEL_ROW}>
                      <dt className={PANEL_LABEL}>Phone</dt>
                      <dd className="flex items-center gap-2.5">
                        <Phone className="size-4 shrink-0 text-[var(--color-brand-accent)]" aria-hidden />
                        <a href={`tel:${location.phone.replace(/\s+/g, "")}`} className="tabular underline-offset-4 transition-colors hover:text-[var(--color-brand)] hover:underline">
                          {location.phone}
                        </a>
                      </dd>
                    </div>
                  ) : null}
                  <div className={PANEL_ROW}>
                    <dt className={PANEL_LABEL}>Hours</dt>
                    <dd>
                      <ul className="grid gap-1.5">
                        {hours.map((row) => (
                          <li
                            key={row.day}
                            className={cn(
                              "flex items-baseline justify-between gap-4",
                              row.isToday ? "font-semibold text-[var(--color-ink)]" : "text-[var(--color-muted-ink)]",
                            )}
                          >
                            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                              {row.label}
                              {row.isToday ? (
                                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-brand-accent)]">Today</span>
                              ) : null}
                            </span>
                            <span className="tabular shrink-0">{row.text || "Closed"}</span>
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                </dl>
                {directions ? (
                  <div className="border-t border-[var(--rule)] py-5 md:py-6">
                    <a
                      href={directions}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[var(--radius-control,9999px)] bg-[var(--color-brand)] px-6 text-sm font-semibold text-[var(--color-brand-foreground)] transition-[filter] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)] sm:w-auto"
                    >
                      Get directions
                      <ArrowUpRight className="size-4" aria-hidden />
                    </a>
                  </div>
                ) : null}
              </li>
            );
          }
          return (
            <li key={location.id} className="flex flex-col border-t border-[var(--rule-strong)] pt-8">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                <h3 className="display-2">{location.name}</h3>
                <p className="flex items-center gap-2 text-[13px] font-semibold">
                  <span aria-hidden className={cn("size-2 rounded-full", statusDot(status.state))} />
                  {status.headline}
                  {status.detail ? <span className="font-normal text-[var(--color-muted-ink)]">{status.detail}</span> : null}
                </p>
              </div>
              <p className="mt-4 flex items-start gap-2.5 text-[15px] text-[var(--color-muted-ink)]">
                <MapPin className="mt-0.5 size-4 shrink-0 text-[var(--color-brand-accent)]" aria-hidden />
                <span>{address}</span>
              </p>
              {location.phone ? (
                <p className="mt-2 flex items-center gap-2.5 text-[15px]">
                  <Phone className="size-4 text-[var(--color-brand-accent)]" aria-hidden />
                  <a href={`tel:${location.phone.replace(/\s+/g, "")}`} className="transition-colors hover:text-[var(--color-brand)]">
                    {location.phone}
                  </a>
                </p>
              ) : null}

              <dl className="mt-7 grid max-w-sm grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-2 text-[14px]">
                {hours.map((row) => (
                  <div
                    key={row.day}
                    className={cn("contents", row.isToday ? "font-semibold text-[var(--color-ink)]" : "text-[var(--color-muted-ink)]")}
                  >
                    <dt>{row.label}</dt>
                    <dd className="tabular text-right">{row.text || "Closed"}</dd>
                  </div>
                ))}
              </dl>

              {directions ? (
                <a
                  className="link-arrow mt-8 self-start"
                  href={directions}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Get directions
                  <ArrowUpRight aria-hidden />
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>
      </div>
    </SectionShell>
  );
}
