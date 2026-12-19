"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight, Banknote, Bike, Check, ChevronDown, ChevronRight, Clock, CreditCard, Landmark, Loader2, Lock, Mail, MapPin, MessageCircle,
  Plus, ShieldCheck, ShoppingBag, Store, User, UtensilsCrossed, Wallet, type LucideIcon,
} from "lucide-react";
import { isValidPhoneNumber, type CountryCode } from "libphonenumber-js";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { FieldError, Input, inputStyles, Label, readOnlyField, Select, Textarea } from "@/components/ui/input";
import {
  checkGuestContactAction,
  placeOrderAction,
  repriceCheckoutAction,
  sendGuestVerificationCodeAction,
} from "@/app/(site)/checkout/actions";
import { ensureVerificationCodeAction } from "@/app/(site)/account/actions";
import { GuestVerifyDialog } from "@/components/storefront/guest-verify-dialog";
import { PAYMENT_METHOD_LABELS, PAYMENT_METHOD_ORDER_TYPES, type CheckoutMode, type OrderType, type PaymentMethod } from "@/shared/contract/enums";
import { formatMoney, sumMoney } from "@/shared/money";
import type { CustomerAddress, DeliveryZone, RestaurantLocation } from "@/shared/contract/models";
import { cn } from "@/shared/utils";
import { PhoneInput } from "@/components/storefront/phone-input";
import { VerifyEmailForm } from "@/components/storefront/verify-email-form";
import { useLocalCart } from "@/components/storefront/local-cart";
import { LocationPicker, type ResolvedLocation } from "@/components/storefront/location-picker";
import { sortByDistance } from "@/shared/geo";
import { sameCity, type DeliveryDestination } from "@/shared/branching";
import { useBranching } from "@/components/storefront/branching";
import { signInHref } from "@/shared/return-to";
import { useConfirm } from "@/components/ui/confirm-dialog";
import type { ArrivalSlot } from "@/shared/dine-in";

export interface CheckoutPricing {
  subtotal: string;
  discount: string;
  deliveryFee: string;
  serviceFee: string;
  tax: string;
  taxLabel: string;
  taxIncluded: boolean;
  /** percentage, e.g. "8.0000" — varies by payment method (card vs. cash on delivery); shown next to the tax line */
  taxRate: string;
  total: string;
}

/** One readable row in the order-summary ticket — a trimmed-down `TrayLineView`, display only. */
export interface CheckoutSummaryItem {
  name: string;
  /** resolved menu photo (`resolveMenuImage`), null = placeholder */
  imageUrl: string | null;
  quantity: number;
  variantName: string | null;
  addonNames: string[];
  lineTotal: string;
}

/**
 * Navigates the browser to a gateway's hosted page via a real POST, the way JazzCash's Hosted
 * Checkout Page (and most redirect-based wallet/card gateways) require — a `fetch`/GET redirect
 * cannot carry these fields. The form is submitted and left in the DOM; the page is about to
 * navigate away, so nothing needs to clean it up.
 */
/** A random UUID v4; `crypto.randomUUID` only exists on https/localhost, so a plain-http LAN test still works. */
function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function submitWalletForm(formAction: string, formFields: Record<string, string>): void {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = formAction;
  form.style.display = "none";
  for (const [name, value] of Object.entries(formFields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

interface CheckoutFormProps {
  /** "Restaurant closed · opens 12:00 PM" while the branch that would cook it is closed: Place order is disabled */
  closedLabel?: string | null;
  restaurantSlug: string;
  orderType: OrderType;
  orderTypeOptions: OrderType[];
  items: CheckoutSummaryItem[];
  pricing: CheckoutPricing;
  couponCode: string | null;
  zones: Pick<DeliveryZone, "id" | "name" | "deliveryFee" | "minOrderAmount">[];
  paymentMethods: PaymentMethod[];
  currencySymbol: string;
  locale: string;
  isSignedIn: boolean;
  emailVerified: boolean;
  customerDefaults: { fullName: string; phone: string; email: string } | null;
  /** the restaurant's own city (primary location), prefilled for delivery */
  defaultCity: string;
  /** the signed-in account's email: shown read-only and always the one used for the order */
  accountEmail: string | null;
  /** the account's saved mobile (E.164): shown read-only; null = ask once, saved with the order */
  savedPhone: string | null;
  /** the customer's saved delivery addresses (profile) */
  savedAddresses: CustomerAddress[];
  /** country preselected in the phone picker (the restaurant's country) */
  phoneCountry: CountryCode;
  /** active branches; the delivery-location step recommends the nearest one within the customer's city */
  locations: RestaurantLocation[];
  /** the cart's current branch (null on a fresh cart, defaults to the primary location server-side) */
  initialLocationId: string | null;
  /** server-resolved Google Maps browser key; the map/search picker hides itself when this is null */
  googleMapsApiKey: string | null;
  /**
   * Multi-branch ordering (`features.BranchingFeature`): the branch was chosen on the menu and is fixed
   * here — no branch cards, no re-ranking by city — and the destination chosen there prefills the address.
   * Absent with the feature off: the branch step below works exactly as before.
   */
  branch?: { name: string; menuHref: string; destination: DeliveryDestination | null } | null;
  /** the branch that will cook this order (every restaurant, flag on or off): named on pickup / dine-in and in the confirmation */
  orderBranch?: { name: string; address: string; city: string | null } | null;
  /**
   * The city of the location chosen on the menu. Known: pickup / dine-in are already limited to that city's branches.
   * Unknown: Place order first asks the customer to confirm the branch and its city (a Karachi customer once placed a
   * pickup order at a Lahore branch).
   */
  chosenCity?: string | null;
  /** seated at a table of this branch by its QR code: dine-in uses this table and needs no arrival time */
  seatedTable?: string | null;
  /** dine-in ordered ahead: the arrival times the branch can take (server-built, re-checked by createOrder) */
  arrivalSlots?: ArrivalSlot[];
  /**
   * "whatsapp" (platform-set): no email/OTP step, email optional, and the order is handed to the restaurant's
   * WhatsApp from the order page (`?wa=1`) instead of the usual confirmation. Cash methods only (server-filtered).
   */
  checkoutMode?: CheckoutMode;
}

/** Checkout look. Every colour, radius and shadow is a theme token (`web/theme.ts`), never a fixed palette. */
const card = "rounded-[var(--radius-card)] border border-[var(--color-hairline)] bg-[var(--color-surface)] p-4 min-[360px]:p-5 sm:p-7";
const choice =
  "relative flex cursor-pointer rounded-[var(--radius-card)] border text-left transition-[border-color,background-color,box-shadow,color,transform] duration-200 motion-reduce:transition-none has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--color-brand)]";
/** the one selected look for every choice card (order type, address, payment): solid brand, accent check at the end */
const choiceOn = "border-[var(--color-brand)] bg-[var(--color-brand)] text-[var(--color-brand-foreground)]";
const onIcon = "bg-[color-mix(in_srgb,var(--color-brand-foreground)_16%,transparent)] text-[var(--color-brand-foreground)]";
const onText = "text-[color-mix(in_srgb,var(--color-brand-foreground)_80%,transparent)]";
const choiceOff = "border-[var(--color-hairline)] bg-[var(--color-surface)] hover:border-[color-mix(in_srgb,var(--color-brand)_45%,var(--color-hairline))]";
const field = "h-12";
const ctaButton =
  "group flex h-13 w-full items-center justify-between gap-3 rounded-[var(--radius-control)] bg-[var(--color-brand)] px-5 text-[15px] font-semibold text-[var(--color-brand-foreground)] transition-[background-color,transform,box-shadow] duration-200 hover:bg-[color-mix(in_srgb,var(--color-brand)_86%,black)] hover:shadow-[var(--shadow-brand)] active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)] motion-reduce:transition-none motion-reduce:active:scale-100";

const ORDER_TYPE_COPY: Record<OrderType, { title: string; text: string; icon: LucideIcon }> = {
  delivery: { title: "Delivery", text: "Get it at your doorstep", icon: Bike },
  pickup: { title: "Pickup", text: "Collect from restaurant", icon: ShoppingBag },
  dine_in: { title: "Dine-in", text: "Order ahead or from your table", icon: UtensilsCrossed },
};

/** Only claims that hold for each method (card_online / wallet go to the restaurant's configured provider's hosted page). */
const PAYMENT_COPY: Record<PaymentMethod, { text: string; icon: LucideIcon }> = {
  cash_on_delivery: { text: "Pay when your order arrives", icon: Banknote },
  cash: { text: "Pay at the restaurant", icon: Banknote },
  card_online: { text: "Pay on the provider's secure page", icon: CreditCard },
  card_terminal: { text: "Pay by card at the counter", icon: CreditCard },
  wallet: { text: "Pay from your mobile wallet", icon: Wallet },
  bank_transfer: { text: "Pay directly from your bank account", icon: Landmark },
};

/** every checkout card's title: one size, the heading face at its theme weight (h2 base style) */
const sectionTitle = "text-[1.25rem] leading-tight sm:text-[1.4rem]";

function StepHeader({ index, title, subtitle, id }: { index: number; title: string; subtitle: string; id?: string }) {
  return (
    // phones: a small badge on the title's line and the subtitle full width under both (the badge used to take a
    // 60px column, wrapping short titles onto two lines and squeezing the subtitle); sm+: badge column beside both
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 sm:items-start sm:gap-x-4">
      <span
        aria-hidden
        className="tabular grid size-8 shrink-0 place-items-center rounded-full border border-[var(--rule-strong)] bg-[var(--brand-tint)] font-[family-name:var(--font-display)] text-[13px] text-[var(--color-brand)] sm:row-span-2 sm:size-11 sm:text-[15px]"
      >
        {String(index).padStart(2, "0")}
      </span>
      <h2 id={id} className={cn(sectionTitle, "text-[var(--color-ink)] sm:pt-0.5")}>{title}</h2>
      <p className="col-span-2 text-sm text-[var(--color-muted-ink)] sm:col-span-1 sm:col-start-2">{subtitle}</p>
    </div>
  );
}

/** The visible radio dot; the real input is visually hidden inside the same label. */
function RadioDot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full border-[1.5px]",
        on ? "border-[var(--color-brand-accent)] bg-[var(--color-brand-accent)] text-[var(--color-brand-accent-foreground)]" : "border-[var(--rule-strong)] bg-[var(--color-surface)]",
      )}
    >
      {on ? <Check className="size-3.5" strokeWidth={3} /> : null}
    </span>
  );
}

