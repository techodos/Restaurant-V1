/**
 * EDGE Smash Burgers — smash burgers, chicken burgers and loaded fries, Nishat Commercial, DHA Phase 6, Karachi.
 * A DEMO tenant built to pitch the platform to the restaurant itself, inserted through the real schema by ./seed.ts.
 *
 * What is REAL (public sources, 2026-11-04):
 *   - Instagram @edgeburgers: name, "No tables. No waiting. Just smash.", "Takeaway & Delivery Only", 6:30 PM – 12:00 AM,
 *     Shop No. 1, Plot 13-C, Nishat Lane 9, DHA Phase 6, phone 0309 2433343, #SmashingOnTheEdge, post lines
 *     ("Crispy edges, juicy beef, and melted cheese.", "Not your regular burger. This is an EDGE thing",
 *     "All roads lead to the Edge", "Meet Char'd. Smoky, bold…"), the black / white / cheese-orange look, every photo.
 *   - edgesmashburgers.com (their current Indolj ordering site): logo file, every category, the category banner lines
 *     (THE SMASH LINE, CHICKEN, SHARPENED, OVERLOADED, STRAIGHT UP FRIES, COOL DOWN), dish names, descriptions,
 *     prices, item photos, "Make It A Meal" (+Rs 450 fries & drink), fries sizes, the drink choice.
 * What is NOT real (stand-ins for the demo, replace before going live):
 *   - Map pin (approximate), delivery areas and fees, email domain, staff, customers, orders.
 * No reviews, no coupons, no announcement: a real restaurant's demo must not show invented reviews or offers.
 */

/** Deterministic, valid v4-shaped uuids: group = kind of row, n = ordinal. Prefix ed6e is this tenant's own. */
const uid = (group: number, n: number): string =>
  `ed6e${group.toString(16).padStart(4, "0")}-eeee-4eee-8eee-${n.toString().padStart(12, "0")}`;

export const IDS = {
  restaurant: uid(1, 1),
  locationNishat: uid(2, 1),
  website: uid(3, 1),
  pageHome: uid(4, 1),
  pageAbout: uid(4, 2),
  pageContact: uid(4, 3),
  pageMenu: uid(4, 4),
  pageLocations: uid(4, 7),
  zoneDha: uid(5, 1),
  zoneClifton: uid(5, 2),
  memberOwner: uid(7, 1),
  memberManager: uid(7, 2),
  memberStaff: uid(7, 3),
  userOwner: uid(8, 1),
  userManager: uid(8, 2),
  userStaff: uid(8, 3),
} as const;

export const SLUG = "edge";
const IMG = `/images/${SLUG}`;
/** the restaurant's own number from Instagram */
const PHONE = "+92 309 2433343";
/** no public email: a reserved demo domain, replaced when the restaurant gives its own */
const DOMAIN = "edge.example";
const ADDRESS = "Shop 1, Plot 13-C, Nishat Lane 9, DHA Phase 6";

export const RESTAURANT = {
  name: "EDGE Smash Burgers",
  slug: SLUG,
  legalName: "EDGE Smash Burgers",
  tagline: "No tables. No waiting. Just smash.",
  city: "Karachi",
  shortDescription: "Smash burgers, sharpened chicken and loaded fries. Takeaway and delivery from Nishat Commercial, DHA Phase 6.",
  description:
    "Crispy edges, juicy beef and melted cheese. EDGE smashes every patty to order on the flat-top, stacks chicken crispy or chargrilled, and loads the fries. No tables, no waiting: order for delivery or pick up from Nishat Lane 9, DHA Phase 6.",
  cuisines: ["Burgers", "Fast Food"],
  phone: PHONE,
  whatsapp: PHONE,
  email: `hello@${DOMAIN}`,
  websiteUrl: null as string | null,
  currency: "PKR",
  currencySymbol: "Rs",
  timezone: "Asia/Karachi",
  social: { instagram: "https://www.instagram.com/edgeburgers/" },
  logo: `${IMG}/logo.png`,
  cover: `${IMG}/cover.jpg`,
};

