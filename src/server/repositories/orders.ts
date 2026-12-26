import { dec, sumMoney, toMoney } from "@/shared/money";
import { isOrderTypeEnabled } from "@/shared/ordering";
import { acceptsOrdersAt, parseOpeningHours } from "@/shared/hours";
import { sameCity } from "@/shared/branching";
import { arrivalProblem } from "@/shared/dine-in";
import { effectiveOnlineProvider, entitledPaymentMethods } from "@/shared/feature-access";
import { breakdownForStorage, calculatePricing, estimateReadyAt, PricingError, type ZonePricing } from "@/server/domain/pricing";
import { errors } from "@/server/errors";
import { ACTIVE_ORDER_STATUSES, PAYMENT_METHOD_ORDER_TYPES, WHATSAPP_PAYMENT_METHODS, toOrderSource, type OrderStatus, type OrderType, type PaymentMethod } from "@/shared/contract/enums";
import type { Customer, DeliveryZone, Order, OrderItem, OrderSummary, SalesAnalytics } from "@/shared/contract/models";
import { paginate, type Paginated } from "@/shared/contract/api";
import { randomUUID } from "node:crypto";
import { resolveDeliveryFee, servingZones } from "./deliveries";
import { toCouponPricing } from "./coupons";
import { saveFirstAccountPhone, upsertCustomer } from "./customers";
import { mapOrderableItems, orderableItemsSql } from "./menu";
import { resolveMenuSelection } from "@/server/domain/menu-selection";
import { mapCoupon, mapCustomer, mapDelivery, mapDeliveryZone, mapRestaurant, mapOrder, mapOrderItem, mapOrderItemAddon, mapOrderStatusEvent, mapPayment, branchFilter, num, str, type Row } from "@/server/db/mappers";
import { type DbClient } from "@/server/db/database";
import { getDb } from "@/server/db/registry";
import { type RequestContext } from "@/server/context";

/**
 * Order lifecycle. Order creation is a single privileged transaction:
 * every price, availability flag and coupon rule is re-derived from the
 * database inside this transaction — nothing from the browser is trusted.
 */

export interface CreateOrderLine {
  menuItemId: string;
  variantId: string | null;
  quantity: number;
  addons: { addonId: string; quantity: number }[];
  specialInstructions?: string | null;
}

