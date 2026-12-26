import { ORDER_TYPES, PAYMENT_METHOD_ORDER_TYPES, WHATSAPP_PAYMENT_METHODS, type OrderType, type PaymentMethod } from "@/shared/contract/enums";
import type { Restaurant } from "@/shared/contract/models";
import { enabledOrderTypes } from "@/shared/ordering";
import { config, isPaymentProviderConfigured } from "@/server/config";
import type { RequestContext } from "@/server/context";
import { errors } from "@/server/errors";
import { effectiveOnlineProvider, entitledPaymentMethods } from "@/shared/feature-access";
import { getPaymentProvider, type PaymentIntentResult } from "@/server/integrations/payments";
import { signOrderAccessToken } from "@/server/auth/tokens";
import { createOrder, getOrderForAccessGrant, setOrderPaymentStatus } from "@/server/repositories/orders";
import type { PlaceOrderInput } from "@/server/validation/checkout";
import type { Tray } from "@/shared/tray";
import { assertTrayOrderable } from "./cart";
import { expireUnsentWhatsAppOrders, resolveWhatsAppNumber } from "./whatsapp-checkout";

/**
 * Checkout (a signed-in account, or a guest who verified the checkout email via the OTP modal —
 * either way `requireVerifiedEmail` is enforced inside `createOrder`, never trusted from the browser).
 *
 * The browser sends customer details and choices, and its tray cookie names the items: every price,
 * discount, fee, tax figure, availability flag and coupon is recomputed inside `createOrder` — the
 * one database transaction of the whole ordering flow — before the order row is written.
 */

export interface PlaceOrderResult {
  orderNumber: string;
  requiresOnlinePayment: boolean;
  /** WhatsApp checkout: the browser goes to the order page, which hands the order to the restaurant's WhatsApp */
  whatsapp?: boolean;
  /** Set only when `requiresOnlinePayment`: how the browser gets to the gateway's own page. */
  payment?:
    | { kind: "redirect"; redirectUrl: string } // a plain GET (Stripe Checkout)
    | { kind: "form"; formAction: string; formFields: Record<string, string> }; // a POST-redirect (JazzCash's HCP)
}