export const SETTINGS = {
  // their menu prices are final (no tax added on top on their current site)
  tax: { enabled: false, rate: 0, included: true, applyOnDeliveryFee: false, label: "Tax" },
  serviceFee: { enabled: false, rate: 0, orderTypes: ["dine_in"] },
  ordering: {
    onlineOrderingEnabled: true,
    minimumOrderAmount: 0,
    maxAdvanceDays: 1,
    allowScheduledOrders: true,
    preparationTimeMinutes: 15,
    packagingCharge: 0,
    requirePhoneVerification: false,
  },
  payments: { enabledMethods: ["cash_on_delivery", "cash"], onlineProvider: "none", payAtStoreEnabled: true },
  // takeaway & delivery only
  reservations: {
    enabled: false, slotMinutes: 30, minGuests: 1, maxGuests: 6, autoConfirm: false, maxAdvanceDays: 7, defaultDurationMinutes: 60, tables: [],
  },
  delivery: { enabled: true, defaultEtaMinutes: 35, freeDeliveryOver: null, trackingEnabled: true },
  loyalty: { enabled: false, pointsPerCurrencyUnit: 1, redeemRate: 0.01 },
  receipt: { footerNote: "Smashing on the edge. Tag us @edgeburgers", showTaxNumber: false },
};

export const FEATURES = {
  onlineOrdering: true,
  delivery: true,
  pickup: true,
  dineIn: false,
  reservations: false,
  reviews: false,
  coupons: false,
  loyalty: false,
  gallery: true,
  customDomain: false,
  analytics: true,
  onlinePayments: false,
  notifications: true,
  notificationChannels: { emailNotify: true, pushNotify: true },
};

/** from the Instagram bio: 6:30 PM – 12:00 AM */
const OPEN = [{ open: "18:30", close: "00:00" }];
const HOURS = { mon: OPEN, tue: OPEN, wed: OPEN, thu: OPEN, fri: OPEN, sat: OPEN, sun: OPEN };

export const LOCATIONS = [
  {
    id: IDS.locationNishat, name: "EDGE Nishat", slug: "nishat", primary: true,
    line1: ADDRESS, area: "DHA Phase 6", city: "Karachi", state: "Sindh",
    // approximate pin (Nishat Commercial); set the exact one in admin → Locations
    postalCode: "75500", phone: PHONE, latitude: 24.8019, longitude: 67.0606, hours: HOURS,
    settings: { dineIn: false, parking: false },
  },
];

/**
 * EDGE's own look: the black of the shop, posts and wrapper sleeves, white type, and the cheese orange of the
 * melting "D" (#FEA201, sampled from their logo file) as the accent, on a warm wrapper-paper ground so the food
 * photos breathe. Black Ops One = the chamfered block face of their wordmark and menu banners (headlines in CAPS).
 */
export const THEME = {
  name: "Smashing on the edge — black & cheese",
  primary: "#0F0E0E",
  primaryForeground: "#FFFFFF",
  secondary: "#0F0E0E",
  accent: "#FEA201",
  background: "#F6F2EC",
  surface: "#FFFFFF",
  foreground: "#0F0E0E",
  muted: "#5F5A55",
  border: "#E4DDD3",
  font: "Black Ops One",
  bodyFont: "Poppins",
  radius: "lg",
  dark: false,
  surfaceMuted: "#EFE9E0",
  surfaceDark: "#0F0E0E",
  foregroundOnDark: "#FFFFFF",
  accentForeground: "#0F0E0E",
};

export const NAV = [
  { label: "Home", href: "/", enabled: true },
  { label: "Menu", href: "/menu", enabled: true },
  { label: "About", href: "/about", enabled: true },
  { label: "Find us", href: "/locations", enabled: true },
  { label: "Contact", href: "/contact", enabled: true },
];