export interface CreateOrderInput {
  restaurantId: string;
  /** the tray's lines (browser cookie) — only ids and quantities; every price is re-resolved here */
  lines: CreateOrderLine[];
  locationId?: string | null;
  orderType: OrderType;
  customer: { fullName: string; phone: string; email?: string | null; marketingOptIn?: boolean };
  address?: {
    line1: string;
    line2?: string | null;
    area?: string | null;
    city?: string | null;
    postalCode?: string | null;
    notes?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
  deliveryZoneId?: string | null;
  tableNumber?: string | null;
  guests?: number | null;
  /** dine-in ordered ahead: when the guests arrive (checked against the branch's hours here) */
  scheduledFor?: string | null;
  /**
   * The city of the location the customer chose on the storefront (destination cookie), for pickup / dine-in:
   * a branch in another city is refused. Null = no location chosen (checkout had them confirm the branch).
   */
  customerCity?: string | null;
  paymentMethod: PaymentMethod;
  couponCode?: string | null;
  tipAmount?: string | null;
  notes?: string | null;
  specialInstructions?: string | null;
  customerId?: string | null;
  /**
   * The signed-in customer's own row: the order is linked to it directly (no phone lookup). When
   * `saveAccountPhone` is set and the account has no mobile yet, `customer.phone` is stored on it in the
   * same transaction, so it is saved only if the order commits.
   */
  accountCustomerId?: string | null;
  /** the session's epoch claim; the order is refused when the account's `session_epoch` (0046) moved past it */
  sessionEpoch?: number;
  saveAccountPhone?: boolean;
  /** refuse the order (EMAIL_NOT_VERIFIED) unless the account's login email is verified — read in this transaction */
  requireVerifiedEmail?: boolean;
  /**
   * One random key per checkout (0033). A signed-in customer's order that already carries it is returned as is
   * (`replayed`), so a retried or duplicated "Place order" never creates a second order.
   */
  idempotencyKey?: string | null;
  /**
   * The total the customer was shown. The storefront prices the tray from an in-memory snapshot that is rebuilt in the
   * background after an admin edit, so for a moment it can show an old price; this transaction prices from the
   * database. When the two differ the order is refused (rolled back, nothing charged) instead of silently charging a
   * different amount. Omitted = no check (POS, scripts).
   */
  expectedTotal?: string | null;
  /** the clock the order is decided at (opening hours, menu availability windows); tests pin it */
  now?: Date;
  userId?: string | null;
  actor?: string | null;
}

export interface CreateOrderResult {
  order: Order;
  paymentId: string;
  requiresOnlinePayment: boolean;
  /** the customer row the order was linked to (its saved phone/email are the order's) */
  customer: Customer;
  /** true when `idempotencyKey` named an order this customer had already placed: nothing new was written */
  replayed: boolean;
}

/** The index 0033 adds: two concurrent requests with one key — the loser's insert fails on it. */
const IDEMPOTENCY_INDEX = "orders_idempotency_key_uidx";

/**
 * Only what an order is decided from — on the hosted pooler a response's time grows with its size, and
 * the full rows (SEO, social, theme and customer metadata JSON) are dead weight here.
 */
const ORDER_RESTAURANT_COLUMNS = "id, name, slug, status, currency, currency_symbol, locale, timezone, country, features, entitlements, settings, checkout_mode";
const ORDER_CUSTOMER_COLUMNS = "id, restaurant_id, full_name, phone, email, is_email_verified, is_guest, auth_provider, session_epoch, created_at";

/** `($1,$2,…),($n,…)` placeholders for a multi-row insert of `rows` × `width` parameters, starting after `offset`. */
function valuesList(rows: number, width: number, casts: Record<number, string> = {}, offset = 0): string {
  return Array.from(
    { length: rows },
    (_, row) => `(${Array.from({ length: width }, (_, col) => `$${offset + row * width + col + 1}${casts[col] ?? ""}`).join(",")})`,
  ).join(",");
}

/**
 * Places an order in ONE privileged transaction — the only database work in the whole ordering flow
 * (the tray itself lives in a browser cookie, DECISIONS.md §28). Every price, availability flag,
 * delivery zone, coupon rule and the customer's email verification is re-derived from the database
 * inside this transaction; nothing from the browser is trusted but ids and quantities.
 *
 * Five round trips for any order, whatever its size, type or coupon (measured on the hosted pooler,
 * where each is ~0.3 s and the server spends < 5 ms on all of them — see SKILL.md §20):
 *   1. begin + role + request context (one message, `Database.transaction`)
 *   2. ONE read: restaurant, the customer's row (locked), the whole tray's menu, [zones], [coupon + this
 *      phone's usage]
 *   3. insert the order (its triggers assign the number, history, outbox event, live-tracking notify)
 *   4. ONE write: every line, every add-on, the payment, [the delivery], [coupon usage]
 *   5. commit
 * (+1 only on a customer's very first order without a saved mobile, to store it on the account.)
 */
export async function createOrder(input: CreateOrderInput, ctx: RequestContext): Promise<CreateOrderResult> {
  const db = getDb({ restaurantId: input.restaurantId });
  // A customer is identified by customer_id only. `userId` (the database session's app.current_user_id /
  // auth.uid()) is reserved for staff, whose ids live in auth.users: the order triggers write it into
  // order_status_history.changed_by (FK to auth.users), so a customer's id there failed with 23503.
  // input.userId still decides below whether the customer row is a guest.
  const context: RequestContext = {
    ...ctx,
    restaurantId: input.restaurantId,
    userId: null,
    customerId: input.customerId ?? ctx.customerId ?? null,
    actor: input.actor ?? input.customer.fullName,
  };

  if (input.lines.length === 0) throw errors.custom("CART_EMPTY", "Your cart is empty.");

  try {
    return await placeInTransaction(db, input, context);
  } catch (error) {
    // the same checkout submitted twice at once: the other request committed this key first, so this one's
    // insert hit the unique index — run again, and the read now finds that order and returns it
    if ((error as { code?: string; constraint?: string }).code === "23505" && (error as { constraint?: string }).constraint === IDEMPOTENCY_INDEX) {
      return placeInTransaction(db, input, context);
    }
    throw error;
  }
}

async function placeInTransaction(
  db: ReturnType<typeof getDb>,
  input: CreateOrderInput,
  context: RequestContext,
): Promise<CreateOrderResult> {
  return db.write(context, async (tx) => {
    // 1 ─ everything the order is decided from, in one statement ------------------------------------
    const read = await tx.queryOne<Row>(
      `select
         (select row_to_json(r) from (select ${ORDER_RESTAURANT_COLUMNS} from restaurants where id = $1) r) as restaurant,
         (select row_to_json(c) from (select ${ORDER_CUSTOMER_COLUMNS} from customers
                                        where id = $2 and restaurant_id = $1 for update) c) as customer,
         (select coalesce(json_agg(m), '[]') from (${orderableItemsSql("$1", "$3", "$5")}) m) as menu,
         case when $4::boolean then
           (select coalesce(json_agg(zs order by zs.sort_order, zs.name), '[]') from (
              -- each zone with its branch's city: delivery coverage never crosses a city (deliveries.ts#servingZones)
              select z.*, l.city as branch_city, l.latitude as branch_latitude, l.longitude as branch_longitude,
                     l.hours as branch_hours, l.settings as branch_settings
                from delivery_zones z
                join restaurant1s l on l.id = z.location_id and l.is_active
               where z.restaurant_id = $1 and z.is_active and ($5::uuid is null or z.location_id = $5)) zs)
         end as zones,
         -- the branch named by the tray cookie: must be an active branch of THIS restaurant
         case when $5::uuid is not null then
           (select row_to_json(b) from (select id, city, is_active, hours from restaurant1s where id = $5 and restaurant_id = $1) b)
         end as branch,
         -- the kitchen when the tray names none (single-branch restaurants): the same one the checkout page shows
         (select row_to_json(p) from (select id, hours from restaurant1s where restaurant_id = $1 and is_active
                                       order by is_primary desc, sort_order, name limit 1) p) as primary_branch,
         -- branches exist but none is active: no kitchen can take the order (a restaurant with no branches at all is fine)
         exists (select 1 from restaurant1s where restaurant_id = $1) as has_branches,
         case when $6::text is not null then
           (select row_to_json(x) from (
              select c.*, (select count(*) from orders o
                            where o.restaurant_id = c.restaurant_id and o.coupon_id = c.id and o.status <> 'cancelled'
                              and o.customer_phone = coalesce(nullif(trim((select phone from customers where id = $2)), ''), $7)
                          )::int as phone_usage
                from coupons c where c.restaurant_id = $1 and c.code = upper(trim($6))) x)
         end as coupon,
         -- this checkout already produced an order (a retry / double submit): it is returned, not
         -- repeated. Excludes an order whose payment definitively failed (0039) — nothing was charged,
         -- so a resubmit (e.g. switching payment method after a declined card) must re-price and
         -- re-create, not replay the failed attempt's stale payment method/tax.
         case when $8::uuid is not null and $2::uuid is not null then
           (select id from orders
             where restaurant_id = $1 and customer_id = $2 and idempotency_key = $8::uuid and payment_status <> 'failed')
         end as replay_order_id`,
      [
        input.restaurantId,
        input.accountCustomerId ?? null,
        [...new Set(input.lines.map((line) => line.menuItemId))],
        input.orderType === "delivery",
        input.locationId ?? null,
        input.couponCode || null,
        input.customer.phone,
        input.idempotencyKey ?? null,
      ],
    );

    // restaurant + configuration (this transaction's own read, never a cached copy)
    const restaurant = read?.restaurant ? mapRestaurant(read.restaurant as Row) : null;
    if (!restaurant) throw errors.notFound("Restaurant");
    // a replay answers with the order as it was placed, before any rule below that may have changed since
    if (read?.replay_order_id && read.customer) {
      const existing = await tx.queryOne<Row>(
        `select o.*, z.name as delivery_zone_name,
                (select p.id from payments p where p.order_id = o.id order by p.created_at desc limit 1) as payment_id
           from orders o left join delivery_zones z on z.id = o.delivery_zone_id
          where o.id = $1`,
        [read.replay_order_id],
      );
      if (existing) {
        const order = mapOrder(existing);
        return {
          order,
          paymentId: existing.payment_id ? str(existing.payment_id) : "",
          requiresOnlinePayment: order.paymentMethod === "card_online" || order.paymentMethod === "wallet",
          customer: mapCustomer(read.customer as Row),
          replayed: true,
        };
      }
    }
    if (restaurant.status !== "active") throw errors.custom("ORDERING_DISABLED", "This restaurant is not accepting orders right now.");
    if (!restaurant.features.onlineOrdering) {
      throw errors.custom("ORDERING_DISABLED", "Online ordering is currently switched off.");
    }
    const settings = restaurant.settings;
    const currency = restaurant.currency;

    if (!isOrderTypeEnabled(restaurant.features, input.orderType)) {
      throw errors.custom("ORDERING_DISABLED", "That order type is not available at the moment.");
    }
    // WhatsApp checkout (platform-set): the order is handed to the restaurant's WhatsApp and settled in person, so
    // cash methods only — whatever the owner's (never-visited) Payments settings say; the platform's switches still apply.
    const whatsappCheckout = restaurant.checkoutMode === "whatsapp";
    const offeredMethods = whatsappCheckout ? WHATSAPP_PAYMENT_METHODS : settings.payments.enabledMethods;
    if (
      !entitledPaymentMethods(offeredMethods, restaurant.entitlements).includes(input.paymentMethod) ||
      // card/wallet need a gateway the platform allows; refused here, before the order exists, not at the intent
      ((input.paymentMethod === "card_online" || input.paymentMethod === "wallet") &&
        effectiveOnlineProvider(settings.payments.onlineProvider, restaurant.entitlements) === "none")
    ) {
      throw errors.custom("PAYMENT_UNAVAILABLE", "That payment method is not available.");
    }
    // "Cash on delivery" for a dine-in order, a terminal payment for delivery, etc. make no sense —
    // the checkout page already filters these (getCheckoutOptions), this is the boundary that
    // cannot be bypassed by a stale form submission.
    if (!PAYMENT_METHOD_ORDER_TYPES[input.paymentMethod].includes(input.orderType)) {
      throw errors.custom("PAYMENT_UNAVAILABLE", "That payment method is not available for this order type.");
    }
    // no email/OTP for a WhatsApp checkout: the customer's WhatsApp message itself carries their number
    const requireVerifiedEmail = Boolean(input.requireVerifiedEmail) && !whatsappCheckout;
    const requiresOnlinePayment = input.paymentMethod === "card_online" || input.paymentMethod === "wallet";

    // customer: the signed-in account's own row (now locked). Its verification and saved mobile/email
    // are read here, never trusted from the session; a guest (no account) is upserted by phone.
    let customer: Customer;
    if (input.accountCustomerId) {
      if (!read?.customer) throw errors.custom("SIGN_IN_REQUIRED", "Please sign in again to place your order.");
      const accountRow = read.customer as Row;
      if ((Number(accountRow.session_epoch) || 0) !== (input.sessionEpoch ?? 0)) {
        throw errors.custom("SIGN_IN_REQUIRED", "Please sign in again to place your order.");
      }
      if (requireVerifiedEmail && !accountRow.is_email_verified) {
        throw errors.custom("EMAIL_NOT_VERIFIED", "Please verify your email before placing an order.");
      }
      customer = mapCustomer(accountRow);
    } else {
      customer = await upsertCustomer(
        {
          restaurantId: input.restaurantId,
          fullName: input.customer.fullName,
          phone: input.customer.phone,
          email: input.customer.email ?? null,
          marketingOptIn: input.customer.marketingOptIn ?? false,
          isGuest: !input.userId,
        },
        context,
        tx,
      );
      // A guest proves email ownership the same way an account does: the OTP step upserts this same
      // phone-keyed row and verifies it before checkout ever reaches here, so `customer.emailVerified`
      // is already true by the time this runs (unique on (restaurant_id, phone) — same row either way).
      if (requireVerifiedEmail && !customer.emailVerified) {
        throw errors.custom("EMAIL_NOT_VERIFIED", "Please verify your email before placing an order.");
      }
    }
    const hasSavedPhone = Boolean(customer.phone.trim());
    // the account's own saved mobile/email win over what the form sent
    const orderPhone = hasSavedPhone ? customer.phone : input.customer.phone;
    const orderEmail = customer.email || input.customer.email || null;

    // re-validate every line against the live menu -----------------------------------------------
    const menu = mapOrderableItems((read?.menu as Row[] | undefined) ?? []);
    const now = input.now ?? new Date();
    let maxPrepTime = settings.ordering.preparationTimeMinutes;
    const resolvedLines = input.lines.map((line) => {
      const resolved = resolveMenuSelection(menu.get(line.menuItemId), line, restaurant.timezone, now);
      maxPrepTime = Math.max(maxPrepTime, resolved.item.prepTimeMinutes);
      return {
        id: randomUUID(), // generated here so add-on rows can reference their line within one batched insert
        itemId: resolved.item.id,
        variantId: resolved.variant?.id ?? null,
        itemName: resolved.item.name,
        variantName: resolved.variant?.name ?? null,
        unitPrice: resolved.unitPrice,
        addonsTotal: resolved.addonsTotal,
        quantity: Math.min(Math.max(1, Math.trunc(line.quantity) || 1), 99),
        specialInstructions: line.specialInstructions?.slice(0, 300) || null,
        addons: resolved.addons,
        isBuffetPackage: resolved.item.isBuffetPackage,
      };
    });
    // A buffet package (priced per head) is a dine-in booking. The tray already flags it outside dine-in
    // (services/cart.ts#priceTray); this is where an order is written, so it cannot be bypassed here.
    if (input.orderType !== "dine_in" && resolvedLines.some((line) => line.isBuffetPackage)) {
      throw errors.custom("BUFFET_REQUIRES_DINE_IN", "A dine-in buffet in your cart can only be ordered as Dine-in.");
    }

    // branch: the id comes from a browser cookie, so it is checked here, whatever the order type ---------
    // Multi-branch ordering: every order is cooked by a branch the customer chose. The storefront never
    // gets here without one (checkout redirects to the menu), but a stale or edited cookie could — and an
    // order with no branch is owned by no kitchen. Refuse it rather than guess.
    if (restaurant.features.BranchingFeature && !input.locationId) {
      throw errors.custom("BRANCH_UNAVAILABLE", "Please choose the branch for this order on the menu, then check out again.");
    }
    if (input.locationId) {
      const branch = read?.branch as Row | null | undefined;
      if (!branch || branch.is_active !== true) {
        throw errors.custom("BRANCH_UNAVAILABLE", "That branch is not taking orders. Please choose another branch.");
      }
      // pickup / dine-in only from a branch in the customer's own city (owner decision 2026-10-27: a Karachi
      // customer's pickup order went to a Lahore branch); delivery is decided by the zones below
      const branchCity = branch.city ? str(branch.city).trim() : "";
      const customerCity = input.customerCity?.trim() ?? "";
      if (input.orderType !== "delivery" && branchCity && customerCity && !sameCity(branchCity, customerCity)) {
        throw errors.custom(
          "BRANCH_UNAVAILABLE",
          `That branch is in ${branchCity}. Please choose a branch in ${customerCity}, or change your location.`,
        );
      }
    }

    // delivery zone -----------------------------------------------------------------------------
    let locationId = input.locationId ?? null;
    let zone: ZonePricing | null = null;
    let zoneRecord: DeliveryZone | null = null;
    if (input.orderType === "delivery") {
      if (!input.address?.line1) {
        throw new PricingError("DELIVERY_ZONE_REQUIRED", "A delivery address is required.");
      }
      const zoneRows = (read?.zones as Row[] | null) ?? [];
      const zones = zoneRows.map(mapDeliveryZone);
      const branches = new Map(
        zoneRows.map((row) => [
          str(row.location_id),
          {
            city: row.branch_city ? str(row.branch_city) : null,
            latitude: row.branch_latitude == null ? null : Number(row.branch_latitude),
            longitude: row.branch_longitude == null ? null : Number(row.branch_longitude),
            settings: row.branch_settings,
          },
        ]),
      );
      if (!input.address.city?.trim()) {
        throw new PricingError("DELIVERY_UNAVAILABLE", "Please add the city of your delivery address.");
      }
      // The address decides, never the browser: only zones of THIS order's branch, in the address's city,
      // covering its map pin (drawn area / radius) or, without a pin, its area/postal code. A zone id from
      // the form ("Delivery area") is just a preference among those — one that does not serve is ignored.
      // The pin is the delivery point itself (the rider goes there; it is stored on the order).
      const serving = servingZones(
        zones,
        {
          area: input.address.area ?? null,
          city: input.address.city ?? null,
          postalCode: input.address.postalCode ?? null,
          latitude: input.address.latitude ?? null,
          longitude: input.address.longitude ?? null,
        },
        (zoneLocationId) => branches.get(zoneLocationId),
      );
      zoneRecord = serving.find((candidate) => candidate.id === input.deliveryZoneId) ?? serving[0] ?? null;
      if (!zoneRecord) {
        throw new PricingError(
          "DELIVERY_UNAVAILABLE",
          restaurant.features.BranchingFeature
            ? "Sorry, this branch does not deliver to that address."
            : "Sorry, we don't deliver to that address yet. Check the area and city, or choose pickup.",
        );
      }
      // no branch named (single-location / feature-off restaurants): the branch whose zone delivers it is
      // the one that cooks it — record that instead of leaving the order unowned
      locationId ??= zoneRecord.locationId;

      // Distance-based pricing (admin-configured per branch): the zone above already decided the address
      // IS served; this only decides what it costs, and — when distance pricing is configured and the
      // customer gave a map pin that is beyond every slab — refuses an order the zone would otherwise
      // have allowed, exactly as a zone's own radius/polygon already can (see resolveDeliveryFee).
      const feeResolution = resolveDeliveryFee(zoneRecord.deliveryFee, branches.get(zoneRecord.locationId) ?? {}, {
        latitude: input.address.latitude,
        longitude: input.address.longitude,
      });
      if (feeResolution.tooFar) {
        throw new PricingError(
          "DELIVERY_UNAVAILABLE",
          `Sorry, that address is about ${feeResolution.distanceKm!.toFixed(1)} km away — outside this branch's delivery range.`,
        );
      }
      zone = {
        id: zoneRecord.id,
        name: zoneRecord.name,
        deliveryFee: feeResolution.fee,
        minOrderAmount: zoneRecord.minOrderAmount,
        freeDeliveryOver: zoneRecord.freeDeliveryOver,
      };
    }

    // opening hours: the kitchen that cooks it must be open now. The checkout page says so too, but a page left
    // open past closing time (or a direct request) must not get an order into a closed kitchen.
    const primaryBranch = read?.primary_branch as Row | null | undefined;
    const hoursByBranch = new Map<string, unknown>();
    if (primaryBranch) hoursByBranch.set(str(primaryBranch.id), primaryBranch.hours);
    for (const row of (read?.zones as Row[] | null) ?? []) hoursByBranch.set(str(row.location_id), row.branch_hours);
    if (read?.branch) hoursByBranch.set(str((read.branch as Row).id), (read.branch as Row).hours);
    const cookingBranch = locationId ?? (primaryBranch ? str(primaryBranch.id) : null);
    // every branch deactivated: there is no kitchen to send it to (it used to go through with no branch at all)
    if (!cookingBranch && read?.has_branches === true) {
      throw errors.custom("ORDERING_DISABLED", "We're not taking orders right now. Please try again later.");
    }
    if (cookingBranch && !acceptsOrdersAt(parseOpeningHours(hoursByBranch.get(cookingBranch)), now, restaurant.timezone)) {
      throw errors.custom("ORDERING_DISABLED", "The kitchen is closed right now. Please order again when we open.");
    }
    // dine-in ordered ahead (no table yet): the party size and an arrival time the branch is open at
    if (input.orderType === "dine_in" && !input.tableNumber) {
      if (!input.guests) throw errors.validation("Please tell us how many guests are coming.", { field: "guests" });
      const problem = arrivalProblem(
        input.scheduledFor,
        parseOpeningHours(cookingBranch ? hoursByBranch.get(cookingBranch) : undefined),
        restaurant.timezone,
        now,
      );
      if (problem) throw errors.validation(problem, { field: "arrivalAt" });
    }

    // coupon (with this phone's past usage, read in the same statement) ---------------------------
    let coupon = null;
    let couponUsageByCustomer = 0;
    if (input.couponCode) {
      const row = read?.coupon as Row | null | undefined;
      if (!row) throw new PricingError("COUPON_INVALID", "That promo code is not valid.");
      coupon = toCouponPricing(mapCoupon(row));
      couponUsageByCustomer = num(row.phone_usage);
    }

    // pricing (authoritative) ---------------------------------------------------------------------
    const pricing = calculatePricing({
      lines: resolvedLines.map((line) => ({ unitPrice: line.unitPrice, addonsTotal: line.addonsTotal, quantity: line.quantity })),
      orderType: input.orderType,
      settings,
      zone,
      coupon,
      tipAmount: input.tipAmount ?? "0",
      paymentMethod: input.paymentMethod,
      couponUsageByCustomer,
      // a coupon restricted to specific customers (eligibleEmails/eligiblePhones) is checked against the
      // account's own email/mobile, not what the form sent
      customerEmail: orderEmail,
      customerPhone: orderPhone,
    });
    if (input.expectedTotal && !dec(input.expectedTotal).equals(dec(pricing.total))) {
      throw errors.custom(
        "PRICE_CHANGED",
        "Prices changed while you were checking out. Please check the new total and place the order again.",
        { expectedTotal: toMoney(input.expectedTotal), total: toMoney(pricing.total) },
      );
    }

    // a signed-in customer's first mobile is stored on the account only now, once the order is valid
    if (input.accountCustomerId && input.saveAccountPhone && !hasSavedPhone) {
      customer = await saveFirstAccountPhone(tx, input.restaurantId, customer.id, input.customer.phone);
    }

    // 2 ─ order -----------------------------------------------------------------------------------
    const estimatedReadyAt = estimateReadyAt(maxPrepTime, input.orderType);
    const orderRow = await tx.queryOne<Row>(
      `insert into orders
         (restaurant_id, location_id, customer_id, cart_id, order_type, status, customer_name, customer_email,
          customer_phone, delivery_address, delivery_zone_id, table_number, guests, scheduled_for, coupon_id,
          coupon_code, subtotal, discount_amount, delivery_fee, tax_amount, service_fee, tip_amount, total, currency,
          tax_rate, pricing_breakdown, payment_method, payment_status, notes, special_instructions, placed_by,
          estimated_ready_at, idempotency_key, source)
       values ($1,$2,$3,null,$4,'pending',$5,$6,$7,$8::jsonb,$9,$10,$11,$12::timestamptz,$13,$14,
               $15::numeric,$16::numeric,$17::numeric,$18::numeric,$19::numeric,$20::numeric,$21::numeric,$22,
               $23::numeric,$24::jsonb,$25,'pending',$26,$27,'customer',$28::timestamptz,$29::uuid,$30)
       returning *`,
      [
        input.restaurantId,
        locationId,
        customer.id,
        input.orderType,
        input.customer.fullName,
        orderEmail,
        orderPhone,
        input.address ? JSON.stringify(input.address) : null,
        zoneRecord?.id ?? null,
        input.tableNumber ?? null,
        input.guests ?? null,
        input.scheduledFor ?? null,
        coupon?.id ?? null,
        coupon?.code ?? null,
        pricing.subtotal,
        pricing.discount,
        pricing.deliveryFee,
        pricing.tax,
        pricing.serviceFee,
        pricing.tip,
        pricing.total,
        currency,
        pricing.taxRate,
        JSON.stringify(breakdownForStorage(pricing)),
        input.paymentMethod,
        input.notes ?? null,
        input.specialInstructions ?? null,
        estimatedReadyAt.toISOString(),
        // only a signed-in customer's checkout is keyed (the replay read is scoped to their own orders)
        input.accountCustomerId ? (input.idempotencyKey ?? null) : null,
        whatsappCheckout ? "whatsapp" : "web",
      ],
    );
    if (!orderRow) throw errors.internal("Unable to create the order");
    const orderId = str(orderRow.id);

    // 3 ─ everything that hangs off the order, in one statement --------------------------------------
    // Data-modifying CTEs run as one statement: foreign keys between them (add-on → line) are checked
    // at its end, and the payment trigger (payment_status → orders) sees the order written above.
    const params: unknown[] = [];
    const push = (...values: unknown[]) => {
      const start = params.length;
      params.push(...values);
      return start;
    };
    const parts: string[] = [];

    // `position` = the line's place in the tray (and an add-on's place in its line): one statement
    // writes them all with the same created_at, so it is the only stable sort key (0028)
    const lineStart = push(
      ...resolvedLines.flatMap((line, position) => [
        line.id,
        orderId,
        input.restaurantId,
        line.itemId,
        line.variantId,
        line.itemName,
        line.variantName,
        line.quantity,
        line.unitPrice,
        line.addonsTotal,
        toMoney(dec(line.unitPrice).plus(dec(line.addonsTotal)).times(line.quantity)),
        line.specialInstructions,
        position,
      ]),
    );
    parts.push(`order_lines as (
      insert into order_items
        (id, order_id, restaurant_id, menu_item_id, variant_id, item_name, variant_name, quantity, unit_price,
         addons_total, line_total, special_instructions, position)
      values ${valuesList(resolvedLines.length, 13, { 0: "::uuid", 1: "::uuid", 2: "::uuid", 3: "::uuid", 4: "::uuid", 7: "::int", 8: "::numeric", 9: "::numeric", 10: "::numeric", 12: "::int" }, lineStart)})`);

    const addonRows = resolvedLines.flatMap((line) =>
      line.addons.map((addon, position) => [line.id, addon.addonId, addon.groupName, addon.name, addon.price, addon.quantity, position]),
    );
    if (addonRows.length > 0) {
      const addonStart = push(...addonRows.flat());
      parts.push(`order_addons as (
        insert into order_item_addons (order_item_id, menu_addon_id, group_name, addon_name, unit_price, quantity, position)
        values ${valuesList(addonRows.length, 7, { 0: "::uuid", 1: "::uuid", 4: "::numeric", 5: "::int", 6: "::int" }, addonStart)})`);
    }

    const paymentStart = push(
      input.restaurantId,
      orderId,
      requiresOnlinePayment ? (settings.payments.onlineProvider === "stripe" ? "stripe" : "manual") : "cash",
      input.paymentMethod,
      pricing.total,
      currency,
    );
    parts.push(`payment as (
      insert into payments (restaurant_id, order_id, provider, method, status, amount, currency)
      values ($${paymentStart + 1}::uuid, $${paymentStart + 2}::uuid, $${paymentStart + 3}, $${paymentStart + 4}::payment_method,
              'pending', $${paymentStart + 5}::numeric, $${paymentStart + 6})
      returning id)`);

    if (input.orderType === "delivery") {
      const etaMinutes = zoneRecord?.etaMaxMinutes ?? settings.delivery.defaultEtaMinutes;
      const deliveryStart = push(
        input.restaurantId,
        orderId,
        locationId,
        zoneRecord?.id ?? null,
        pricing.deliveryFee,
        new Date(Date.now() + etaMinutes * 60_000).toISOString(),
      );
      parts.push(`delivery as (
        insert into deliveries (restaurant_id, order_id, location_id, delivery_zone_id, status, delivery_fee, estimated_arrival_at)
        values ($${deliveryStart + 1}::uuid, $${deliveryStart + 2}::uuid, $${deliveryStart + 3}::uuid, $${deliveryStart + 4}::uuid,
                'unassigned', $${deliveryStart + 5}::numeric, $${deliveryStart + 6}::timestamptz))`);
    }

    if (coupon) {
      const couponStart = push(coupon.id);
      // The limit check above read used_count without a lock, so two orders at the same moment could both
      // pass it. Counting only while under the limit makes the row lock decide: the second update waits for
      // the first, re-checks the new count, and matches nothing once the code is used up.
      parts.push(`coupon_use as (
        update coupons set used_count = used_count + 1
         where id = $${couponStart + 1}::uuid and (usage_limit is null or used_count < usage_limit)
        returning id)`);
    }

    const paymentRow = await tx.queryOne<Row>(
      `with ${parts.join(",\n")} select id${coupon ? ", (select count(*) from coupon_use)::int as coupon_counted" : ""} from payment`,
      params,
    );
    if (coupon && num(paymentRow?.coupon_counted) === 0) {
      // throwing rolls the whole order back
      throw new PricingError("COUPON_USAGE_LIMIT", "This promo code has reached its usage limit.", { code: coupon.code });
    }

    const order = mapOrder({ ...orderRow, delivery_zone_name: zoneRecord?.name ?? null });
    return { order, paymentId: str(paymentRow?.id ?? ""), requiresOnlinePayment, customer, replayed: false };
  });
}

/**
 * What the admin typed into the orders search: "#SB7D-WNF3H" finds SB7D-WNF3H, and a phone number matches however it
 * was stored ("0300 1234567" finds "+923001234567": digits only, without the leading 0 / 92 trunk prefix).
 */
export function orderSearchTerms(raw: string | undefined): { text: string; digits: string | null } | null {
  const text = (raw ?? "").trim().replace(/^#+\s*/, "").slice(0, 120);
  if (!text) return null;
  let digits = /^[+\d\s()-]+$/.test(text) ? text.replace(/\D/g, "") : "";
  if (digits.startsWith("92") && digits.length > 10) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  return { text, digits: digits.length >= 4 ? digits : null };
}

/** `%` and `_` typed into a search are literal characters, not wildcards. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export interface OrderListFilters {
  status?: OrderStatus | "active" | "all";
  orderType?: OrderType;
  search?: string;
  /** YYYY-MM-DD, inclusive, as days in `timezone` (the restaurant's) — the same bounds as the sales report */
  dateFrom?: string;
  dateTo?: string;
  timezone?: string;
  paymentStatus?: string;
  locationId?: string;
  page?: number;
  pageSize?: number;
}

export async function listOrders(
  restaurantId: string,
  filters: OrderListFilters,
  ctx: RequestContext,
): Promise<Paginated<OrderSummary>> {
  const db = getDb({ restaurantId });
  return db.read({ ...ctx, restaurantId }, async (tx) => {
    const page = filters.page ?? 1;
    const pageSize = Math.min(filters.pageSize ?? 20, 5000); // 5000 = the report export; UI input is capped at 100 by its schema
    const params: unknown[] = [restaurantId];
    const conditions: string[] = ["o.restaurant_id = $1"];

    if (filters.status === "active") {
      conditions.push("o.status in ('pending','confirmed','preparing','ready','out_for_delivery')");
    } else if (filters.status && filters.status !== "all") {
      params.push(filters.status);
      conditions.push(`o.status = $${params.length}::order_status`);
    }
    if (filters.orderType) {
      params.push(filters.orderType);
      conditions.push(`o.order_type = $${params.length}::order_type`);
    }
    if (filters.paymentStatus) {
      params.push(filters.paymentStatus);
      conditions.push(`o.payment_status = $${params.length}::payment_status`);
    }
    const search = orderSearchTerms(filters.search);
    if (search) {
      params.push(`%${escapeLike(search.text)}%`);
      const text = `$${params.length}`;
      const matches = [`o.order_number ilike ${text}`, `o.customer_name ilike ${text}`, `o.customer_phone ilike ${text}`, `o.customer_email ilike ${text}`];
      if (search.digits) {
        params.push(`%${search.digits}%`);
        matches.push(`regexp_replace(coalesce(o.customer_phone, ''), '[^0-9]', '', 'g') like $${params.length}`);
      }
      conditions.push(`(${matches.join(" or ")})`);
    }
    // local midnight in the restaurant's timezone (was UTC midnight: the report's order list and export disagreed
    // with its totals by the UTC offset, e.g. five hours at each end of the range in Pakistan)
    if (filters.dateFrom || filters.dateTo) params.push(filters.timezone ?? "UTC");
    const tz = `$${params.length}`;
    if (filters.dateFrom) {
      params.push(filters.dateFrom);
      conditions.push(`o.created_at >= ($${params.length}::date)::timestamp at time zone ${tz}`);
    }
    if (filters.dateTo) {
      params.push(filters.dateTo);
      conditions.push(`o.created_at < ($${params.length}::date + 1)::timestamp at time zone ${tz}`);
    }
    if (filters.locationId) {
      params.push(filters.locationId);
      conditions.push(branchFilter("o", `$${params.length}`));
    }

    const where = conditions.join(" and ");
    // the page and the total in ONE statement (`count(*) over ()` counts every match before LIMIT);
    // only a page past the end (no rows to carry the total) needs the separate count
    const rows = await tx.query<Row>(
      `select o.id, o.source, o.whatsapp_sent_at, o.order_number, o.status, o.order_type, o.customer_name, o.customer_phone, o.total, o.currency,
              o.payment_status, o.payment_method, o.created_at, o.subtotal, o.discount_amount, o.tax_amount, l.name as location_name,
              (select coalesce(sum(oi.quantity),0) from order_items oi where oi.order_id = o.id) as item_count,
              (select coalesce(json_agg(oi.item_name order by oi.position, oi.created_at), '[]'::json) from order_items oi where oi.order_id = o.id) as item_preview,
              count(*) over () as total_count
         from orders o
         left join restaurant1s l on l.id = o.location_id
        where ${where}
        order by o.created_at desc
        limit ${pageSize} offset ${(page - 1) * pageSize}`,
      params,
    );
    const total =
      rows.length > 0
        ? num(rows[0]!.total_count)
        : page > 1
          ? await tx.queryCount(`select count(*) from orders o where ${where}`, params)
          : 0;

    const summaries: OrderSummary[] = rows.map((row) => ({
      id: str(row.id),
      source: toOrderSource(row.source),
      whatsappSentAt: row.whatsapp_sent_at ? new Date(String(row.whatsapp_sent_at)).toISOString() : null,
      orderNumber: str(row.order_number),
      status: str(row.status) as OrderStatus,
      orderType: str(row.order_type) as OrderType,
      customerName: str(row.customer_name),
      customerPhone: str(row.customer_phone),
      total: toMoney(str(row.total)),
      currency: str(row.currency),
      paymentStatus: str(row.payment_status) as OrderSummary["paymentStatus"],
      paymentMethod: str(row.payment_method) as PaymentMethod,
      createdAt: new Date(String(row.created_at)).toISOString(),
      itemCount: num(row.item_count),
      itemPreview: Array.isArray(row.item_preview) ? (row.item_preview as string[]) : [],
      subtotal: toMoney(str(row.subtotal)),
      discountAmount: toMoney(str(row.discount_amount)),
      taxAmount: toMoney(str(row.tax_amount)),
      locationName: row.location_name ? str(row.location_name) : null,
    }));

    return paginate(summaries, total, page, pageSize);
  });
}

/**
 * Sales Reports summary for one restaurant-local calendar-date range (inclusive both ends).
 * Four queries share the same date-range predicate and params so the boundary logic cannot drift
 * between the summary, the status/payment breakdowns and the daily trend. "Sales" always means
 * completed orders only (cancelled/in-progress orders are never counted as revenue).
 */
export async function getSalesAnalytics(
  restaurantId: string,
  filters: { fromDateKey: string; toDateKey: string; timezone: string; locationId?: string | null },
  ctx: RequestContext,
): Promise<SalesAnalytics> {
  const db = getDb({ restaurantId });
  return db.read({ ...ctx, restaurantId }, async (tx) => {
    const params = [restaurantId, filters.fromDateKey, filters.toDateKey, filters.timezone, filters.locationId ?? null];
    // local midnight of fromDateKey .. local midnight of the day after toDateKey, both converted to UTC in SQL;
    // every sub-select shares it, so the branch (null = all) applies to all four breakdowns alike
    const range = `created_at >= ($2::date)::timestamp at time zone $4
                    and created_at < ($3::date + 1)::timestamp at time zone $4
                    and ${branchFilter("orders", "$5")}`;

    // ONE statement for the four breakdowns (they were four queries in a row on the same range):
    // the same SQL as before, each as a sub-select, so totals and boundaries cannot differ
    const report = await tx.queryOne<Row>(
      `select
         (select row_to_json(s) from (
            select count(*) as total_orders,
                   count(*) filter (where status = 'completed') as completed_orders,
                   count(*) filter (where status = 'cancelled') as cancelled_orders,
                   coalesce(sum(total) filter (where status = 'completed'), 0)::text as total_sales,
                   coalesce(sum(discount_amount) filter (where status = 'completed'), 0)::text as total_discounts,
                   coalesce(avg(total) filter (where status = 'completed'), 0)::text as avg_order_value
              from orders where restaurant_id = $1 and ${range}) s) as summary,
         (select coalesce(json_agg(x), '[]'::json) from (
            select status, count(*) as count from orders where restaurant_id = $1 and ${range} group by status) x) as statuses,
         (select coalesce(json_agg(x), '[]'::json) from (
            select payment_method, count(*) as orders, coalesce(sum(total), 0)::text as amount
              from orders where restaurant_id = $1 and ${range} and status = 'completed'
             group by payment_method) x) as payments,
         (select coalesce(json_agg(x order by x.day), '[]'::json) from (
            select to_char(date_trunc('day', created_at at time zone $4), 'YYYY-MM-DD') as day,
                   count(*) as orders,
                   coalesce(sum(total) filter (where status = 'completed'), 0)::text as sales
              from orders where restaurant_id = $1 and ${range}
             group by 1) x) as trend`,
      params,
    );
    const summaryRow = (report?.summary as Row | null) ?? null;
    const statusRows = (report?.statuses as Row[] | null) ?? [];
    const paymentRows = (report?.payments as Row[] | null) ?? [];
    const trendRows = (report?.trend as Row[] | null) ?? [];

    const statusBreakdown = {
      pending: 0, confirmed: 0, preparing: 0, ready: 0, out_for_delivery: 0, completed: 0, cancelled: 0,
    } as Record<OrderStatus, number>;
    for (const row of statusRows) statusBreakdown[str(row.status) as OrderStatus] = num(row.count);

    const totalOrders = num(summaryRow?.total_orders);
    const completedOrders = num(summaryRow?.completed_orders);
    const cancelledOrders = num(summaryRow?.cancelled_orders);

    return {
      totalSales: toMoney(str(summaryRow?.total_sales)),
      totalOrders,
      completedOrders,
      cancelledOrders,
      activeOrders: Math.max(0, totalOrders - completedOrders - cancelledOrders),
      averageOrderValue: toMoney(str(summaryRow?.avg_order_value)),
      totalDiscounts: toMoney(str(summaryRow?.total_discounts)),
      paymentBreakdown: paymentRows.map((row) => ({
        method: str(row.payment_method) as PaymentMethod,
        orders: num(row.orders),
        amount: toMoney(str(row.amount)),
      })),
      statusBreakdown,
      dailyTrend: trendRows.map((row) => ({
        date: str(row.day),
        orders: num(row.orders),
        sales: toMoney(str(row.sales)),
      })),
    };
  });
}

export async function getOrderItems(tx: DbClient, orderId: string): Promise<OrderItem[]> {
  return (await getItemsForOrders(tx, [orderId])).get(orderId) ?? [];
}

/** Items (with add-ons) of several orders in two queries, keyed by order id. */
async function getItemsForOrders(tx: DbClient, orderIds: readonly string[]): Promise<Map<string, OrderItem[]>> {
  const byOrder = new Map<string, OrderItem[]>();
  if (orderIds.length === 0) return byOrder;
  // items and their add-ons in ONE statement (was two sequential round trips): each line carries its add-ons as
  // JSON, money cast to text so `money()` sees the same string the driver returns for a numeric column
  const rows = await tx.query<Row>(
    `select oi.*, mi.image_url, mi.slug,
            coalesce((
              select json_agg(json_build_object(
                       'id', a.id, 'order_item_id', a.order_item_id, 'menu_addon_id', a.menu_addon_id,
                       'group_name', a.group_name, 'addon_name', a.addon_name,
                       'unit_price', a.unit_price::text, 'quantity', a.quantity)
                     order by a.position, a.created_at)
                from order_item_addons a where a.order_item_id = oi.id
            ), '[]'::json) as addons
       from order_items oi left join menu_items mi on mi.id = oi.menu_item_id
      where oi.order_id = any($1::uuid[]) order by oi.order_id, oi.position, oi.created_at`,
    [orderIds],
  );
  for (const row of rows) {
    const item = mapOrderItem(row, (row.addons as Row[]).map(mapOrderItemAddon));
    const orderId = str(row.order_id);
    const list = byOrder.get(orderId);
    if (list) list.push(item);
    else byOrder.set(orderId, [item]);
  }
  return byOrder;
}

/**
 * "My Orders": the orders THIS visitor owns, decided here and again by RLS (both run in the
 * same query, so neither can widen the other):
 *  - signed-in customer: their own orders (`customer_id`), current and history;
 *  - guest: only orders of the carts owned by their cart token, and only orders still in
 *    progress. A guest never gets history back, even though the token may have placed
 *    earlier orders and RLS (0008) would let the order tracking page open them.
 *  - neither: nothing, without touching the database.
 * The browser sends no order id, so there is nothing to tamper with.
 */
/**
 * A guest's order ids (from signed grants verified by the web layer). Read with a privileged
 * transaction because the RLS guest policy (0008) only knows the retired database-cart token; every
 * query using these still pins `restaurant_id` and lists only these ids. Capped, uuid-shaped only.
 */
function guestIds(visitor: RequestContext): string[] {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return (visitor.guestOrderIds ?? []).filter((id) => uuid.test(id)).slice(0, 10);
}

/**
 * How many orders this visitor has in progress — all the storefront layout shows (the floating "track
 * your order" widget and the dock), on EVERY page view of a signed-in customer. It used to load the
 * active orders AND up to 20 past ones, full rows with every item, only to count the active ones (on the
 * hosted pooler response time grows with size: several seconds per page view for a regular customer).
 * Same ownership rule as `listVisitorOrders` (customer id, a guest's saved order grants, or a legacy
 * cart token).
 */
export async function countActiveVisitorOrders(restaurantId: string, visitor: RequestContext): Promise<number> {
  const customerId = visitor.customerId ?? null;
  const cartToken = visitor.cartToken ?? null;
  const guestOrderIds = guestIds(visitor);
  if (!customerId && guestOrderIds.length) {
    const row = await getDb({ restaurantId }).write({ restaurantId }, (tx) =>
      tx.queryOne<Row>(
        `select count(*) as count from orders o
          where o.restaurant_id = $1 and o.id = any($2::uuid[]) and o.status = any($3::order_status[])`,
        [restaurantId, guestOrderIds, [...ACTIVE_ORDER_STATUSES]],
      ),
    );
    return num(row?.count);
  }
  if (!customerId && !cartToken) return 0;
  const ctx: RequestContext = { restaurantId, customerId, cartToken, userId: null };
  const row = await getDb({ restaurantId }).queryOne<Row>(
    ctx,
    customerId
      ? `select count(*) as count from orders o
          where o.restaurant_id = $1 and o.customer_id = $2 and o.status = any($3::order_status[])`
      : `select count(*) as count from orders o join carts c on c.id = o.cart_id
          where o.restaurant_id = $1 and c.session_token = $2 and o.status = any($3::order_status[])`,
    [restaurantId, customerId ?? cartToken, [...ACTIVE_ORDER_STATUSES]],
  );
  return num(row?.count);
}

export async function listVisitorOrders(
  restaurantId: string,
  visitor: RequestContext,
  options: { historyLimit?: number } = {},
): Promise<{ orders: Order[]; history: boolean }> {
  const customerId = visitor.customerId ?? null;
  const cartToken = visitor.cartToken ?? null;
  const guestOrderIds = guestIds(visitor);
  const db = getDb({ restaurantId });

  if (!customerId && guestOrderIds.length) {
    const orders = await db.write({ restaurantId }, async (tx) => {
      const rows = await tx.query<Row>(
        `select ${ORDER_DETAIL_SELECT}
           from orders o
           left join restaurant1s l on l.id = o.location_id
           left join delivery_zones dz on dz.id = o.delivery_zone_id
          where o.restaurant_id = $1 and o.id = any($2::uuid[]) and o.status = any($3::order_status[])
          order by o.created_at desc`,
        [restaurantId, guestOrderIds, [...ACTIVE_ORDER_STATUSES]],
      );
      const mapped = rows.map(mapOrder);
      const items = await getItemsForOrders(tx, mapped.map((order) => order.id));
      for (const order of mapped) order.items = items.get(order.id) ?? [];
      return mapped;
    });
    return { orders, history: false };
  }
  if (!customerId && !cartToken) return { orders: [], history: false };
  // customer identity is customer_id / cart token only; app.current_user_id (auth.users) is for staff
  const ctx: RequestContext = { restaurantId, customerId, cartToken, userId: null };
  const active = [...ACTIVE_ORDER_STATUSES];
  const orders = await db.read(ctx, async (tx) => {
    const rows = customerId
      ? await tx.query<Row>(
          `select * from (
             select ${ORDER_DETAIL_SELECT},
                    row_number() over (partition by (o.status = any($3::order_status[])) order by o.created_at desc) as rn
               from orders o
               left join restaurant1s l on l.id = o.location_id
               left join delivery_zones dz on dz.id = o.delivery_zone_id
              where o.restaurant_id = $1 and o.customer_id = $2
           ) ranked
           where status = any($3::order_status[]) or rn <= $4
           order by created_at desc`,
          [restaurantId, customerId, active, options.historyLimit ?? 20],
        )
      : await tx.query<Row>(
          `select ${ORDER_DETAIL_SELECT}
             from orders o
             join carts c on c.id = o.cart_id
             left join restaurant1s l on l.id = o.location_id
             left join delivery_zones dz on dz.id = o.delivery_zone_id
            where o.restaurant_id = $1 and c.session_token = $2 and o.status = any($3::order_status[])
            order by o.created_at desc`,
          [restaurantId, cartToken, active],
        );
    const mapped = rows.map(mapOrder);
    const items = await getItemsForOrders(tx, mapped.map((order) => order.id));
    for (const order of mapped) order.items = items.get(order.id) ?? [];
    return mapped;
  });
  return { orders, history: Boolean(customerId) };
}

const ORDER_DETAIL_SELECT = `
  o.*, l.name as location_name, dz.name as delivery_zone_name
`;

/**
 * The items of order `o` (each with its add-ons) as ONE JSON column, so a page reads an order and its
 * lines in a single statement instead of one query for the lines and another for their add-ons — per
 * order (the kitchen screen used to pay those two round trips for every active ticket). Same rows,
 * same order and the same mappers as the separate queries (`itemsFromJson`).
 */
export const ORDER_ITEMS_JSON = `
  coalesce((
    select json_agg(x order by x.position, x.created_at)
      from (select oi.*, mi.image_url, mi.slug,
                   coalesce((select json_agg(a order by a.position, a.created_at) from order_item_addons a
                              where a.order_item_id = oi.id), '[]'::json) as addon_rows
              from order_items oi left join menu_items mi on mi.id = oi.menu_item_id
             where oi.order_id = o.id) x), '[]'::json) as item_rows
`;

/** Everything an order page shows besides the order row: items, history, latest payment, delivery. */
const ORDER_RELATIONS_JSON = `
  ${ORDER_ITEMS_JSON},
  coalesce((select json_agg(h order by h.created_at) from order_status_history h where h.order_id = o.id), '[]'::json) as history_rows,
  (select row_to_json(p) from (select * from payments where order_id = o.id order by created_at desc limit 1) p) as payment_row,
  (select row_to_json(d) from deliveries d where d.order_id = o.id) as delivery_row
`;

const jsonRows = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);