export async function placeOrder(
  restaurant: Restaurant,
  tray: Tray,
  input: PlaceOrderInput,
  visitor: RequestContext,
  /**
   * `rememberGuestOrder`: stores a guest's signed order-access token (the delivery layer sets a cookie);
   * `customerCity`: the city of the location chosen on the storefront (its cookie), for the pickup / dine-in rule
   */
  hooks: { rememberGuestOrder?: (token: string) => Promise<void>; customerCity?: string | null } = {},
): Promise<PlaceOrderResult> {
  assertTrayOrderable(restaurant, { ...tray, orderType: input.orderType });
  if (input.orderType === "delivery" && !input.addressLine1) {
    throw errors.validation("Please add a delivery address.", { field: "addressLine1" });
  }
  const whatsappCheckout = restaurant.checkoutMode === "whatsapp";
  if (whatsappCheckout) {
    // refuse BEFORE the order exists: an order nobody can send to the restaurant would just sit there
    if (!(await resolveWhatsAppNumber(restaurant, tray.locationId))) {
      throw errors.custom("ORDERING_DISABLED", "This restaurant is not taking WhatsApp orders right now. Please call them instead.");
    }
  } else if (!input.email) {
    // the standard checkout verifies an email (OTP / account) and sends updates there; only WhatsApp skips it
    throw errors.validation("Please enter your email address.", { field: "email" });
  }

  // ONE transaction does everything: the signed-in customer's own row (locked; its saved mobile and
  // email win over the form, a first mobile is stored on it, its email must be verified), every tray
  // line re-priced from the live menu, zone, coupon limits, and the order rows themselves.
  const isDineIn = input.orderType === "dine_in";
  const { order, requiresOnlinePayment, customer, replayed } = await createOrder(
    {
      restaurantId: restaurant.id,
      lines: tray.lines,
      locationId: tray.locationId,
      orderType: input.orderType,
      customer: {
        fullName: input.fullName,
        phone: input.phone,
        email: input.email || null,
      },
      accountCustomerId: visitor.customerId ?? null,
      sessionEpoch: visitor.sessionEpoch ?? 0,
      saveAccountPhone: Boolean(visitor.customerId),
      // Guests verify too now (the checkout OTP modal), not just accounts — createOrder checks it
      // against whichever row the order resolves to (the account, or the phone-keyed guest row).
      requireVerifiedEmail: true,
      address: isDineIn
        ? null
        : {
            line1: input.addressLine1 || "",
            line2: input.addressLine2 || null,
            area: input.area || null,
            city: input.city || null,
            postalCode: input.postalCode || null,
            latitude: input.latitude ?? null,
            longitude: input.longitude ?? null,
          },
      deliveryZoneId: input.deliveryZoneId || null,
      tableNumber: input.tableNumber || null,
      guests: input.guests ?? null,
      // seated (a table from the QR code) needs no arrival time; ordered ahead does
      scheduledFor: isDineIn && !input.tableNumber ? input.arrivalAt || null : null,
      customerCity: hooks.customerCity ?? null,
      paymentMethod: input.paymentMethod,
      // only the code the checkout page showed as applied (it drops one that stopped applying)
      couponCode: input.couponCode || null,
      tipAmount: input.tipAmount || null,
      notes: input.notes || null,
      customerId: visitor.customerId ?? null,
      userId: visitor.userId ?? null,
      actor: input.fullName,
      idempotencyKey: input.idempotencyKey ?? null,
      expectedTotal: input.expectedTotal ?? null,
    },
    { customerId: visitor.customerId ?? null },
  );
  const phone = order.customerPhone || input.phone;
  const email = customer.email || input.email || null;
  // A guest's only proof of owning this order: handed to the caller (a cookie) right after it commits,
  // before anything below can throw — an online payment that cannot start still leaves a viewable order.
  if (!visitor.customerId && hooks.rememberGuestOrder) {
    await hooks.rememberGuestOrder(
      await signOrderAccessToken({ orderId: order.id, restaurantId: restaurant.id, orderNumber: order.orderNumber }),
    );
  }

  if (order.source === "whatsapp") {
    // the customer started over: their older still-unsent WhatsApp orders are replaced by this one (and stale ones expire)
    if (!replayed) await expireUnsentWhatsAppOrders(restaurant.id, { phone: order.customerPhone, keepOrderId: order.id });
    return { orderNumber: order.orderNumber, requiresOnlinePayment: false, whatsapp: true };
  }
  if (!requiresOnlinePayment) return { orderNumber: order.orderNumber, requiresOnlinePayment };
  // a retried checkout whose order is already paid (or refunded) must not start another payment
  if (replayed && order.paymentStatus !== "pending" && order.paymentStatus !== "failed") {
    return { orderNumber: order.orderNumber, requiresOnlinePayment: false };
  }

  // A failed intent must never fail an order that is already committed — the order stays
  // `pending`/unpaid (same as an unpaid cash order) and the customer can retry or contact the
  // restaurant, instead of losing the order they already placed over a gateway hiccup.
  try {
    const provider = getPaymentProvider(input.paymentMethod, effectiveOnlineProvider(restaurant.settings.payments.onlineProvider, restaurant.entitlements));
    const intent: PaymentIntentResult = await provider.createIntent({
      restaurantId: restaurant.id,
      orderId: order.id,
      orderNumber: order.orderNumber,
      amount: order.total,
      currency: order.currency,
      method: input.paymentMethod,
      // the same phone / email the order was saved with (the account's own when signed in), not the browser's
      customer: { name: input.fullName, phone, email },
      // provider.id, not the payment method, picks the return path — each gateway's callback route
      returnUrl: `${config.app.siteUrl}/checkout/pay/${provider.id}`,
      cancelUrl: `${config.app.siteUrl}/checkout`,
    });
    if (intent.formAction && intent.formFields) {
      return { orderNumber: order.orderNumber, requiresOnlinePayment, payment: { kind: "form", formAction: intent.formAction, formFields: intent.formFields } };
    }
    if (intent.redirectUrl) {
      return { orderNumber: order.orderNumber, requiresOnlinePayment, payment: { kind: "redirect", redirectUrl: intent.redirectUrl } };
    }
    return { orderNumber: order.orderNumber, requiresOnlinePayment };
  } catch (error) {
    await setOrderPaymentStatus(order.id, "failed", visitor, {
      failureReason: error instanceof Error ? error.message : "Could not start the online payment.",
    }).catch(() => {});
    throw errors.custom(
      "PAYMENT_UNAVAILABLE",
      "Your order was placed, but online payment could not be started. Please contact the restaurant or choose cash.",
    );
  }
}