export const TEAM = [
  { id: IDS.userOwner, member: IDS.memberOwner, email: `owner@${DOMAIN}`, name: "EDGE Owner", role: "owner", password: "EdgeDemo#1", phone: PHONE },
  { id: IDS.userManager, member: IDS.memberManager, email: `manager@${DOMAIN}`, name: "Shift Manager", role: "manager", password: "EdgeDemo#2", phone: "+92 300 0000002" },
  { id: IDS.userStaff, member: IDS.memberStaff, email: `kitchen@${DOMAIN}`, name: "Kitchen", role: "staff", password: "EdgeDemo#3", phone: "+92 300 0000003" },
];
/** Staff name written on seeded order status changes. */
export const SHIFT_LEAD = "Shift Manager";

// ---------------------------------------------------------------------------
// Menu — every name, description, price and photo as on edgesmashburgers.com
// ---------------------------------------------------------------------------
export interface SeedCategory { slug: string; name: string; description: string; image: string; icon: string; featured?: boolean }

const m = (file: string) => `${IMG}/menu/${file}.jpg`;

export const CATEGORIES: SeedCategory[] = [
  { slug: "smash-burgers", name: "Smash Burgers", description: "The smash line. Two patties, crispy edges.", image: m("edge-smash-burger"), icon: "beef", featured: true },
  { slug: "chicken-burgers", name: "Chicken Burgers", description: "Chicken, sharpened. Crispy or chargrilled.", image: m("chard-burger"), icon: "drumstick", featured: true },
  { slug: "loaded-fries", name: "Loaded Fries", description: "Overloaded.", image: m("beef-loaded-fries"), icon: "flame", featured: true },
  { slug: "classic-fries", name: "Classic Fries", description: "Straight up fries.", image: m("classic-fries"), icon: "utensils" },
  { slug: "drinks", name: "Drinks", description: "Cool down.", image: m("soft-drinks"), icon: "cup-soda" },
];

export interface SeedVariant { name: string; price: string; isDefault?: boolean }
export interface SeedAddonGroup {
  name: string; isRequired?: boolean; minSelect?: number; maxSelect?: number;
  addons: { name: string; price: string; isDefault?: boolean; maxQuantity?: number }[];
}
export interface SeedItem {
  name: string; slug: string; category: string; image: string | null; price: string; compareAtPrice?: string;
  description: string; shortDescription?: string; prepTime: number; spiceLevel?: number;
  dietaryTags?: string[]; allergens?: string[]; featured?: boolean; calories?: number;
  variants?: SeedVariant[]; addonGroups?: SeedAddonGroup[];
}

/** EDGE's own "Make It A Meal" on every burger (optional, so "Add to Cart" still adds in one tap) */
const MEAL: SeedAddonGroup = { name: "Make it a meal", maxSelect: 1, addons: [{ name: "Classic Fries & Drink", price: "450.00" }] };