export function itemsFromJson(value: unknown): OrderItem[] {
  return jsonRows(value).map((row) => mapOrderItem(row, jsonRows(row.addon_rows).map(mapOrderItemAddon)));
}

/** Puts `ORDER_RELATIONS_JSON`'s columns onto the mapped order. */
function applyOrderRelations(order: Order, row: Row): Order {
  order.items = itemsFromJson(row.item_rows);
  order.statusHistory = jsonRows(row.history_rows).map(mapOrderStatusEvent);
  order.payment = row.payment_row ? mapPayment(row.payment_row as Row) : null;
  order.delivery = row.delivery_row ? mapDelivery(row.delivery_row as Row) : null;
  return order;
}

export async function getOrderByNumber(
  restaurantId: string,
  orderNumber: string,
  ctx: RequestContext = {},
  options: { withDetails?: boolean } = { withDetails: true },
): Promise<Order | null> {
  const withDetails = options.withDetails !== false;
  // ONE statement for the order and (withDetails) its items, history, payment and delivery — it was
  // six queries in a row (~2 s on the hosted pooler for every admin order page and tracking page)
  const row = await getDb({ restaurantId }).queryOne<Row>(
    { ...ctx, restaurantId },
    `select ${ORDER_DETAIL_SELECT}${withDetails ? `, ${ORDER_RELATIONS_JSON}` : ""}
       from orders o
       left join restaurant1s l on l.id = o.location_id
       left join delivery_zones dz on dz.id = o.delivery_zone_id
      where o.restaurant_id = $1 and o.order_number = $2`,
    [restaurantId, orderNumber],
  );
  if (!row) return null;
  return withDetails ? applyOrderRelations(mapOrder(row), row) : mapOrder(row);
}