/**
 * Applies a gateway's verified payment result to an already-placed order — JazzCash's `pp_ReturnURL`
 * callback and Stripe's return route + webhook all call this. Only ever changes `payment_status`/the
 * `payments` row — never `orders.status`, which stays a staff-driven state machine (section 5 rule
 * 4): a successful online payment still waits for staff to `confirm` the order, same as a cash order.
 * Idempotent (a resolved payment is left alone), so both a return-URL confirmation and a later
 * webhook confirmation for the same order — Stripe recommends running both — are safe together.
 */
export async function confirmOnlinePayment(
  restaurantId: string,
  orderNumber: string,
  orderId: string,
  outcome: { success: boolean; transactionId: string | null; failureReason: string | null },
): Promise<void> {
  const ctx: RequestContext = { restaurantId };
  const order = await getOrderForAccessGrant(restaurantId, orderNumber, orderId);
  if (!order) throw errors.notFound("Order");
  // Idempotent on a retried/duplicated callback: a failure only resolves a pending payment, and a verified
  // success resolves a pending OR failed one (money was taken; an earlier "could not start the payment" or a
  // failed first attempt must not leave a paid order showing as failed). Nothing overwrites a paid one.
  const current = order.payment?.status ?? "pending";
  if (outcome.success ? current !== "pending" && current !== "failed" : current !== "pending") return;
  await setOrderPaymentStatus(orderId, outcome.success ? "paid" : "failed", ctx, {
    transactionId: outcome.transactionId,
    failureReason: outcome.failureReason,
  });
}

export interface CheckoutOptions {
  orderTypes: OrderType[];
  paymentMethods: PaymentMethod[];
}

/**
 * What the checkout form may offer. Online payment is only listed when the
 * restaurant enabled it AND a provider is configured server-side — a fake
 * successful payment is never recorded.
 */
export function getCheckoutOptions(restaurant: Restaurant, orderType?: OrderType): CheckoutOptions {
  const { features, settings } = restaurant;
  const onlineProvider = effectiveOnlineProvider(settings.payments.onlineProvider, restaurant.entitlements);
  // WhatsApp checkout offers the cash methods only, whatever the owner's Payments settings say (createOrder agrees)
  const offered = restaurant.checkoutMode === "whatsapp" ? WHATSAPP_PAYMENT_METHODS : settings.payments.enabledMethods;
  const enabled = entitledPaymentMethods(offered, restaurant.entitlements).filter((method) => {
    // "wallet" (JazzCash) is gated exactly like "card_online" (Stripe) — both need the restaurant's
    // chosen online provider to actually be configured server-side, or the option would show at
    // checkout and then fail (or worse, silently record an unpaid order as if payment were possible).
    if (method === "card_online" || method === "wallet") {
      if (
        !features.onlinePayments ||
        onlineProvider === "none" ||
        !isPaymentProviderConfigured(onlineProvider)
      ) {
        return false;
      }
    } else if (method === "bank_transfer" && !features.onlinePayments) {
      return false;
    }
    // "Cash on delivery" only makes sense for a delivery order, a terminal/cash-at-counter payment
    // only for pickup/dine-in, etc. — see PAYMENT_METHOD_ORDER_TYPES.
    if (orderType && !PAYMENT_METHOD_ORDER_TYPES[method].includes(orderType)) return false;
    return true;
  }) as PaymentMethod[];

  return {
    orderTypes: enabledOrderTypes(features, ORDER_TYPES),
    paymentMethods: enabled.length ? enabled : ["cash"],
  };
}