export const ITEMS: SeedItem[] = [
  // ── Smash Burgers ────────────────────────────────────────────────────────
  {
    name: "Edge Smash Burger", slug: "edge-smash-burger", category: "smash-burgers", image: m("edge-smash-burger"),
    price: "1199.00", featured: true, prepTime: 12, spiceLevel: 1,
    shortDescription: "Two smashed patties, double cheese, signature Edge sauce",
    description: "Two Smashed Beef Patties, Double Cheese, Caramelised Onions, Jalapeños, Pickles And Our Signature Edge Sauce, Finished With A Hint Of Chilli-Infused Tallow. Served In A Butter-Toasted Brioche Bun.",
    addonGroups: [MEAL],
  },
  {
    name: "Bad Habit Burger", slug: "bad-habit-burger", category: "smash-burgers", image: m("bad-habit-burger"),
    price: "1199.00", featured: true, prepTime: 12,
    shortDescription: "Two smashed patties, crispy onion rings, BBQ glaze",
    description: "Two Smashed Beef Patties Stacked With Crispy Onion Rings, Double Cheese, Jalapeños, Pickles, A Smoky BBQ Glaze And Our Bold Bad Habit Sauce. Served In A Butter-Toasted Brioche Bun.",
    addonGroups: [MEAL],
  },
  {
    name: "Inferno Burger", slug: "inferno-burger", category: "smash-burgers", image: m("inferno-burger"),
    price: "1250.00", featured: true, prepTime: 12, spiceLevel: 3,
    shortDescription: "Two smashed patties, beef bacon, fiery Inferno sauce",
    description: "Two Smashed Beef Patties, Double Cheese, Beef Bacon, Jalapeños, Pickles And Our Fiery Inferno Sauce, With A Hint Of Chilli-Infused Tallow. Served In A Butter-Toasted Brioche Bun.",
    addonGroups: [MEAL],
  },

  // ── Chicken Burgers ──────────────────────────────────────────────────────
  {
    name: "Edge Crispy Burger", slug: "edge-crispy-burger", category: "chicken-burgers", image: m("edge-crispy-burger"),
    price: "750.00", featured: true, prepTime: 11,
    shortDescription: "Crispy golden chicken, iceberg, creamy crispy mayo",
    description: "Crispy Golden Chicken, Iceberg Lettuce And Our Creamy Crispy Mayo. Served In A Butter-Toasted Brioche Bun.",
    addonGroups: [MEAL],
  },
  {
    name: "Rebel Burger", slug: "rebel-burger", category: "chicken-burgers", image: m("rebel-burger"),
    price: "799.00", featured: true, prepTime: 11, spiceLevel: 1,
    shortDescription: "Crispy chicken, melted cheese, signature Rebel sauce",
    description: "Crispy Chicken, Melted Cheese, Jalapeños, Pickles, Iceberg Lettuce And Our Signature Rebel Sauce. Served In A Butter-Toasted Brioche Bun.",
    addonGroups: [MEAL],
  },
  {
    name: "Char'd Burger", slug: "chard-burger", category: "chicken-burgers", image: m("chard-burger"),
    price: "899.00", featured: true, prepTime: 13, spiceLevel: 2,
    shortDescription: "Grilled chicken, chilli-infused oil, smoky Char'd sauce",
    description: "Grilled Chicken Brushed With Chilli-infused Oil, Fresh Tomato, Jalapeños, Pickles, Iceberg Lettuce And Our Smoky Chard Sauce. Served In A Butter-toasted Brioche Bun.",
    addonGroups: [MEAL],
  },

  // ── Loaded Fries ─────────────────────────────────────────────────────────
  {
    name: "Saucy Loaded Fries", slug: "saucy-loaded-fries", category: "loaded-fries", image: m("saucy-loaded-fries"),
    price: "699.00", prepTime: 8, dietaryTags: ["vegetarian"],
    description: "Golden Fries Loaded With Our Signature House Sauce And A Creamy, Tangy Kick.",
  },
  {
    name: "Chicken Loaded Fries", slug: "chicken-loaded-fries", category: "loaded-fries", image: m("chicken-loaded-fries"),
    price: "799.00", featured: true, prepTime: 9, spiceLevel: 1,
    description: "Golden Fries Topped With Grilled Chicken, Cheese Sauce, House Sauce, Jalapeños And Pickles.",
  },
  {
    name: "Beef Loaded Fries", slug: "beef-loaded-fries", category: "loaded-fries", image: m("beef-loaded-fries"),
    price: "799.00", featured: true, prepTime: 9, spiceLevel: 1,
    description: "Golden Fries Topped With Savoury Beef, Cheese Sauce, House Sauce, Jalapeños And Pickles.",
  },

  // ── Classic Fries ────────────────────────────────────────────────────────
  {
    name: "Classic Fries", slug: "classic-fries", category: "classic-fries", image: m("classic-fries"),
    price: "350.00", prepTime: 6, dietaryTags: ["vegetarian"],
    description: "Golden, Crispy Fries, Lightly Salted.",
    variants: [{ name: "Small", price: "350.00", isDefault: true }, { name: "Large", price: "450.00" }],
  },

  // ── Drinks ───────────────────────────────────────────────────────────────
  {
    name: "Soft Drinks", slug: "soft-drinks", category: "drinks", image: m("soft-drinks"),
    price: "170.00", prepTime: 1, description: "345ml",
    addonGroups: [{
      name: "Select your drink", isRequired: true, minSelect: 1, maxSelect: 1,
      addons: [
        { name: "Coca Cola", price: "0.00", isDefault: true },
        { name: "Fanta", price: "0.00" },
        { name: "Coke Zero", price: "0.00" },
        { name: "Sprite", price: "0.00" },
      ],
    }],
  },
];