/**
 * Privileged lookup for the holder of a valid signed order-access token (the link
 * in a notification email). RLS cannot prove ownership from another device, so the
 * caller has already verified the token and passes the order id it names; the
 * restaurant and order number must match as well.
 */
export async function getOrderForAccessGrant(
  restaurantId: string,
  orderNumber: string,
  orderId: string,
  options: { withDetails?: boolean } = { withDetails: true },
): Promise<Order | null> {
  const withDetails = options.withDetails !== false;
  const db = getDb({ restaurantId });
  return db.write({ restaurantId, actor: "order-access-link" }, async (tx) => {
    const row = await tx.queryOne<Row>(
      `select ${ORDER_DETAIL_SELECT}${withDetails ? `, ${ORDER_RELATIONS_JSON}` : ""}
         from orders o
         left join restaurant1s l on l.id = o.location_id
         left join delivery_zones dz on dz.id = o.delivery_zone_id
        where o.id = $1 and o.restaurant_id = $2 and o.order_number = $3`,
      [orderId, restaurantId, orderNumber],
    );
    if (!row) return null;
    return withDetails ? applyOrderRelations(mapOrder(row), row) : mapOrder(row);
  });
}

export async function getOrderById(
  orderId: string,
  ctx: RequestContext,
  options: { withDetails?: boolean } = { withDetails: true },
): Promise<Order | null> {
  const withDetails = options.withDetails !== false;
  const row = await getDb(ctx).queryOne<Row>(
    ctx,
    `select ${ORDER_DETAIL_SELECT}${withDetails ? `, ${ORDER_RELATIONS_JSON}` : ""}
       from orders o
       left join restaurant1s l on l.id = o.location_id
       left join delivery_zones dz on dz.id = o.delivery_zone_id
      where o.id = $1`,
    [orderId],
  );
  if (!row) return null;
  return withDetails ? applyOrderRelations(mapOrder(row), row) : mapOrder(row);
}