/**
 * Checkout form. Field-level validation happens here for fast feedback; the
 * authoritative validation, pricing and coupon checks all run inside the server
 * action (createOrder) before anything is written.
 */
export function CheckoutForm({
  closedLabel = null,
  restaurantSlug,
  orderType,
  orderTypeOptions,
  items,
  pricing: initialPricing,
  couponCode,
  zones,
  paymentMethods,
  currencySymbol,
  locale,
  isSignedIn,
  emailVerified,
  checkoutMode = "standard",
  customerDefaults,
  defaultCity,
  accountEmail,
  savedPhone,
  savedAddresses,
  phoneCountry,
  locations,
  initialLocationId,
  googleMapsApiKey,
  branch = null,
  orderBranch = null,
  chosenCity = null,
  seatedTable = null,
  arrivalSlots = [],
}: CheckoutFormProps) {
  const { confirm, dialog: confirmDialog } = useConfirm();
  // dine-in at a table it was not seated at by QR: "I'm already at a table" reveals a table field instead of arrival time
  const [atTableNow, setAtTableNow] = useState(false);
  const branchLocked = Boolean(branch);
  const destination = branch?.destination ?? null;
  // Multi-branch: the delivery location was chosen on the menu and decided the branch, so here it is a
  // read-only card ("Change" reopens the same location sheet, which re-ranks the branches). Only the
  // details a rider needs are asked. Editing area/city here could only produce an address this branch
  // cannot serve (refused by createOrder) — so it is not offered.
  const locationLocked = branchLocked && destination !== null;
  const branching = useBranching();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  // state updates are async; this closes the window in which a fast double-click could submit twice
  const submitting = useRef(false);
  // one key for this checkout: a retry after "We could not confirm your order" (or any repeat) gets the same
  // order back from the server instead of a second one
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [orderTypeState, setOrderTypeState] = useState<OrderType>(orderType);
  // The server already filters `paymentMethods` for the cart's order type at load ("cash on
  // delivery" for pickup/dine-in makes no sense) — this re-filters client-side too, because
  // switching order type on this page (below) doesn't re-render from the server.
  const availablePaymentMethods = useMemo(
    () => paymentMethods.filter((method) => PAYMENT_METHOD_ORDER_TYPES[method].includes(orderTypeState)),
    [paymentMethods, orderTypeState],
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(availablePaymentMethods[0] ?? "cash");
  useEffect(() => {
    if (!availablePaymentMethods.includes(paymentMethod)) {
      setPaymentMethod(availablePaymentMethods[0] ?? "cash");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availablePaymentMethods]);

  // the server's preview (re-priced below when the payment method or the delivery address changes)
  const [pricing, setPricing] = useState<CheckoutPricing>(initialPricing);
  const [repricing, setRepricing] = useState(false);
  const repriceRequestId = useRef(0);
  const [tip, setTip] = useState("");
  const [customTip, setCustomTip] = useState(false);
  const customTipInput = useRef<HTMLInputElement>(null);
  const whatsappMode = checkoutMode === "whatsapp";
  const [needsVerification, setNeedsVerification] = useState(isSignedIn && !emailVerified && !whatsappMode);
  const [phone, setPhone] = useState(savedPhone ?? "");
  // Guest checkout OTP gate: a phone already tied to a real account (checked as they type), the
  // {phone, email} pair the guest last verified (so re-submitting doesn't re-prompt), and whether the
  // "Place order" OTP modal is open. The payload built at submit time is kept so the modal's onDone
  // can finish the same submission without the customer re-entering anything.
  const [phoneTakenMessage, setPhoneTakenMessage] = useState<string | null>(null);
  const [emailTakenMessage, setEmailTakenMessage] = useState<string | null>(null);
  // a guest's email is controlled (not read from FormData alone) so it can be checked as they type
  const [guestEmail, setGuestEmail] = useState(customerDefaults?.email ?? "");
  const [guestVerifiedFor, setGuestVerifiedFor] = useState<{ phone: string; email: string } | null>(null);
  const [guestModalOpen, setGuestModalOpen] = useState(false);
  const [sendingGuestCode, setSendingGuestCode] = useState(false);
  // the order is placed and the page is navigating away: the button says where to and stays locked
  const [leaving, setLeaving] = useState<string | null>(null);
  const pendingGuestPayload = useRef<Record<string, unknown> | null>(null);
  // a saved address is the default when there is one; "new" shows the address fields
  const [addressChoice, setAddressChoice] = useState<string>(() => {
    // the address the branch was chosen for (menu) wins: a saved one by id, else it fills "new address"
    if (destination) return savedAddresses.find((address) => address.id === destination.addressId)?.id ?? "new";
    return savedAddresses.find((address) => address.isDefault)?.id ?? savedAddresses[0]?.id ?? "new";
  });
  const chosenAddress = savedAddresses.find((address) => address.id === addressChoice) ?? null;
  // "Change" on the locked card picks a new destination; the page re-renders with it — follow it, never
  // keep the previous address (it would be another place, possibly another branch's)
  const destinationKey = destination ? `${destination.addressId ?? ""}|${destination.label}|${destination.line1}` : "";
  const lastDestination = useRef(destinationKey);
  useEffect(() => {
    if (!locationLocked || lastDestination.current === destinationKey) return;
    lastDestination.current = destinationKey;
    setAddressChoice(savedAddresses.find((address) => address.id === destination!.addressId)?.id ?? "new");
    setNewAddress((current) => ({ ...current, addressLine1: destination!.line1, addressLine2: "" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destinationKey]);
  const router = useRouter();
  // Back from the payment page can restore this page from the back/forward cache with the lock still on;
  // re-render it from the server instead (the tray is already cleared, so it shows the current state)
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setLeaving(null);
      router.refresh();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [router]);
  const { clear: clearLocalCart, setLocationId, setOrderType: setCartOrderType } = useLocalCart();

  // "new address" fields are controlled so the map/search picker can fill them in; still hand-editable.
  const [newAddress, setNewAddress] = useState({
    addressLine1: destination?.line1 ?? "",
    addressLine2: "",
    area: destination?.area ?? "",
    city: destination?.city || defaultCity,
    postalCode: destination?.postalCode ?? "",
  });
  // "Save this address for next time" (new delivery address, signed in): saved after the order commits
  const [saveForLater, setSaveForLater] = useState(false);
  const [saveLabel, setSaveLabel] = useState(savedAddresses.length === 0 ? "Home" : "Other");
  const [pickedPoint, setPickedPoint] = useState<{ latitude: number; longitude: number } | null>(
    destination?.latitude != null && destination.longitude != null ? { latitude: destination.latitude, longitude: destination.longitude } : null,
  );
  const handlePickedLocation = (resolved: ResolvedLocation) => {
    setNewAddress((current) => ({
      ...current,
      addressLine1: resolved.addressLine1 || current.addressLine1,
      area: resolved.area || current.area,
      city: resolved.city || current.city,
      postalCode: resolved.postalCode || current.postalCode,
    }));
    setPickedPoint({ latitude: resolved.latitude, longitude: resolved.longitude });
  };

  const customerPoint = chosenAddress?.latitude && chosenAddress?.longitude
    ? { latitude: chosenAddress.latitude, longitude: chosenAddress.longitude }
    : pickedPoint;
  const customerCity = (chosenAddress ? chosenAddress.city : newAddress.city) ?? "";

  // Re-price whenever what decides the total changes: tax can depend on the payment method (card vs. cash on
  // delivery), and for delivery the fee is the zone that covers THIS address plus the distance fee from its pin —
  // the same rules createOrder charges with. (The preview used to price the branch's first zone at its flat fee,
  // so the total shown could differ from the one charged.) Incomplete addresses keep the last total; a stale
  // response never overwrites a newer one (requestId guard).
  const priceAddress =
    orderTypeState === "delivery" && customerCity.trim() && ((chosenAddress ? chosenAddress.area : newAddress.area)?.trim() || customerPoint)
      ? {
          area: (chosenAddress ? chosenAddress.area : newAddress.area) ?? "",
          city: customerCity,
          postalCode: (chosenAddress ? chosenAddress.postalCode : newAddress.postalCode) ?? "",
          ...(customerPoint ? { latitude: customerPoint.latitude, longitude: customerPoint.longitude } : {}),
        }
      : null;
  // bumped when "Place order" is refused with PRICE_CHANGED: prices the page again with the same inputs
  const [repriceNonce, setRepriceNonce] = useState(0);
  const repriceKey = JSON.stringify([paymentMethod, orderTypeState, priceAddress, repriceNonce]);
  // the page priced the default payment method with no address: anything else (including a delivery address the
  // form starts with) is priced again once, on mount
  const lastRepriceKey = useRef(JSON.stringify([paymentMethod, orderTypeState, null, 0]));
  useEffect(() => {
    if (lastRepriceKey.current === repriceKey) return;
    lastRepriceKey.current = repriceKey;
    const requestId = ++repriceRequestId.current;
    setRepricing(true);
    const timer = window.setTimeout(() => {
      repriceCheckoutAction(restaurantSlug, { paymentMethod, ...(priceAddress ? { address: priceAddress } : {}) })
        .then((result) => {
          if (requestId !== repriceRequestId.current) return; // superseded by a later change
          setRepricing(false);
          if (result.success) setPricing(result.data);
          // a failure (an address no zone covers, the cart changed underneath) keeps the last good totals;
          // "Place order" recomputes authoritatively and says what is wrong
        })
        .catch(() => requestId === repriceRequestId.current && setRepricing(false));
    }, 350); // typing an area: one request when they pause
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repriceKey, restaurantSlug]);

  const activeLocations = locations.filter((location) => location.isActive);
  const cityMatches = customerCity.trim()
    ? activeLocations.filter((location) => (location.city ?? "").trim().toLowerCase() === customerCity.trim().toLowerCase())
    : activeLocations;
  const rankedBranches = customerPoint ? sortByDistance(cityMatches, customerPoint) : cityMatches.map((location) => ({ ...location, distanceKm: null as number | null }));
  const recommendedId = customerPoint && rankedBranches.length ? rankedBranches[0]!.id : null;

  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(initialLocationId);
  const syncedLocationRef = useRef<string | null>(initialLocationId);
  const [, startBranchSync] = useTransition();

  // Recommend/auto-select the nearest branch in the detected city whenever the address (and so the
  // ranking) changes; the customer can still tap another card in the same city to override it.
  const rankedIds = rankedBranches.map((location) => location.id).join(",");
  useEffect(() => {
    if (branchLocked || !rankedBranches.length) return;
    const stillValid = rankedBranches.some((location) => location.id === selectedLocationId);
    if (!stillValid) setSelectedLocationId(recommendedId ?? rankedBranches[0]!.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rankedIds, recommendedId]);

  // Persists the chosen branch on the tray cookie (so delivery-zone matching and the order use it; there
  // is no database cart), then refreshes the page to re-price with that branch's delivery zones.
  useEffect(() => {
    if (!selectedLocationId || selectedLocationId === syncedLocationRef.current) return;
    syncedLocationRef.current = selectedLocationId;
    startBranchSync(() => {
      setLocationId(selectedLocationId); // writes the cookie synchronously (local-cart.tsx#commit)
      router.refresh();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLocationId]);

  useEffect(() => {
    if (needsVerification) void ensureVerificationCodeAction(restaurantSlug);
    // only on first mount of the gate: resending belongs to the form's own "Resend code" button
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Guest only: tell them right away if this phone or email already belongs to a real account (they
  // should sign in instead), rather than at "Place order" — which re-checks both server-side anyway.
  useEffect(() => {
    const checkPhone = !isSignedIn && Boolean(phone) && isValidPhoneNumber(phone);
    const email = guestEmail.trim();
    const checkEmail = !isSignedIn && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!checkPhone) setPhoneTakenMessage(null);
    if (!checkEmail) setEmailTakenMessage(null);
    if (!checkPhone && !checkEmail) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void checkGuestContactAction(restaurantSlug, {
        ...(checkPhone ? { phone } : {}),
        ...(checkEmail ? { email } : {}),
      }).then((result) => {
        if (cancelled || !result.success) return;
        if (checkPhone) setPhoneTakenMessage(result.data.phoneTaken ? "This phone number already has an account. Please sign in to use it." : null);
        if (checkEmail) setEmailTakenMessage(result.data.emailTaken ? "This email already has an account. Please sign in to use it." : null);
      });
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isSignedIn, phone, guestEmail, restaurantSlug]);

  const money = (value: string) => formatMoney(value, { currency: currencySymbol, locale });
  const tipOptions = useMemo(() => {
    const subtotal = Number(pricing.subtotal);
    return [0, Math.round(subtotal * 0.05), Math.round(subtotal * 0.1)].filter((value, index, all) => all.indexOf(value) === index);
  }, [pricing.subtotal]);

  // The page prices without a tip and the order adds it untaxed (domain/pricing.ts), so the amount on the
  // button is what is actually charged only once the tip is added here.
  const tipValid = /^\d+(\.\d{1,2})?$/.test(tip);
  const totalDue = tipValid ? sumMoney([pricing.total, tip]).toFixed(2) : pricing.total;
  const onlinePayment = paymentMethod === "card_online" || paymentMethod === "wallet";
  const lockedBranchCard = branch ? (
    <Link
      href={branch.menuHref}
      className="group flex items-center gap-3.5 rounded-[var(--radius-card)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-4 py-3.5 transition-[border-color] duration-200 hover:border-[color-mix(in_srgb,var(--color-brand)_45%,var(--color-hairline))] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)] motion-reduce:transition-none"
    >
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-brand)] bg-[var(--brand-tint)] text-[var(--color-brand)]">
        <Store className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold">{branch.name}</span>
        <span className="block text-[13px] text-[var(--color-muted-ink)]">
          {orderTypeState === "delivery" ? "Prepares and delivers this order" : "Prepares this order"}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1 text-[13px] font-medium text-[var(--color-brand)]">
        Change<span className="sr-only"> branch</span>
        <ChevronRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden />
      </span>
    </Link>
  ) : null;
  // the branch that cooks it, as a plain card when the menu did not lock one (single-branch restaurants)
  const branchCard =
    lockedBranchCard ??
    (orderBranch ? (
      <div className="flex items-center gap-3.5 rounded-[var(--radius-card)] border border-[var(--color-hairline)] px-4 py-3.5">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-brand)] bg-[var(--brand-tint)] text-[var(--color-brand)]">
          <Store className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">{orderBranch.name}</span>
          <span className="block text-[13px] text-[var(--color-muted-ink)]">{[orderBranch.address, orderBranch.city].filter(Boolean).join(", ")}</span>
        </span>
      </div>
    ) : null);
  const addressSection = orderTypeState !== "pickup" || Boolean(branchCard);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (closedLabel) return; // the kitchen is closed (createOrder refuses it too)
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();

    const payload = {
      orderType: orderTypeState,
      fullName: value("fullName"),
      phone,
      email: accountEmail ?? value("email"),
      ...(chosenAddress
        ? {
            addressLine1: chosenAddress.addressLine1,
            addressLine2: chosenAddress.addressLine2 ?? "",
            area: chosenAddress.area ?? "",
            city: chosenAddress.city ?? "",
            postalCode: chosenAddress.postalCode ?? "",
            ...(chosenAddress.latitude && chosenAddress.longitude
              ? { latitude: chosenAddress.latitude, longitude: chosenAddress.longitude }
              : {}),
          }
        : locationLocked
          ? {
              addressLine1: newAddress.addressLine1,
              addressLine2: newAddress.addressLine2,
              area: destination!.area,
              city: destination!.city,
              postalCode: destination!.postalCode,
              ...(destination!.latitude != null && destination!.longitude != null
                ? { latitude: destination!.latitude, longitude: destination!.longitude }
                : {}),
            }
          : {
              addressLine1: newAddress.addressLine1,
              addressLine2: newAddress.addressLine2,
              area: newAddress.area,
              city: newAddress.city,
              postalCode: newAddress.postalCode,
              ...(pickedPoint ? { latitude: pickedPoint.latitude, longitude: pickedPoint.longitude } : {}),
            }),
      deliveryZoneId: value("deliveryZoneId"),
      tableNumber: seatedTable ?? value("tableNumber"),
      guests: value("guests") ? Number(value("guests")) : undefined,
      arrivalAt: orderTypeState === "dine_in" && !seatedTable && !atTableNow ? value("arrivalAt") : "",
      paymentMethod,
      couponCode: couponCode ?? "",
      tipAmount: tip,
      notes: value("notes"),
      saveAddressAs:
        isSignedIn && orderTypeState === "delivery" && !chosenAddress && saveForLater ? saveLabel.trim() || "Home" : "",
      idempotencyKey,
      // the amount this page shows; the order transaction refuses a different total (PRICE_CHANGED) instead of charging it
      expectedTotal: totalDue,
    };

    const nextErrors: Record<string, string> = {};
    if (payload.fullName.length < 2) nextErrors.fullName = "Please enter your name.";
    if (!payload.phone) nextErrors.phone = "Please enter your mobile number.";
    else if (!isValidPhoneNumber(payload.phone)) nextErrors.phone = "That mobile number does not look right for the selected country.";
    // WhatsApp checkout: email is optional (the WhatsApp message carries the customer's number)
    if (!payload.email) {
      if (!whatsappMode) nextErrors.email = "Please enter your email.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) nextErrors.email = "That email looks incomplete.";
    if (orderTypeState === "delivery") {
      if (!payload.addressLine1) nextErrors.addressLine1 = locationLocked ? "Add your house / flat number and street." : "Where should we deliver?";
      // the city decides which branch can deliver (the order re-checks it): ask before sending
      if (!locationLocked && !payload.city.trim()) nextErrors.city = "Please add the city.";
      if (!locationLocked && !payload.area) {
        nextErrors.area = chosenAddress
          ? "This saved address has no area. Edit it in your profile or use a new address."
          : "Please add your area so we can match a delivery zone.";
      }
      if (branchLocked) {
        // the branch is fixed; whether it delivers to this address is the order's own zone check
      } else if (activeLocations.length > 1 && payload.city && rankedBranches.length === 0) {
        nextErrors.city = `We don't have a branch in ${payload.city} yet.`;
      } else if (activeLocations.length > 1 && !selectedLocationId) {
        nextErrors.city = "Please choose a branch for delivery.";
      }
    }
    if (orderTypeState === "dine_in") {
      if (atTableNow && !payload.tableNumber) nextErrors.tableNumber = "Enter the number on your table.";
      if (!payload.tableNumber) {
        // ordering ahead: the same two things createOrder requires
        if (!payload.guests) nextErrors.guests = "How many guests are coming?";
        if (!payload.arrivalAt) nextErrors.arrivalAt = arrivalSlots.length ? "Choose when you'll arrive." : "No arrival times are left today.";
      }
    }
    if (tip && !/^\d+(\.\d{1,2})?$/.test(tip)) nextErrors.tip = "Enter a tip like 150 or 150.50";
    if (!isSignedIn && phoneTakenMessage) nextErrors.phone = phoneTakenMessage;
    if (!isSignedIn && emailTakenMessage) nextErrors.email = emailTakenMessage;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast.error("Please check the highlighted fields.");
      return;
    }

    // Pickup / dine-in without a known location: nothing has checked the branch against where the customer is,
    // so they confirm where they will collect or eat before anything is placed (seated at a table needs no check).
    if ((orderTypeState === "pickup" || (orderTypeState === "dine_in" && !payload.tableNumber)) && !chosenCity && orderBranch) {
      const where = [orderBranch.name, orderBranch.city].filter(Boolean).join(", ");
      // the city typed in the address step (e.g. while delivery was selected) says where the customer is
      const typedCity = (chosenAddress?.city || newAddress.city || "").trim();
      const elsewhere = typedCity && orderBranch.city && !sameCity(typedCity, orderBranch.city)
        ? `You entered ${typedCity} as your city, but this branch is in ${orderBranch.city}. `
        : "";
      const ok = await confirm({
        title: orderTypeState === "pickup" ? `Pick up from ${where}?` : `Dine in at ${where}?`,
        description:
          elsewhere +
          (orderTypeState === "pickup" ? "You'll collect this order at " : "You'll eat at ") +
          [orderBranch.address, orderBranch.city].filter(Boolean).join(", ") +
          ". Please make sure you can get there.",
        confirmLabel: orderTypeState === "pickup" ? "Yes, I'll pick it up" : "Yes, place my order",
        cancelLabel: "Go back",
      });
      if (!ok) return;
    }

    // Guest, not yet verified for this exact phone+email: open the OTP modal instead of submitting.
    // The payload is kept so the modal's onDone finishes this same submission automatically.
    const verifiedForThis = guestVerifiedFor && guestVerifiedFor.phone === payload.phone && guestVerifiedFor.email === payload.email;
    // (WhatsApp checkout has no OTP step: the customer's own WhatsApp message is the proof of their number)
    if (!isSignedIn && !verifiedForThis && !whatsappMode) {
      pendingGuestPayload.current = payload;
      setSendingGuestCode(true);
      void sendGuestVerificationCodeAction(restaurantSlug, { fullName: payload.fullName, phone: payload.phone, email: payload.email }).then(
        (result) => {
          setSendingGuestCode(false);
          if (!result.success) {
            toast.error(result.error.message);
            return;
          }
          if (result.data.verified) {
            // already verified for this phone+email: no code was sent, so skip the modal and place the order
            setGuestVerifiedFor({ phone: String(payload.phone), email: String(payload.email) });
            submitOrder(payload);
            return;
          }
          setGuestModalOpen(true);
        },
      );
      return;
    }

    submitOrder(payload);
  }

  function submitOrder(payload: Record<string, unknown>) {
    if (submitting.current) return;
    submitting.current = true;
    startTransition(async () => {
      try {
        const result = await placeOrderAction(restaurantSlug, payload);
        if (!result.success) {
          submitting.current = false;
          if (result.error.code === "EMAIL_NOT_VERIFIED") {
            setNeedsVerification(true);
            return;
          }
          if (result.error.code === "PRICE_CHANGED") {
            setRepriceNonce((nonce) => nonce + 1); // show the new totals
            toast.error(result.error.message, { description: "Nothing has been charged." });
            return;
          }
          if (result.error.code === "SIGN_IN_REQUIRED") {
            // the session ended mid-checkout: sign in again and come straight back here
            toast.error(result.error.message, { description: "Your cart is kept." });
            router.push(signInHref(`/checkout`));
            return;
          }
          toast.error(result.error.message, { description: "Nothing has been charged." });
          return;
        }
        // The order is committed in the database either way from here — the browser-held tray (already
        // written to the real cart at the start of checkout) has done its job.
        clearLocalCart();

        // WhatsApp checkout: the order page opens WhatsApp with the order typed in (`?wa=1`) and keeps a
        // "Send on WhatsApp" button in case the app did not open
        if (result.data.whatsapp) {
          setLeaving("Opening WhatsApp…");
          router.push(`/order/${result.data.orderNumber}?wa=1`);
          return;
        }
        // stays locked while we navigate away — either to the order page, or (an online payment)
        // on to the gateway's own hosted page first
        if (result.data.payment) {
          setLeaving("Redirecting to payment…");
          if (result.data.payment.kind === "redirect") {
            window.location.href = result.data.payment.redirectUrl; // Stripe Checkout: plain GET
          } else {
            submitWalletForm(result.data.payment.formAction, result.data.payment.formFields); // JazzCash: needs a real POST
          }
          return;
        }
        setLeaving("Opening your order…");
        router.push(`/order/${result.data.orderNumber}`);
      } catch {
        submitting.current = false;
        toast.error("We could not confirm your order.", {
          description: "Check your connection, then try again. Trying again will not place a second order.",
        });
      }
    });
  }

  /** The guest OTP modal: verified (as a guest, or as a freshly-registered account either way) → finish the kept submission. */
  function handleGuestVerified(_registered: boolean) {
    const payload = pendingGuestPayload.current;
    setGuestModalOpen(false);
    if (!payload) return;
    setGuestVerifiedFor({ phone: String(payload.phone), email: String(payload.email) });
    submitOrder(payload);
  }

  if (needsVerification) {
    return (
      <section className={cn(card, "max-w-md")} aria-labelledby="verify-title">
        <h2 id="verify-title" className={sectionTitle}>
          Verify your email to continue
        </h2>
        <p className="mb-5 mt-2 text-sm text-[var(--color-muted-ink)]">
          We sent a 6-digit code to your email. Enter it below, then place your order.
        </p>
        <VerifyEmailForm restaurantSlug={restaurantSlug} onVerified={() => setNeedsVerification(false)} />
      </section>
    );
  }

  const orderTypeNames = orderTypeOptions.map((type) => ORDER_TYPE_COPY[type].title.toLowerCase());
  const orderTypeSubtitle =
    orderTypeNames.length > 1
      ? `Choose between ${orderTypeNames.slice(0, -1).join(", ")} or ${orderTypeNames[orderTypeNames.length - 1]}`
      : "Available for this order";
  const showBranchPicker = !branch && activeLocations.length > 1 && Boolean(customerCity.trim());
  const selectedBranch = rankedBranches.find((location) => location.id === selectedLocationId) ?? null;
  const tipPill =
    "tabular h-11 min-w-[5.5rem] rounded-[var(--radius-brand)] border px-4 text-sm transition-[background-color,border-color,color,transform] duration-200 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)] motion-reduce:transition-none motion-reduce:active:scale-100";
  const tipOn = "border-[var(--color-brand)] bg-[var(--color-brand)] font-semibold text-[var(--color-brand-foreground)]";
  const tipOff = "border-[var(--color-hairline)] bg-[var(--color-surface)] font-medium hover:border-[color-mix(in_srgb,var(--color-brand)_45%,var(--color-hairline))]";
  // guests can order without an account; a returning customer signs in and comes straight back here
  const signInPrompt = isSignedIn ? null : (
    <p className="text-center text-[13px] text-[var(--color-muted-ink)]">
      Already have an account?{" "}
      <Link
        href={signInHref(`/checkout`)}
        className="rounded-sm font-semibold text-[var(--color-brand)] underline decoration-1 underline-offset-4 transition-[text-decoration-thickness] hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)]"
      >
        Sign in
      </Link>
    </p>
  );
  const itemCount = items.reduce((count, item) => count + item.quantity, 0);
  // `withTotal`: the phones' sticky bar, where the summary's total block is off-screen. Next to the total
  // block (desktop) the button does not repeat the amount.
  const placeOrderContent = (withTotal: boolean) => closedLabel ? (
    // closed: just the reason (no total or arrow on a button that cannot be pressed)
    <span className="flex w-full items-center justify-center gap-2.5">
      <Clock className="size-[18px]" aria-hidden />
      {closedLabel}
    </span>
  ) : (
    <>
      <span className="flex items-center gap-2.5">
        {pending || sendingGuestCode || leaving ? (
          <Loader2 className="size-[18px] animate-spin" aria-hidden />
        ) : whatsappMode ? (
          <MessageCircle className="size-[18px] text-[var(--color-brand-foreground)]" aria-hidden />
        ) : (
          <Lock className="size-[18px] text-[var(--color-brand-foreground)]" aria-hidden />
        )}
        {leaving ?? (whatsappMode
          ? pending ? "Saving your order" : "Send order on WhatsApp"
          : pending ? "Placing your order" : sendingGuestCode ? "Sending code…" : "Place order")}
      </span>
      <span className="tabular flex items-center gap-2">
        {withTotal ? money(totalDue) : null}
        <ArrowRight
          className="size-[18px] text-[var(--color-brand-foreground)] transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none"
          aria-hidden
        />
      </span>
    </>
  );

  return (
    <>
    <form
      onSubmit={handleSubmit}
      noValidate
      className={cn(
        "grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:gap-10 lg:pb-0 xl:gap-12",
        // clears the phones' sticky Place order bar (a line taller for guests: the sign-in prompt)
        isSignedIn ? "pb-28" : "pb-36",
      )}
    >
      <div className="space-y-6">
        <section className={card}>
          <StepHeader index={1} title="How would you like your order?" subtitle={orderTypeSubtitle} />
          <fieldset className="mt-6">
            <legend className="sr-only">Order type</legend>
            <div className={cn("grid gap-3", orderTypeOptions.length > 2 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
              {orderTypeOptions.map((type) => {
                const on = orderTypeState === type;
                const { title, text, icon: Icon } = ORDER_TYPE_COPY[type];
                return (
                  <label
                    key={type}
                    className={cn(
                      choice,
                      // three options share the row: stack icon over text so the copy keeps its width
                      orderTypeOptions.length > 2 ? "items-center gap-4 px-4 py-4 sm:flex-col sm:items-start sm:gap-3 sm:p-5" : "items-center gap-4 px-4 py-4 sm:px-5 sm:py-5",
                      on ? choiceOn : choiceOff,
                    )}
                  >
                    <input
                      type="radio"
                      name="orderType"
                      value={type}
                      checked={on}
                      onChange={() => {
                        setOrderTypeState(type);
                        // the tray's order type drives the header's branch bar ("Pick up at…" / "Serving from…") and
                        // everything else that reads it, so it must follow the choice made here
                        setCartOrderType(type);
                      }}
                      className="sr-only"
                    />
                    <span
                      aria-hidden
                      className={cn(
                        "grid size-11 shrink-0 place-items-center rounded-[var(--radius-brand)] transition-colors duration-200 motion-reduce:transition-none",
                        on ? onIcon : "bg-[var(--brand-tint)] text-[var(--color-brand)]",
                      )}
                    >
                      <Icon className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">{title}</span>
                      <span className={cn("block text-[13px]", on ? onText : "text-[var(--color-muted-ink)]")}>{text}</span>
                    </span>
                    <span
                      aria-hidden
                      className={cn(
                        "grid size-6 shrink-0 place-items-center rounded-full border-[1.5px]",
                        orderTypeOptions.length > 2 && "sm:absolute sm:right-4 sm:top-4",
                        on ? "border-[var(--color-brand-accent)] bg-[var(--color-brand-accent)] text-[var(--color-brand-accent-foreground)]" : "border-[var(--rule-strong)] bg-[var(--color-surface)]",
                      )}
                    >
                      {on ? <Check className="size-3.5" strokeWidth={3} /> : null}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </section>

        <section className={card}>
          <StepHeader
            index={2}
            title="Your details"
            subtitle={orderTypeState === "delivery" ? "We'll use this information to deliver your order." : "We'll use this information to keep you updated about your order."}
          />
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fullName">
                Full name <span aria-hidden className="text-[var(--color-danger)]">*</span>
              </Label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--color-muted-ink)]" aria-hidden />
                <Input
                  id="fullName"
                  name="fullName"
                  defaultValue={customerDefaults?.fullName ?? ""}
                  placeholder="Enter your full name"
                  autoComplete="name"
                  aria-invalid={Boolean(errors.fullName)}
                  required
                  className={cn(field, "pl-10")}
                />
              </div>
              <FieldError>{errors.fullName}</FieldError>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="phone">
                Phone number{" "}
                {savedPhone ? (
                  <span className="font-normal text-[var(--color-muted-ink)]">· from your account</span>
                ) : (
                  <span aria-hidden className="text-[var(--color-danger)]">*</span>
                )}
              </Label>
              <PhoneInput
                id="phone"
                value={phone}
                onChange={setPhone}
                defaultCountry={phoneCountry}
                disabled={Boolean(savedPhone)}
                required={!savedPhone}
                aria-invalid={Boolean(errors.phone || phoneTakenMessage) || undefined}
                aria-describedby="phone-hint"
                className="[&_button]:h-12 [&_input]:h-12"
              />
              <p id="phone-hint" className="text-xs text-[var(--color-muted-ink)]">
                {savedPhone
                  ? "Saved on your account. You can change it from your profile."
                  : "Required. We save it to your account with this order, so next time it is filled in for you."}
              </p>
              <FieldError>{errors.phone || phoneTakenMessage}</FieldError>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="email">
                Email{" "}
                {accountEmail ? (
                  <span className="font-normal text-[var(--color-muted-ink)]">· from your account</span>
                ) : whatsappMode ? (
                  <span className="font-normal text-[var(--color-muted-ink)]">· optional</span>
                ) : (
                  <span aria-hidden className="text-[var(--color-danger)]">*</span>
                )}
              </Label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--color-muted-ink)]" aria-hidden />
                {accountEmail ? (
                  <>
                    <Input
                      id="email"
                      type="email"
                      value={accountEmail}
                      readOnly
                      aria-readonly
                      aria-describedby="email-hint"
                      className={cn(field, readOnlyField, "pl-10")}
                    />
                  </>
                ) : (
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    value={guestEmail}
                    onChange={(event) => setGuestEmail(event.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    aria-invalid={Boolean(errors.email || emailTakenMessage)}
                    className={cn(field, "pl-10")}
                  />
                )}
              </div>
              {accountEmail ? (
                <p id="email-hint" className="text-xs text-[var(--color-muted-ink)]">
                  Your order updates and receipt go to this address.
                </p>
              ) : null}
              <FieldError>{errors.email || emailTakenMessage}</FieldError>
            </div>
          </div>
        </section>

        {orderTypeState === "delivery" ? (
          <section className={card}>
            <StepHeader index={3} title="Delivery address" subtitle="Where should we deliver your order?" />
            {locationLocked ? (
              <div className="mt-6 flex items-start gap-4 rounded-[var(--radius-card)] border border-[var(--color-hairline)] bg-[var(--tint)] p-4 sm:p-5">
                <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--color-brand)] text-[var(--color-brand-foreground)]">
                  <MapPin className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="label-caps font-semibold text-[var(--color-brand)]">Delivering to</p>
                  <p className="mt-1 break-words text-base font-semibold leading-snug">{destination!.label}</p>
                  {(() => {
                    const lines = chosenAddress
                      ? [chosenAddress.addressLine1, chosenAddress.addressLine2].filter(Boolean).join(", ")
                      : [destination!.area, destination!.city].filter(Boolean).join(", ");
                    return lines ? <p className="mt-0.5 text-[14px] leading-snug text-[var(--color-muted-ink)]">{lines}</p> : null;
                  })()}
                </div>
                <button
                  type="button"
                  onClick={branching.openLocation}
                  className="shrink-0 rounded-[var(--radius-brand)] border border-[var(--color-hairline)] bg-[var(--color-surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--color-brand)] transition-colors duration-200 hover:border-[var(--color-brand)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)] motion-reduce:transition-none"
                >
                  Change<span className="sr-only"> delivery address</span>
                </button>
              </div>
            ) : null}
            {savedAddresses.length && !locationLocked ? (
              <div role="radiogroup" aria-label="Delivery address" className="mt-6 grid gap-3 sm:grid-cols-2">
                {[
                  ...savedAddresses.map((address) => ({
                    id: address.id,
                    title: address.label,
                    lines: [address.addressLine1, address.addressLine2, address.area, address.city].filter(Boolean).join(", "),
                  })),
                  { id: "new", title: "Use a new address", lines: "Enter a different address for this order" },
                ].map((option) => {
                  const on = addressChoice === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setAddressChoice(option.id)}
                      className={cn(
                        choice,
                        "items-start gap-3 px-4 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand)] active:scale-[0.99] motion-reduce:active:scale-100",
                        on ? choiceOn : choiceOff,
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "grid size-9 shrink-0 place-items-center rounded-[var(--radius-brand)]",
                          on ? onIcon : "bg-[var(--brand-tint)] text-[var(--color-brand)]",
                        )}
                      >
                        {option.id === "new" ? <Plus className="size-4" /> : <MapPin className="size-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{option.title}</span>
                        <span className={cn("mt-0.5 block text-[13px] leading-snug", on ? onText : "text-[var(--color-muted-ink)]")}>{option.lines}</span>
                      </span>
                      <RadioDot on={on} />
                    </button>
                  );
                })}
              </div>
            ) : null}
            {chosenAddress && (errors.addressLine1 || errors.area || (!showBranchPicker && errors.city)) ? (
              <div className="mt-3">
                <FieldError>{errors.area ?? errors.addressLine1 ?? errors.city}</FieldError>
              </div>
            ) : null}
            {chosenAddress || locationLocked ? null : (
              <div className="mt-6">
                <LocationPicker apiKey={googleMapsApiKey} country={phoneCountry} onResolve={handlePickedLocation} />
              </div>
            )}

            <div className="mt-6 grid gap-5 sm:grid-cols-2 empty:hidden">
              {chosenAddress ? null : (
                <>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="addressLine1">
                      {locationLocked ? "House / flat no. and street" : "Street address"}{" "}
                      <span aria-hidden className="text-[var(--color-danger)]">*</span>
                    </Label>
                    <Input
                      id="addressLine1"
                      autoComplete="address-line1"
                      placeholder="House number, street name, area"
                      aria-invalid={Boolean(errors.addressLine1)}
                      value={newAddress.addressLine1}
                      onChange={(event) => setNewAddress((current) => ({ ...current, addressLine1: event.target.value }))}
                      className={field}
                    />
                    <FieldError>{errors.addressLine1}</FieldError>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="addressLine2">
                      {locationLocked ? "Floor, landmark, directions for the rider (optional)" : "Apartment, floor, landmark (optional)"}
                    </Label>
                    <Input
                      id="addressLine2"
                      autoComplete="address-line2"
                      placeholder={locationLocked ? "e.g. Building name, near mosque, etc." : "e.g. Flat 4, 2nd floor, near the park"}
                      value={newAddress.addressLine2}
                      onChange={(event) => setNewAddress((current) => ({ ...current, addressLine2: event.target.value }))}
                      className={field}
                    />
                  </div>
                </>
              )}
              {chosenAddress || locationLocked ? null : (
                <div className="grid gap-5 sm:col-span-2 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="area">
                      Area <span aria-hidden className="text-[var(--color-danger)]">*</span>
                    </Label>
                    <Input
                      id="area"
                      autoComplete="address-level3"
                      placeholder="Enter your area"
                      aria-invalid={Boolean(errors.area)}
                      value={newAddress.area}
                      onChange={(event) => setNewAddress((current) => ({ ...current, area: event.target.value }))}
                      className={field}
                    />
                    <FieldError>{errors.area}</FieldError>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="city">
                      City <span aria-hidden className="text-[var(--color-danger)]">*</span>
                    </Label>
                    <Input
                      id="city"
                      autoComplete="address-level2"
                      placeholder="Enter your city"
                      aria-invalid={!showBranchPicker && Boolean(errors.city)}
                      value={newAddress.city}
                      onChange={(event) => setNewAddress((current) => ({ ...current, city: event.target.value }))}
                      className={field}
                    />
                    {/* with the branch picker visible, branch/city errors are shown under it instead */}
                    {showBranchPicker ? null : <FieldError>{errors.city}</FieldError>}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="postalCode">Postal code (optional)</Label>
                    <Input
                      id="postalCode"
                      autoComplete="postal-code"
                      placeholder="e.g. 54000"
                      value={newAddress.postalCode}
                      onChange={(event) => setNewAddress((current) => ({ ...current, postalCode: event.target.value }))}
                      className={field}
                    />
                  </div>
                </div>
              )}
              {/* a new (not saved) address, locked or typed: offer to keep it */}
              {!chosenAddress && isSignedIn ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:col-span-2">
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                    <input
                      type="checkbox"
                      checked={saveForLater}
                      onChange={(event) => setSaveForLater(event.target.checked)}
                      className="size-4 accent-[var(--color-brand)]"
                    />
                    Save this address for next time
                  </label>
                  {saveForLater ? (
                    <Input
                      aria-label="Name for this address"
                      value={saveLabel}
                      maxLength={40}
                      onChange={(event) => setSaveLabel(event.target.value)}
                      placeholder="Home, Work…"
                      className="h-10 w-36 rounded-[var(--radius-brand)] bg-[var(--color-surface)]"
                    />
                  ) : null}
                </div>
              ) : null}
            </div>

            {branch ? (
              <div className="mt-6 space-y-2">
                <p className="text-sm font-medium">Branch</p>
                {lockedBranchCard}
              </div>
            ) : showBranchPicker ? (
              <div className="mt-6 space-y-2">
                <Label htmlFor="branch">Branch</Label>
                {rankedBranches.length === 0 ? (
                  <p className="rounded-[var(--radius-brand)] bg-[color-mix(in_srgb,var(--color-warning)_12%,transparent)] p-3 text-sm text-[color-mix(in_srgb,var(--color-warning)_70%,var(--color-ink))]">
                    We don&apos;t have a branch in {customerCity} yet.
                  </p>
                ) : (
                  <>
                    <div className="relative">
                      <Store className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-[var(--color-brand)]" aria-hidden />
                      <select
                        id="branch"
                        value={selectedLocationId ?? ""}
                        onChange={(event) => setSelectedLocationId(event.target.value)}
                        aria-describedby={selectedBranch ? "branch-hint" : undefined}
                        aria-invalid={Boolean(errors.city)}
                        className={cn(inputStyles, field, "cursor-pointer appearance-none pl-11 pr-10 font-medium")}
                      >
                        {rankedBranches.map((location) => (
                          <option key={location.id} value={location.id}>
                            {location.name}
                            {location.distanceKm !== null ? ` · ${location.distanceKm.toFixed(1)} km away` : ""}
                            {location.id === recommendedId ? " · Recommended" : ""}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--color-muted-ink)]" aria-hidden />
                    </div>
                    {selectedBranch ? (
                      <p id="branch-hint" className="text-xs text-[var(--color-muted-ink)]">
                        {[selectedBranch.addressLine1, selectedBranch.area].filter(Boolean).join(", ") || "Prepares and delivers this order"}
                      </p>
                    ) : null}
                  </>
                )}
                <FieldError>{errors.city}</FieldError>
              </div>
            ) : null}
          </section>
        ) : null}

        {orderTypeState === "pickup" && branchCard ? (
          <section className={card}>
            <StepHeader index={3} title="Pickup branch" subtitle="Where you'll collect your order." />
            <div className="mt-6">{branchCard}</div>
          </section>
        ) : null}

        {orderTypeState === "dine_in" ? (
          <section className={card}>
            {/* seated by the table's QR code, or ordering ahead (branch + arrival + party size; staff seat them) */}
            <StepHeader
              index={3}
              title={seatedTable ? "Your table" : "Your visit"}
              subtitle={seatedTable ? "We'll bring your order to your table." : "Order now and we'll have it ready when you arrive."}
            />
            <div className="mt-6 space-y-5">
              {branchCard}
              {seatedTable ? (
                <p className="flex items-center gap-3 rounded-[var(--radius-card)] bg-[var(--brand-tint)] px-4 py-3.5 text-[15px] font-semibold">
                  <UtensilsCrossed className="size-[18px] text-[var(--color-brand)]" aria-hidden />
                  Table {seatedTable}
                </p>
              ) : null}
              <div className="grid gap-5 sm:grid-cols-2">
                {seatedTable ? null : atTableNow ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="tableNumber">Table number</Label>
                    <Input id="tableNumber" name="tableNumber" placeholder="12" autoFocus aria-invalid={Boolean(errors.tableNumber)} className={field} />
                    <FieldError>{errors.tableNumber}</FieldError>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label htmlFor="arrivalAt">Arriving at</Label>
                    <Select id="arrivalAt" name="arrivalAt" defaultValue={arrivalSlots[0]?.value ?? ""} aria-invalid={Boolean(errors.arrivalAt)} className={field} disabled={!arrivalSlots.length}>
                      {arrivalSlots.length ? (
                        arrivalSlots.map((slot) => (
                          <option key={slot.value} value={slot.value}>
                            {slot.label}
                          </option>
                        ))
                      ) : (
                        <option value="">No times left today</option>
                      )}
                    </Select>
                    <FieldError>{errors.arrivalAt}</FieldError>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="guests">Guests{seatedTable || atTableNow ? " (optional)" : ""}</Label>
                  <Input id="guests" name="guests" type="number" inputMode="numeric" min={1} max={60} defaultValue={2} aria-invalid={Boolean(errors.guests)} className={field} />
                  <FieldError>{errors.guests}</FieldError>
                </div>
              </div>
              {seatedTable ? null : (
                <button
                  type="button"
                  onClick={() => setAtTableNow((value) => !value)}
                  className="text-[13px] font-medium text-[var(--color-muted-ink)] underline underline-offset-4 hover:text-[var(--color-ink)]"
                >
                  {atTableNow ? "I'm not at the restaurant yet" : "Already at your table? Enter its number"}
                </button>
              )}
            </div>
          </section>
        ) : null}

        <section className={card}>
          <StepHeader index={addressSection ? 4 : 3} title="Payment" subtitle="Choose your preferred payment method." />
          <fieldset className="mt-6">
            <legend className="sr-only">Payment method</legend>
            <div className="grid gap-3">
              {availablePaymentMethods.map((method) => {
                const on = paymentMethod === method;
                const { text, icon: Icon } = PAYMENT_COPY[method];
                return (
                  <label key={method} className={cn(choice, "items-center gap-4 px-4 py-3.5", on ? choiceOn : choiceOff)}>
                    <input
                      type="radio"
                      name="paymentMethod"
                      value={method}
                      checked={on}
                      onChange={() => setPaymentMethod(method)}
                      className="sr-only"
                    />
                    <span
                      aria-hidden
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-[var(--radius-brand)] transition-colors duration-200 motion-reduce:transition-none",
                        on ? onIcon : "bg-[var(--brand-tint)] text-[var(--color-brand)]",
                      )}
                    >
                      <Icon className="size-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">{PAYMENT_METHOD_LABELS[method]}</span>
                      <span className={cn("block text-[13px]", on ? onText : "text-[var(--color-muted-ink)]")}>
                        {method === "cash" && orderTypeState === "pickup" ? "Pay when you collect your order" : text}
                      </span>
                    </span>
                    <RadioDot on={on} />
                  </label>
                );
              })}
            </div>
          </fieldset>

          <p className="mt-4 flex items-start gap-3 rounded-[var(--radius-card)] bg-[var(--steel-2)] p-3.5 text-[13px] leading-relaxed">
            <ShieldCheck className="mt-0.5 size-[18px] shrink-0 text-[var(--color-brand)]" aria-hidden />
            <span>
              {onlinePayment
                ? "You complete the payment on the restaurant's payment provider's secure page right after placing the order. We never store card details."
                : paymentMethod === "bank_transfer"
                  ? "Nothing is charged on this page. We never store card or bank details."
                  : `Nothing is charged now. You pay ${
                      orderTypeState === "delivery" ? "when your order arrives" : orderTypeState === "pickup" ? "when you collect your order" : "at the restaurant"
                    }.`}
            </span>
          </p>
        </section>

        <section className={card} aria-labelledby="tip-title">
          <StepHeader
            id="tip-title"
            index={(addressSection ? 4 : 3) + 1}
            title={orderTypeState === "delivery" ? "Tip for the delivery partner" : "Tip the kitchen"}
            subtitle="A little extra goes a long way!"
          />
          <div role="group" aria-labelledby="tip-title" className="mt-5 flex flex-wrap gap-2.5">
            {tipOptions.map((value) => {
              const on = !customTip && ((value === 0 && !tip) || tip === String(value));
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setCustomTip(false);
                    setTip(value === 0 ? "" : String(value));
                  }}
                  className={cn(tipPill, on ? tipOn : tipOff)}
                >
                  {value === 0 ? "No tip" : money(String(value))}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={customTip}
              aria-controls={customTip ? "tip" : undefined}
              onClick={() => {
                setCustomTip(true);
                setTip("");
                requestAnimationFrame(() => customTipInput.current?.focus());
              }}
              className={cn(tipPill, customTip ? tipOn : tipOff)}
            >
              Custom amount
            </button>
          </div>
          {customTip ? (
            <div className="mt-4 max-w-xs space-y-1.5">
              <Label htmlFor="tip">Custom tip ({currencySymbol})</Label>
              <Input
                ref={customTipInput}
                id="tip"
                name="tip"
                inputMode="decimal"
                placeholder="e.g. 150"
                value={tip}
                onChange={(event) => setTip(event.target.value.replace(/[^\d.]/g, ""))}
                aria-invalid={Boolean(errors.tip)}
                className={field}
              />
            </div>
          ) : null}
          <div className="mt-2">
            <FieldError>{errors.tip}</FieldError>
          </div>
        </section>

        <section className={card}>
          <StepHeader id="notes-title" index={(addressSection ? 4 : 3) + 2} title="Order notes (optional)" subtitle="Add special instructions for your order." />
          <Textarea
            id="notes"
            name="notes"
            rows={4}
            maxLength={500}
            aria-labelledby="notes-title"
            placeholder="e.g. Extra spicy, no onions, deliver after 6 PM..."
            className="mt-4 min-h-32 rounded-[var(--radius-brand)] bg-[var(--color-surface)]"
          />
        </section>
      </div>

      <aside className="lg:sticky lg:top-[calc(var(--header-h,4.5rem)+1.5rem)] lg:self-start">
        {/* A sticky card taller than the space under the header keeps its bottom off-screen until the page
            ends, so on desktop it is capped to that space (1.5rem gap top and bottom) and its body scrolls. */}
        <section
          aria-labelledby="summary-title"
          className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] lg:flex lg:max-h-[calc(100dvh-var(--header-h,4.5rem)-3rem)] lg:flex-col"
        >
          <div className="relative shrink-0 bg-[var(--color-brand)] px-5 pb-4 pt-4 text-[var(--color-brand-foreground)] sm:px-6">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="summary-title" className={sectionTitle}>
                Order summary
              </h2>
              <span className="tabular shrink-0 text-[13px] text-[color-mix(in_srgb,var(--color-brand-foreground)_75%,transparent)]">
                {itemCount} item{itemCount === 1 ? "" : "s"}
              </span>
            </div>
            <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-[var(--color-brand-accent)]" />
          </div>

          {/* when capped, the item list shrinks first (it scrolls itself) so totals and Place order stay in view;
              the body only scrolls as a last resort on very short windows */}
          <div className="px-5 pb-5 pt-4 sm:px-6 lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:overscroll-contain lg:[&>*:not(ul)]:shrink-0">
            {/* capped at every width: 10+ dishes scroll inside the card instead of pushing the totals and
                Place order below the fold (desktop also shrinks it further with the window) */}
            <ul
              aria-label="Items in your order"
              tabIndex={items.length > 4 ? 0 : undefined}
              className="-mx-1 max-h-[17.5rem] divide-y divide-[var(--color-hairline)] overflow-y-auto overscroll-contain px-1 focus-visible:outline-2 focus-visible:outline-[var(--color-brand)] lg:max-h-[min(34vh,17.5rem)] lg:min-h-[3.5rem]"
            >
              {items.map((item, index) => (
                <li key={index} className="flex items-center gap-3 py-2.5 first:pt-1 last:pb-1">
                  <div className="relative size-11 shrink-0 overflow-hidden rounded-[var(--radius-brand)] bg-[var(--brand-tint)]">
                    {item.imageUrl ? (
                      <Image src={item.imageUrl} alt="" fill sizes="44px" className="object-cover" />
                    ) : (
                      <span className="grid size-full place-items-center text-[var(--color-brand)]">
                        <UtensilsCrossed className="size-4" aria-hidden />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[14px] font-semibold leading-snug">{item.name}</p>
                    <p className="tabular truncate text-[13px] leading-snug text-[var(--color-muted-ink)]">
                      {[`Qty ${item.quantity}`, item.variantName, ...item.addonNames].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <p className="tabular shrink-0 whitespace-nowrap text-[14px] font-medium">{money(item.lineTotal)}</p>
                </li>
              ))}
            </ul>

            <dl className="tabular mt-3 space-y-2 border-t border-[var(--color-hairline)] pt-4 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-[var(--color-muted-ink)]">Subtotal</dt>
                <dd>{money(pricing.subtotal)}</dd>
              </div>
              {Number(pricing.discount) > 0 ? (
                <div className="flex justify-between gap-4 text-[var(--color-success)]">
                  <dt>Discount{couponCode ? ` (${couponCode})` : ""}</dt>
                  <dd>-{money(pricing.discount)}</dd>
                </div>
              ) : null}
              {orderTypeState === "delivery" ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--color-muted-ink)]">Delivery</dt>
                  <dd>{Number(pricing.deliveryFee) === 0 ? "Free" : money(pricing.deliveryFee)}</dd>
                </div>
              ) : null}
              {Number(pricing.serviceFee) > 0 ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--color-muted-ink)]">Service fee</dt>
                  <dd>{money(pricing.serviceFee)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-4">
                <dt className="text-[var(--color-muted-ink)]">
                  {pricing.taxLabel} ({Number(pricing.taxRate)}%)
                  {pricing.taxIncluded ? " (included)" : ""}
                  {repricing ? <Loader2 className="ml-1 inline size-3 animate-spin align-[-2px]" aria-hidden /> : null}
                </dt>
                <dd>{money(pricing.tax)}</dd>
              </div>
              {tip ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-[var(--color-muted-ink)]">Tip</dt>
                  <dd>{tipValid ? money(tip) : "—"}</dd>
                </div>
              ) : null}
              <div className="!mt-4 flex items-center justify-between gap-4 rounded-[var(--radius-card)] bg-[var(--brand-tint)] px-4 py-3">
                <dt className="whitespace-nowrap label-caps font-semibold text-[var(--color-brand)]">Total due</dt>
                <dd aria-live="polite" className="tabular whitespace-nowrap text-[1.25rem] font-semibold leading-none text-[var(--color-brand)] sm:text-[1.4rem]">
                  {money(totalDue)}
                </dd>
              </div>
            </dl>
            {couponCode ? (
              <p className="mt-3">
                <Badge variant="soft">{couponCode} applied</Badge>
              </p>
            ) : null}

            <button type="submit" data-testid="place-order" disabled={pending || sendingGuestCode || Boolean(leaving) || Boolean(closedLabel)} className={cn(ctaButton, "mt-4 hidden lg:flex")}>
              {placeOrderContent(false)}
            </button>
            {signInPrompt ? <div className="mt-3 hidden lg:block">{signInPrompt}</div> : null}
          </div>
        </section>
      </aside>

      {/* phones: the place-order action stays under the thumb with the live total */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--color-hairline)] bg-[color-mix(in_srgb,var(--color-canvas)_94%,transparent)] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl lg:hidden">
        <button type="submit" disabled={pending || sendingGuestCode || Boolean(leaving) || Boolean(closedLabel)} className={ctaButton}>
          {placeOrderContent(true)}
        </button>
        {signInPrompt ? <div className="mt-2">{signInPrompt}</div> : null}
      </div>
    </form>
    {confirmDialog}
    {!isSignedIn ? (
      <GuestVerifyDialog
        restaurantSlug={restaurantSlug}
        open={guestModalOpen}
        onOpenChange={setGuestModalOpen}
        fullName={String(pendingGuestPayload.current?.fullName ?? "")}
        phone={String(pendingGuestPayload.current?.phone ?? "")}
        email={String(pendingGuestPayload.current?.email ?? "")}
        onDone={handleGuestVerified}
      />
    ) : null}
    </>
  );
}