/** NOT public: demo delivery areas and fees around Nishat Commercial, to be set by the restaurant */
export const ZONES = [
  {
    id: IDS.zoneDha, locationId: IDS.locationNishat, name: "DHA Phase 5–7", description: "Closest to the Nishat Lane 9 kitchen.",
    areas: ["DHA Phase 6", "DHA Phase 5", "DHA Phase 7", "Nishat Commercial", "Bukhari Commercial", "Ittehad Commercial"], postalCodes: ["75500"], fee: "150.00", minOrder: "0.00", freeOver: null, etaMin: 25, etaMax: 40,
  },
  {
    id: IDS.zoneClifton, locationId: IDS.locationNishat, name: "Clifton & DHA",
    areas: ["Clifton", "DHA Phase 2", "DHA Phase 4", "DHA Phase 8", "Badar Commercial", "Khayaban-e-Shahbaz"], postalCodes: ["75600"], fee: "250.00", minOrder: "0.00", freeOver: null, etaMin: 35, etaMax: 55,
  },
];

/** no offers: EDGE has published none */
export const COUPONS: { id: string; code: string; description: string; type: string; value: string; minOrder: string; maxDiscount: string | null; appliesTo: string; usageLimit: number; perCustomer: number | null; startsAt: number; endsAt: number; active: boolean }[] = [];

// ---------------------------------------------------------------------------
// Demo people and orders (fictional; example.com) — so the admin dashboard, kitchen board and reports show
// something during the demo. Delete before going live. No reviews, no reservations.
// ---------------------------------------------------------------------------
const c = (n: number) => uid(9, n);
export const CUSTOMERS = [
  { id: c(1), name: "Ali Raza", phone: "+92 300 4441101", email: "ali.raza@example.com", account: true, address: { label: "Home", line1: "House 12, Khayaban-e-Bukhari", area: "DHA Phase 6", city: "Karachi", postalCode: "75500" } },
  { id: c(2), name: "Hira Saleem", phone: "+92 321 4441102", email: "hira.saleem@example.com", account: false, address: { label: "Home", line1: "Flat 4B, Block 5", area: "Clifton", city: "Karachi", postalCode: "75600" } },
  { id: c(3), name: "Usman Tariq", phone: "+92 333 4441103", email: "usman.tariq@example.com", account: false, address: { label: "Office", line1: "Office 7, Ittehad Commercial", area: "DHA Phase 6", city: "Karachi", postalCode: "75500" } },
  { id: c(4), name: "Sara Malik", phone: "+92 345 4441104", email: "sara.malik@example.com", account: true, address: { label: "Home", line1: "House 140, Street 21", area: "DHA Phase 5", city: "Karachi", postalCode: "75500" } },
  { id: c(5), name: "Hamza Iqbal", phone: "+92 301 4441105", email: "hamza.iqbal@example.com", account: false, address: { label: "Home", line1: "House 9, Lane 3", area: "DHA Phase 7", city: "Karachi", postalCode: "75500" } },
];
const cust = (n: number) => CUSTOMERS[n - 1]!;

export const REVIEWS: { customer: number | null; itemSlug: string; author: string; rating: number; title: string; comment: string; status: string; featured: boolean; daysAgo: number }[] = [];
export const RESERVATIONS: { customer: number; daysAhead: number; time: string; guests: number; table: string | null; status: string; occasion: string | null; requests: string | null }[] = [];