/** Active orders for the kitchen display, oldest first (FIFO). */
export async function listKitchenOrders(restaurantId: string, ctx: RequestContext, locationId: string | null = null): Promise<Order[]> {
  // ONE statement whatever the number of tickets: it used to read each order's items with two more
  // queries, one order after another (~0.7 s per active order on the hosted pooler, every 20 s refresh)
  const rows = await getDb({ restaurantId }).query<Row>(
    { ...ctx, restaurantId },
    `select ${ORDER_DETAIL_SELECT}, ${ORDER_ITEMS_JSON}
       from orders o
       left join restaurant1s l on l.id = o.location_id
       left join delivery_zones dz on dz.id = o.delivery_zone_id
      where o.restaurant_id = $1 and o.status in ('pending','confirmed','preparing','ready')
        -- WhatsApp checkout: not a ticket until the customer confirmed sending it (or staff moved it on)
        and not (o.source = 'whatsapp' and o.status = 'pending' and o.whatsapp_sent_at is null)
        and ${branchFilter("o", "$2")}
      order by o.created_at asc
      limit 60`,
    [restaurantId, locationId],
  );
  return rows.map((row) => {
    const order = mapOrder(row);
    order.items = itemsFromJson(row.item_rows);
    return order;
  });
}

export async function listCustomerOrders(
  customerId: string,
  ctx: RequestContext,
  limit = 20,
  locationId: string | null = null,
): Promise<OrderSummary[]> {
  const db = getDb(ctx);
  const rows = await db.read({ ...ctx, customerId }, async (tx) =>
    tx.query<Row>(
      `select o.id, o.source, o.whatsapp_sent_at, o.order_number, o.status, o.order_type, o.customer_name, o.customer_phone, o.total, o.currency,
              o.payment_status, o.payment_method, o.created_at,
              (select coalesce(sum(oi.quantity),0) from order_items oi where oi.order_id = o.id) as item_count,
              (select coalesce(json_agg(oi.item_name order by oi.position, oi.created_at), '[]'::json) from order_items oi where oi.order_id = o.id) as item_preview
         from orders o
        where o.customer_id = $1 and ${branchFilter("o", "$3")}
        order by o.created_at desc
        limit $2`,
      [customerId, limit, locationId],
    ),
  );
  return rows.map((row) => ({
    id: str(row.id),
    source: toOrderSource(row.source),
      whatsappSentAt: row.whatsapp_sent_at ? new Date(String(row.whatsapp_sent_at)).toISOString() : null,
    orderNumber: str(row.order_number),
    status: str(row.status) as OrderStatus,
    orderType: str(row.order_type) as OrderType,
    customerName: str(row.customer_name),
    customerPhone: str(row.customer_phone),
    total: toMoney(str(row.total)),
    currency: str(row.currency),
    paymentStatus: str(row.payment_status) as OrderSummary["paymentStatus"],
    paymentMethod: str(row.payment_method) as PaymentMethod,
    createdAt: new Date(String(row.created_at)).toISOString(),
    itemCount: num(row.item_count),
    itemPreview: Array.isArray(row.item_preview) ? (row.item_preview as string[]) : [],
  }));
}