export interface SeedOrder {
  customer: number;
  location: "nishat";
  orderType: "delivery" | "pickup" | "dine_in";
  status: "pending" | "confirmed" | "preparing" | "ready" | "out_for_delivery" | "completed" | "cancelled";
  hoursAgo: number;
  zoneId?: string;
  paymentMethod: "cash_on_delivery" | "cash" | "card_terminal";
  paymentStatus: "pending" | "paid" | "failed" | "cancelled";
  couponCode?: string;
  tableNumber?: string;
  guests?: number;
  notes?: string;
  items: { slug: string; quantity: number; variant?: string; addons?: string[] }[];
}

export const ORDERS: SeedOrder[] = [
  { customer: 1, location: "nishat", orderType: "delivery", status: "pending", hoursAgo: 0.2, zoneId: IDS.zoneDha, paymentMethod: "cash_on_delivery", paymentStatus: "pending", notes: "Extra napkins please.",
    items: [{ slug: "edge-smash-burger", quantity: 2, addons: ["Classic Fries & Drink"] }, { slug: "soft-drinks", quantity: 1, addons: ["Sprite"] }] },
  { customer: 2, location: "nishat", orderType: "delivery", status: "preparing", hoursAgo: 0.6, zoneId: IDS.zoneClifton, paymentMethod: "cash_on_delivery", paymentStatus: "pending",
    items: [{ slug: "inferno-burger", quantity: 1 }, { slug: "chard-burger", quantity: 1 }, { slug: "beef-loaded-fries", quantity: 1 }] },
  { customer: 3, location: "nishat", orderType: "pickup", status: "ready", hoursAgo: 0.4, paymentMethod: "cash", paymentStatus: "pending",
    items: [{ slug: "rebel-burger", quantity: 1 }, { slug: "classic-fries", quantity: 1, variant: "Large" }] },
  { customer: 4, location: "nishat", orderType: "delivery", status: "out_for_delivery", hoursAgo: 0.9, zoneId: IDS.zoneDha, paymentMethod: "cash_on_delivery", paymentStatus: "pending",
    items: [{ slug: "bad-habit-burger", quantity: 2 }, { slug: "chicken-loaded-fries", quantity: 1 }] },
  { customer: 5, location: "nishat", orderType: "delivery", status: "completed", hoursAgo: 23, zoneId: IDS.zoneDha, paymentMethod: "cash_on_delivery", paymentStatus: "paid",
    items: [{ slug: "edge-crispy-burger", quantity: 2 }, { slug: "saucy-loaded-fries", quantity: 1 }] },
  { customer: 1, location: "nishat", orderType: "pickup", status: "completed", hoursAgo: 49, paymentMethod: "cash", paymentStatus: "paid",
    items: [{ slug: "edge-smash-burger", quantity: 1 }, { slug: "classic-fries", quantity: 1 }] },
  { customer: 4, location: "nishat", orderType: "delivery", status: "cancelled", hoursAgo: 96, zoneId: IDS.zoneClifton, paymentMethod: "cash_on_delivery", paymentStatus: "cancelled", notes: "Customer cancelled — wrong address.",
    items: [{ slug: "chard-burger", quantity: 2 }] },
];

export { cust };

// ---------------------------------------------------------------------------
// Website content — headlines are EDGE's own lines from Instagram and their menu banners
// ---------------------------------------------------------------------------
const gal = (file: string) => `${IMG}/gallery/${file}.jpg`;

export const WEBSITE_CONFIG = {
  navigation: { items: NAV, showCart: true, sticky: true, tone: "light", style: "centered", dock: { enabled: true, tabs: ["home", "menu", "locations", "account"] } },
  footer: {
    tagline: `No tables. No waiting. Just smash. Takeaway & delivery, 6:30 PM – 12 AM. ${ADDRESS}, Karachi.`,
    columns: [
      { title: "Eat", links: [
        { label: "Full menu", href: "/menu", enabled: true },
        { label: "Smash burgers", href: "/menu#smash-burgers", enabled: true },
        { label: "Loaded fries", href: "/menu#loaded-fries", enabled: true },
      ] },
      { title: "EDGE", links: [
        { label: "About", href: "/about", enabled: true },
        { label: "Find us", href: "/locations", enabled: true },
        { label: "Contact", href: "/contact", enabled: true },
      ] },
    ],
  },
  ordering: { defaultOrderType: "delivery", allowGuestCheckout: true, showPrepTime: false, ctaLabel: "Order now" },
  contact: { email: RESTAURANT.email, showWhatsapp: true },
  social: { instagram: RESTAURANT.social.instagram },
};

export const HOME_SECTIONS = [
  {
    type: "hero", enabled: true, eyebrow: "Nishat Commercial · DHA Phase 6, Karachi",
    title: "NO TABLES. NO WAITING. JUST SMASH.",
    subtitle: "Crispy edges, juicy beef and melted cheese. Takeaway and delivery, 6:30 PM to midnight.",
    image: { url: `${IMG}/cover.jpg`, alt: "An EDGE smash burger held up in front of the orange D sign" },
    layout: "cinematic", alignment: "left", overlay: 0.55, height: "lg",
    primaryCta: { label: "Order now", href: "/menu", style: "primary" },
    secondaryCta: { label: "See the menu", href: "/menu", style: "outline" },
    highlights: ["Smashed to order", "Delivery or pickup", "6:30 PM – 12 AM"],
  },
  {
    type: "order_type_switch", enabled: true, title: "HOW DO YOU WANT IT?",
    orderTypes: ["delivery", "pickup"], showEta: true,
    deliveryText: "Hot to your door across DHA and Clifton.",
    pickupText: "Order ahead, grab it at Nishat Lane 9.",
  },
  {
    type: "featured_items", enabled: true, eyebrow: "Two patties. Crispy edges.", title: "THE SMASH LINE", subtitle: "Not your regular burger. This is an EDGE thing.",
    itemSlugs: ["edge-smash-burger", "bad-habit-burger", "inferno-burger"], limit: 3, layout: "grid",
    cta: { label: "Full menu", href: "/menu", style: "outline" },
  },
  {
    type: "featured_items", enabled: true, eyebrow: "Crispy or chargrilled", title: "CHICKEN, SHARPENED", subtitle: "Meet Char'd. Smoky, bold, and made to hit different.",
    itemSlugs: ["chard-burger", "rebel-burger", "edge-crispy-burger"], limit: 3, layout: "grid", background: "night",
  },
  {
    type: "menu_categories", enabled: true, title: "PICK YOUR SIDE", subtitle: "Smash burgers, chicken, loaded fries, fries and drinks.", limit: 5, showImages: true,
  },
  {
    type: "menu_preview", enabled: true, title: "OVERLOADED", subtitle: "Fries, loaded. Add a meal to any burger for Rs 450.",
    itemSlugs: ["beef-loaded-fries", "chicken-loaded-fries", "saucy-loaded-fries", "classic-fries"], limit: 4,
  },
  {
    type: "why_choose_us", enabled: true, title: "SMASHING ON THE EDGE",
    items: [
      { icon: "beef", title: "Smashed to order", description: "Two beef patties smashed thin on the flat-top for crispy edges and melted cheese." },
      { icon: "flame", title: "Chilli-infused tallow", description: "The Edge Smash and Inferno are finished with a hint of it. Char'd gets chilli oil." },
      { icon: "utensils", title: "Butter-toasted brioche", description: "Every burger, beef or chicken, in a butter-toasted brioche bun." },
      { icon: "truck", title: "Takeaway & delivery", description: "No tables, no waiting. Order for delivery or pick up from Nishat Lane 9." },
    ],
  },
  {
    type: "gallery", enabled: true, title: "LET'S SMASH", subtitle: "@edgeburgers · All roads lead to the Edge.",
    images: [
      { url: gal("the-d"), alt: "Edge Smash Burger under the D" },
      { url: gal("chard"), alt: "Char'd" },
      { url: gal("now-open-nishat"), alt: "Now open at Nishat" },
      { url: gal("find-us"), alt: "Find EDGE on the map" },
    ],
    columns: 4,
  },
  {
    type: "cta", enabled: true, title: "ALL ROADS LEAD TO THE EDGE", subtitle: "Order now for delivery, or pick up from Nishat Lane 9, DHA Phase 6.",
    tone: "image", image: { url: `${IMG}/hero.jpg`, alt: "A smash burger with beef bacon" },
    cta: { label: "Order now", href: "/menu", style: "primary" },
  },
];