/**
 * Status update. The allowed-transition rule lives in the database trigger
 * (app.order_transition_allowed) and is mirrored in ORDER_STATUS_RANK, so an
 * invalid jump fails in both layers and is recorded in order_status_history.
 */
/** What a status change reports back: nobody needs the whole order (pages re-read it to render). */
export interface OrderStatusChange {
  id: string;
  orderNumber: string;
  status: OrderStatus;
}

/**
 * Moves an order to `status` in ONE statement (plus one more only when a `note` is given). The database
 * does the rest in the same transaction: `enforce_order_status_transition` refuses an invalid move,
 * `record_order_status` writes the history row, `enqueue_order_notification` queues the customer's
 * email/push, `notify_order_change` wakes live tracking, and the delivery/customer-stats triggers follow.
 * It used to re-read the order's items and history afterwards (three more round trips, ~1 s) and return
 * them; no caller used them.
 */
export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  ctx: RequestContext,
  options: { note?: string | null; cancelReason?: string | null } = {},
): Promise<OrderStatusChange> {
  const db = getDb(ctx);
  return db.write(ctx, async (tx) => {
    const row = await tx.queryOne<Row>(
      `update orders set
         status = $2::order_status,
         cancel_reason = case when $2 = 'cancelled' then coalesce($3, cancel_reason) else cancel_reason end
       where id = $1
         -- this runs as app_service (no RLS): keep the caller to their restaurant and, for branch staff,
         -- their branch — an order id from elsewhere is "not found" (0029's guard is the backstop)
         and restaurant_id = coalesce(app.current_restaurant_id(), restaurant_id)
         and app.can_access_location(restaurant_id, location_id)
       returning id, order_number, status`,
      [orderId, status, options.cancelReason ?? null],
    );
    if (!row) throw errors.notFound("Order");
    if (options.note) {
      // the history row is inserted by the trigger above, so it is only visible to a later statement
      await tx.query(
        `update order_status_history set note = $2
          where id = (select id from order_status_history where order_id = $1 order by created_at desc limit 1)`,
        [orderId, options.note],
      );
    }
    return { id: str(row.id), orderNumber: str(row.order_number), status: str(row.status) as OrderStatus };
  });
}