export const ABOUT_SECTIONS = [
  {
    type: "hero", enabled: true, eyebrow: "About EDGE", title: "NOT YOUR REGULAR BURGER.",
    subtitle: "This is an EDGE thing.",
    image: { url: gal("now-open-nishat"), alt: "An EDGE smash burger" }, height: "sm", alignment: "center",
  },
  {
    type: "rich_text", enabled: true, title: "SMASHING ON THE EDGE",
    body: "Crispy edges, juicy beef, and melted cheese.\n\nEvery beef patty is smashed to order on the flat-top. Chicken comes crispy, or grilled and brushed with chilli-infused oil for the Char'd. Every burger lands in a butter-toasted brioche bun, and the fries come classic or overloaded.\n\nNo tables, no waiting: we're takeaway and delivery only, from Shop 1, Plot 13-C, Nishat Lane 9, DHA Phase 6, every day from 6:30 PM to midnight. Follow @edgeburgers to see what's coming off the flat-top.",
    width: "narrow",
  },
  { type: "cta", enabled: true, title: "ENOUGH READING. LET'S SMASH.", tone: "primary", cta: { label: "Order now", href: "/menu", style: "primary" } },
];

export const CONTACT_SECTIONS = [
  { type: "hero", enabled: true, eyebrow: "Contact", title: "TALK TO EDGE", subtitle: `Call or WhatsApp ${PHONE}, or pick up from ${ADDRESS}.`, height: "sm", alignment: "center" },
  { type: "contact", enabled: true, title: "Get in touch", showForm: true },
  { type: "locations", enabled: true, title: "FIND US", showMap: true },
];

/** Functional pages: `page_content` marks where the built-in body sits. The menu uses the phone-first product cards. */
export const MENU_SECTIONS = [
  {
    type: "page_content", enabled: true, menuLayout: "cards",
    title: "THE SMASH LINE", subtitle: "Smash burgers. Chicken. Loaded fries.",
    searchPlaceholder: "Search burgers, fries, drinks…",
    image: { url: `${IMG}/menu-banner.jpg`, alt: "An EDGE smash burger" },
    photoDarkening: 0.5, mobileBannerHeight: "medium",
  },
];

export const LOCATIONS_SECTIONS = [
  { type: "page_content", enabled: true, title: "THIS WAY TO EDGE", subtitle: `${ADDRESS}, Karachi. Takeaway & delivery, 6:30 PM – 12 AM.` },
  { type: "cta", enabled: true, title: "TOO FAR TO COME BY?", subtitle: "We deliver across DHA and Clifton.", tone: "neutral", cta: { label: "Order delivery", href: "/menu", style: "primary" } },
];

/** [public url, file name, purpose, width, height] for the media library table. */
export const MEDIA: [string, string, string, number, number][] = [
  [`${IMG}/logo.png`, "edge-logo.png", "logo", 600, 600],
  [`${IMG}/cover.jpg`, "edge-cover.jpg", "cover", 1920, 1080],
  [`${IMG}/hero.jpg`, "edge-hero.jpg", "hero", 1920, 1080],
  [`${IMG}/menu-banner.jpg`, "edge-menu-banner.jpg", "website", 1920, 640],
  ...["the-d", "chard", "now-open-nishat", "this-way-to-edge", "find-us"].map(
    (name): [string, string, string, number, number] => [gal(name), `edge-${name}.jpg`, "gallery", 1080, 1400],
  ),
];