/**
 * Several orders, each to its own target status, in ONE statement (the orders list's bulk action). Same guards as
 * `updateOrderStatus` per row; an order whose move is no longer allowed (someone else already moved it, or it is
 * finished) is skipped instead of failing the batch, so the caller reports "n of m". The status triggers (history,
 * notification outbox, live tracking NOTIFY) fire per row exactly as for a single change.
 */
export async function updateOrderStatuses(
  changes: readonly { orderId: string; status: OrderStatus }[],
  ctx: RequestContext,
): Promise<OrderStatusChange[]> {
  if (changes.length === 0) return [];
  const db = getDb(ctx);
  return db.write(ctx, async (tx) => {
    const rows = await tx.query<Row>(
      `update orders o set status = v.status
         from unnest($1::uuid[], $2::order_status[]) as v(id, status)
        where o.id = v.id
          and o.status <> v.status
          and app.order_transition_allowed(o.status, v.status)
          and o.restaurant_id = coalesce(app.current_restaurant_id(), o.restaurant_id)
          and app.can_access_location(o.restaurant_id, o.location_id)
       returning o.id, o.order_number, o.status`,
      [changes.map((c) => c.orderId), changes.map((c) => c.status)],
    );
    return rows.map((row) => ({ id: str(row.id), orderNumber: str(row.order_number), status: str(row.status) as OrderStatus }));
  });
}

/** Status counters used by the admin dashboard and order tabs. */
export async function countOrdersByStatus(
  restaurantId: string,
  ctx: RequestContext,
  locationId: string | null = null,
): Promise<Record<OrderStatus, number>> {
  const db = getDb({ restaurantId });
  const rows = await db.read({ ...ctx, restaurantId }, async (tx) =>
    tx.query<Row>(
      `select status, count(*) as count from orders o where o.restaurant_id = $1 and ${branchFilter("o", "$2")} group by status`,
      [restaurantId, locationId],
    ),
  );
  const counts = {
    pending: 0, confirmed: 0, preparing: 0, ready: 0, out_for_delivery: 0, completed: 0, cancelled: 0,
  } as Record<OrderStatus, number>;
  for (const row of rows) counts[str(row.status) as OrderStatus] = num(row.count);
  return counts;
}

export async function listRecentOrders(
  restaurantId: string,
  ctx: RequestContext,
  limit = 8,
  locationId: string | null = null,
): Promise<OrderSummary[]> {
  const result = await listOrders(restaurantId, { page: 1, pageSize: limit, locationId: locationId ?? undefined }, ctx);
  return result.rows;
}

export interface OrderActivityEvent {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  /** created_at === updated_at (to the second): this row is a brand-new order, not a status change */
  isNew: boolean;
  updatedAt: string;
}

/**
 * Rows touched since `sinceIso`, for the admin's order-sound polling (no SSE/LISTEN infra for a
 * multi-order staff feed exists yet — see KitchenAutoRefresh's own comment; this is the same
 * poll-don't-push tradeoff, just for "did anything change" instead of a full page refresh).
 *
 * `now` is the database's own `statement_timestamp()` — fixed the instant THIS statement began, in the
 * same statement/snapshot as the `orders` read — not a timestamp stamped by the app server after the
 * round trip. An order that commits in the gap between "the query ran" and "the app server got the
 * response and called `new Date()`" (measured ~0.35s per round trip on the hosted pooler — see section
 * 17's performance notes) used to be silently and PERMANENTLY dropped: the next poll's cursor had
 * already moved past it. Reproduced 2026-10-10 with a script placing a real order against the live dev
 * DB while an admin tab polled: the order's `updated_at` landed before a poll's app-stamped `now`, so no
 * later poll's `updated_at > since` ever matched it again — no chime, no badge, no list update, ever,
 * until a manual reload (which reads fresh, not through this cursor at all). `statement_timestamp()`
 * cannot be later than the snapshot this same statement's `orders` scan used, so it can never skip past
 * a row that scan did not (and could not) yet see.
 */
export async function listOrderActivitySince(
  restaurantId: string,
  sinceIso: string,
  ctx: RequestContext,
  locationId: string | null = null,
): Promise<{ events: OrderActivityEvent[]; now: string }> {
  const db = getDb({ restaurantId });
  const row = await db.read({ ...ctx, restaurantId }, async (tx) =>
    tx.queryOne<Row>(
      `select statement_timestamp() as server_now, coalesce(json_agg(activity order by activity.updated_at asc), '[]') as rows
         from (
           select id, order_number, status, updated_at, (updated_at = created_at) as is_new
             from orders o
            where o.restaurant_id = $1 and o.updated_at > $2::timestamptz and ${branchFilter("o", "$3")}
            order by o.updated_at asc
            limit 50
         ) activity`,
      [restaurantId, sinceIso, locationId],
    ),
  );
  const rows = (row?.rows as unknown as Row[] | undefined) ?? [];
  return {
    events: rows.map((activityRow) => ({
      id: str(activityRow.id),
      orderNumber: str(activityRow.order_number),
      status: str(activityRow.status) as OrderStatus,
      isNew: Boolean(activityRow.is_new),
      updatedAt: new Date(String(activityRow.updated_at)).toISOString(),
    })),
    now: new Date(String(row?.server_now)).toISOString(),
  };
}

/**
 * Updates the `payments` row AND `orders.payment_status` together — they used to drift apart
 * (this function only touched `payments`, so nothing else in the app — order lists, the SSE/live
 * tracking trigger, the admin payment filter — ever saw the result of a call here; it was dead
 * code until the JazzCash return callback started using it, which is what surfaced this).
 */
export async function setOrderPaymentStatus(
  orderId: string,
  status: "pending" | "authorized" | "paid" | "failed" | "refunded" | "cancelled",
  ctx: RequestContext,
  options: { transactionId?: string | null; failureReason?: string | null; expectedStatus?: string } = {},
): Promise<boolean> {
  const db = getDb(ctx);
  return db.write(ctx, async (tx) => {
    // `expectedStatus`: only if the payment is still what the caller saw (two staff clicking at once: the second
    // changes nothing and is told so). Going back to unpaid/failed clears paid_at; refunded_at only on a refund.
    const updated = await tx.query(
      `update payments set
         status = $2::payment_status,
         transaction_id = coalesce($3, transaction_id),
         failure_reason = coalesce($4, failure_reason),
         paid_at = case when $2 = 'paid' then now() when $2 in ('pending', 'failed') then null else paid_at end,
         refunded_at = case when $2 = 'refunded' then now() else refunded_at end
       where order_id = $1 and ($5::payment_status is null or status = $5::payment_status)
       returning id`,
      [orderId, status, options.transactionId ?? null, options.failureReason ?? null, options.expectedStatus ?? null],
    );
    if (options.expectedStatus && updated.length === 0) return false;
    await tx.query(`update orders set payment_status = $2::payment_status where id = $1`, [orderId, status]);
    return true;
  });
}

/** Recomputes a reorder cart payload from a past order (server-side prices). */
export async function buildReorderLines(orderId: string, ctx: RequestContext): Promise<{ menuItemId: string; variantId: string | null; quantity: number; addons: { addonId: string; quantity: number }[] }[]> {
  const db = getDb(ctx);
  return db.read(ctx, async (tx) => {
    const items = await tx.query<Row>(`select * from order_items where order_id = $1 order by position, created_at`, [orderId]);
    const addons = items.length
      ? await tx.query<Row>(`select * from order_item_addons where order_item_id = any($1::uuid[]) order by position, created_at`, [items.map((row) => str(row.id))])
      : [];
    return items.map((item) => ({
      menuItemId: str(item.menu_item_id),
      variantId: item.variant_id ? str(item.variant_id) : null,
      quantity: num(item.quantity, 1),
      addons: addons
        .filter((addon) => str(addon.order_item_id) === str(item.id) && addon.menu_addon_id)
        .map((addon) => ({ addonId: str(addon.menu_addon_id), quantity: num(addon.quantity, 1) })),
    }));
  });
}

export async function sumOrderTotals(items: { lineTotal: string }[]): Promise<string> {
  return toMoney(sumMoney(items.map((item) => dec(item.lineTotal))));
}

// ─── WhatsApp checkout lifecycle (0044) ────────────────────────────────────────────────────────────────────

/**
 * The customer's "Yes, I sent it": only for a pending, unconfirmed WhatsApp order still inside the send window.
 * Ownership is proven by the caller (findVisitorOrder); runs privileged and scoped to the order's restaurant.
 */
export async function markWhatsAppOrderSent(orderId: string, restaurantId: string, windowMinutes: number): Promise<boolean> {
  const db = getDb({ restaurantId });
  const row = await db.write({ restaurantId, userId: null }, (tx) =>
    tx.queryOne<Row>(
      `update orders set whatsapp_sent_at = now()
        where id = $1 and restaurant_id = $2 and source = 'whatsapp' and status = 'pending'
          and whatsapp_sent_at is null and created_at > now() - make_interval(mins => $3::int)
       returning id`,
      [orderId, restaurantId, windowMinutes],
    ),
  );
  return Boolean(row);
}

/**
 * Cancels WhatsApp orders that were never confirmed sent: past the send window ("Not sent on WhatsApp"), and — when
 * `phone` is given — every other still-unconfirmed one from that phone (the customer started over: "Replaced by a newer
 * WhatsApp order"). One statement; the status triggers record history as usual (their notifications are skipped for
 * WhatsApp orders). Returns how many were cancelled.
 */
export async function cancelUnsentWhatsAppOrders(
  restaurantId: string,
  options: { windowMinutes: number; notSentReason: string; replacedReason: string; phone?: string | null; keepOrderId?: string | null },
): Promise<number> {
  const db = getDb({ restaurantId });
  const rows = await db.write({ restaurantId, userId: null, actor: "WhatsApp checkout" }, (tx) =>
    tx.query<Row>(
      `update orders set
         status = 'cancelled'::order_status,
         cancel_reason = case when created_at <= now() - make_interval(mins => $2::int) then $3 else $4 end
        where restaurant_id = $1 and source = 'whatsapp' and status = 'pending' and whatsapp_sent_at is null
          and (created_at <= now() - make_interval(mins => $2::int)
               or ($5::text is not null and customer_phone = $5 and id <> coalesce($6::uuid, '00000000-0000-0000-0000-000000000000'::uuid)))
       returning id`,
      [restaurantId, options.windowMinutes, options.notSentReason, options.replacedReason, options.phone ?? null, options.keepOrderId ?? null],
    ),
  );
  return rows.length;
}

