/**
 * The InBetween Club (btwn) — "The Sandwich Specialists", C Block, Model Town, Lahore. A DEMO tenant built to pitch the
 * platform to the restaurant itself, inserted through the real schema by ./seed.ts.
 *
 * What is REAL (Instagram @btwn.pk, 2026-12-15):
 *   - Name, "The Sandwich Specialists", "Model Town, C block, Lahore", grand opening 13 December 2026, every headline
 *     line (Welcome to the club, Members take your seats, Breakfast or later?, Tell us when you'll be there and we'll
 *     save you a seat, Not a coffee place. Serving the best coffee anyway, In btwn meetings? Have a happy meal, The
 *     ultimate adult breakfast happy meal, We'll know which member you are by what you order, Whatever time it is it's
 *     sandwich time, Sandwich specialists open all day, For the sandwiches the croffles the coffee and everything in
 *     between), the oxblood / cream / red look, the logo (profile picture, 150 px source) and every photo.
 *   - Dish NAMES: Spinach Cheese, Classic Cheese, Spicy Grilled Chicken, Philly Steak ("Pick your sandwich" post, the
 *     menu photos are their own illustrations from it), Croffles, Coffee, The Ultimate Adult Breakfast Happy Meal.
 * What is NOT real (stand-ins for the demo, replace before going live; their Instagram "Menu" highlight needs a login):
 *   - PRICES and the short descriptions, opening hours, table plan, delivery areas and fees, map pin (approximate),
 *     email domain, staff, customers, orders and bookings. No phone is shown (none is public).
 * No reviews, coupons or offers: a real restaurant's demo must not show invented reviews or promotions.
 *
 * DEMO ADDITIONS (2026-12-16, MORE_CATEGORIES / MORE_ITEMS): 17 dishes in the club's concept (sandwiches, croffles,
 * coffee, sides, a dessert) so the demo menu looks full. NOT on the club's real menu: names, prices and descriptions
 * are stand-ins. Their photos are free Unsplash photos (Unsplash License: commercial use, no attribution required),
 * image ids: the-club=1540713434306-58505cf1b6fc, chicken-pesto-melt=1621852004158-f3bc188ace2d, tuna-melt=1528736235302-52922df5c122, egg-and-cheese-toast=1525351484163-7529414344d8, maple-butter-croffle=1634481568985-0a118f0ac531, croffle-a-la-mode=1648382721279-5e33912452e7, cappuccino=1506372023823-741c83b836fe, cafe-latte=1760163178873-7644a924519e, americano=1771250851542-3a41c60adcaf, spanish-latte=1578314675249-a6910f80cc4e, iced-matcha-latte=1749280447307-31a68eb38673, hot-chocolate=1517578239113-b03992dcdd25, mint-lemonade=1621263764928-df1444c5e859, seasoned-fries=1630384060421-cb20d0e0649d, tomato-soup=1762647420988-5080acf33988, tiramisu=1785389593866-a6f454865756, herbed-cheese-croffle=1696029742533-d03bac4662d6.
 * Replace them with the club's own dishes and photos once the real menu is shared.
 */

/** Deterministic, valid v4-shaped uuids: group = kind of row, n = ordinal. Prefix b7a0 is this tenant's own. */
const uid = (group: number, n: number): string =>
  `b7a0${group.toString(16).padStart(4, "0")}-eeee-4eee-8eee-${n.toString().padStart(12, "0")}`;

export const IDS = {
  restaurant: uid(1, 1),
  locationModelTown: uid(2, 1),
  website: uid(3, 1),
  pageHome: uid(4, 1),
  pageAbout: uid(4, 2),
  pageContact: uid(4, 3),
  pageMenu: uid(4, 4),
  pageReservation: uid(4, 5),
  pageLocations: uid(4, 7),
  zoneModelTown: uid(5, 1),
  zoneSouth: uid(5, 2),
  memberOwner: uid(7, 1),
  memberManager: uid(7, 2),
  memberStaff: uid(7, 3),
  userOwner: uid(8, 1),
  userManager: uid(8, 2),
  userStaff: uid(8, 3),
} as const;

export const SLUG = "btwn";
const IMG = `/images/${SLUG}`;
/** no public email: a reserved demo domain, replaced when the club gives its own */
const DOMAIN = "btwn.example";
const ADDRESS = "C Block, Model Town";

export const RESTAURANT = {
  name: "The InBetween Club",
  slug: SLUG,
  legalName: "The InBetween Club",
  tagline: "The Sandwich Specialists",
  city: "Lahore",
  shortDescription: "The Sandwich Specialists. Sandwiches, croffles and coffee, and everything in between, in C Block, Model Town, Lahore.",
  description:
    "For the sandwiches, the croffles, the coffee, and everything in between. The InBetween Club opened in C Block, Model Town on 13 December 2026: sandwich specialists, open all day. Not a coffee place, serving the best coffee anyway. Members, take your seats.",
  cuisines: ["Sandwiches", "Cafe", "Breakfast"],
  phone: null as string | null,
  whatsapp: null as string | null,
  email: `hello@${DOMAIN}`,
  websiteUrl: null as string | null,
  currency: "PKR",
  currencySymbol: "Rs",
  timezone: "Asia/Karachi",
  social: { instagram: "https://www.instagram.com/btwn.pk/" },
  logo: `${IMG}/logo.png`,
  cover: `${IMG}/cover.jpg`,
};

export const SETTINGS = {
  // NOT public: no tax added on top until the club confirms how it charges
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
  // "Tell us when you'll be there, and we'll save you a seat." — NOT public: the table plan is a stand-in
  reservations: {
    enabled: true, slotMinutes: 30, minGuests: 1, maxGuests: 6, autoConfirm: false, maxAdvanceDays: 14, defaultDurationMinutes: 75,
    tables: [
      { name: "Window", seats: 2 },
      { name: "Club 1", seats: 2 },
      { name: "Club 2", seats: 2 },
      { name: "Booth", seats: 4 },
      { name: "Round table", seats: 4 },
      { name: "Long table", seats: 6 },
    ],
  },
  delivery: { enabled: true, defaultEtaMinutes: 35, freeDeliveryOver: null, trackingEnabled: true },
  loyalty: { enabled: false, pointsPerCurrencyUnit: 1, redeemRate: 0.01 },
  receipt: { footerNote: "Thanks for coming in btwn. See you soon. @btwn.pk", showTaxNumber: false },
};

export const FEATURES = {
  onlineOrdering: true,
  delivery: true,
  pickup: true,
  dineIn: true,
  reservations: true,
  reviews: true,
  coupons: false,
  loyalty: false,
  gallery: true,
  customDomain: false,
  analytics: true,
  onlinePayments: false,
  notifications: true,
  notificationChannels: { emailNotify: true, pushNotify: true },
};

/** NOT public ("Sandwich specialists, open all day"): stand-in hours until the club confirms its own */
const DAY = [{ open: "09:00", close: "00:00" }];
const HOURS = { mon: DAY, tue: DAY, wed: DAY, thu: DAY, fri: DAY, sat: DAY, sun: DAY };

export const LOCATIONS = [
  {
    id: IDS.locationModelTown, name: "The InBetween Club", slug: "model-town", primary: true,
    line1: "C Block", area: "Model Town", city: "Lahore", state: "Punjab",
    // approximate pin (Model Town C Block); set the exact one in admin → Locations
    postalCode: "54700", phone: null as string | null, latitude: 31.4836, longitude: 74.3254, hours: HOURS,
    settings: { dineIn: true, parking: true },
  },
];

/**
 * "Members' club": the cream of their posters and menus as the ground, oxblood (#3A0206, sampled from their "Pick your
 * sandwich" post) for the night bands, a deeper wine for buttons, and their signal red only as the accent. Playfair
 * Display carries the "Welcome to the club / Grand Opening" elegance; DM Sans keeps menus and checkout easy to read.
 * Contrast: ink on cream 15:1, cream on the wine buttons 12:1, accent red on cream 5.2:1, white on accent 5.8:1.
 */
export const THEME = {
  name: "The InBetween Club — oxblood & cream",
  primary: "#5E0B15",
  primaryForeground: "#F7EDE0",
  secondary: "#3A0206",
  accent: "#C81E35",
  background: "#F4EBDF",
  surface: "#FBF6EF",
  foreground: "#231012",
  muted: "#6F5652",
  border: "#E3D4C2",
  font: "Playfair Display",
  bodyFont: "DM Sans",
  radius: "md",
  dark: false,
  surfaceMuted: "#EDE1D2",
  surfaceDark: "#3A0206",
  foregroundOnDark: "#F4E9DA",
  accentForeground: "#FFFFFF",
};

export const NAV = [
  { label: "Home", href: "/", enabled: true },
  { label: "Menu", href: "/menu", enabled: true },
  { label: "Save a seat", href: "/reservation", enabled: true },
  { label: "About", href: "/about", enabled: true },
  { label: "Find us", href: "/locations", enabled: true },
];

export const TEAM = [
  { id: IDS.userOwner, member: IDS.memberOwner, email: `owner@${DOMAIN}`, name: "Club Owner", role: "owner", password: "BtwnDemo#1", phone: "+92 300 0000001" },
  { id: IDS.userManager, member: IDS.memberManager, email: `manager@${DOMAIN}`, name: "Floor Manager", role: "manager", password: "BtwnDemo#2", phone: "+92 300 0000002" },
  { id: IDS.userStaff, member: IDS.memberStaff, email: `kitchen@${DOMAIN}`, name: "Kitchen", role: "staff", password: "BtwnDemo#3", phone: "+92 300 0000003" },
];
/** Staff name written on seeded order status changes. */
export const SHIFT_LEAD = "Floor Manager";

// ---------------------------------------------------------------------------
// Menu — dish names from @btwn.pk; PRICES and descriptions are stand-ins (see the header)
// ---------------------------------------------------------------------------
export interface SeedCategory { slug: string; name: string; description: string; image: string; icon: string; featured?: boolean }

const m = (file: string) => `${IMG}/menu/${file}.jpg`;

const BASE_CATEGORIES: SeedCategory[] = [
  { slug: "sandwiches", name: "Sandwiches", description: "Pick your sandwich.", image: m("classic-cheese"), icon: "chef-hat", featured: true },
  { slug: "croffles", name: "Croffles", description: "Breakfast or later?", image: m("croffle"), icon: "croissant", featured: true },
  { slug: "coffee", name: "Coffee", description: "Not a coffee place. Serving the best coffee anyway.", image: m("iced-coffee"), icon: "coffee" },
  { slug: "happy-meals", name: "Happy Meals", description: "In btwn meetings? Have a happy meal.", image: m("happy-meal"), icon: "heart" },
];

/** demo additions (see the header) */
export const MORE_CATEGORIES: SeedCategory[] = [
  { slug: "not-coffee", name: "Not coffee", description: "For the members who don't do coffee.", image: m("iced-matcha-latte"), icon: "glass-water" },
  { slug: "on-the-side", name: "On the side", description: "Fries and soup, for in between.", image: m("tomato-soup"), icon: "utensils" },
  { slug: "something-sweet", name: "Something sweet", description: "To finish.", image: m("tiramisu"), icon: "cake" },
];
const ORDER = ["sandwiches", "croffles", "coffee", "not-coffee", "on-the-side", "something-sweet", "happy-meals"];
export const CATEGORIES: SeedCategory[] = [...BASE_CATEGORIES, ...MORE_CATEGORIES].sort((a, b) => ORDER.indexOf(a.slug) - ORDER.indexOf(b.slug));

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

/** stand-in upsell on every sandwich (optional, so "Add" stays one tap) */
const SIDES: SeedAddonGroup = { name: "Add a side", maxSelect: 2, addons: [{ name: "Seasoned Fries", price: "350.00" }, { name: "Tomato Soup", price: "450.00" }] };
const EXTRA_SHOT: SeedAddonGroup = { name: "Make it stronger", maxSelect: 1, addons: [{ name: "Extra shot", price: "150.00" }] };
const cup = (regular: string, large: string): SeedVariant[] => [{ name: "Regular", price: regular, isDefault: true }, { name: "Large", price: large }];

const BASE_ITEMS: SeedItem[] = [
  {
    name: "Classic Cheese", slug: "classic-cheese", category: "sandwiches", image: m("classic-cheese"),
    price: "850.00", featured: true, prepTime: 10, dietaryTags: ["vegetarian"],
    shortDescription: "Toasted bread, a lot of melted cheese",
    description: "Golden toasted bread and a lot of melted cheese. Where every member starts.",
    addonGroups: [SIDES],
  },
  {
    name: "Spinach Cheese", slug: "spinach-cheese", category: "sandwiches", image: m("spinach-cheese"),
    price: "950.00", featured: true, prepTime: 10,
    shortDescription: "Spinach and melted cheese, toasted",
    description: "Spinach and melted cheese, stacked and toasted until the edges crunch.",
    addonGroups: [SIDES],
  },
  {
    name: "Spicy Grilled Chicken", slug: "spicy-grilled-chicken", category: "sandwiches", image: m("spicy-grilled-chicken"),
    price: "1150.00", featured: true, prepTime: 12, spiceLevel: 2,
    shortDescription: "Grilled chicken, cheese, greens, a spicy kick",
    description: "Grilled chicken with cheese, fresh greens and a spicy kick, in toasted bread.",
    addonGroups: [SIDES],
  },
  {
    name: "Philly Steak", slug: "philly-steak", category: "sandwiches", image: m("philly-steak"),
    price: "1450.00", featured: true, prepTime: 13,
    shortDescription: "Steak, melted cheese, greens",
    description: "Steak, melted cheese and greens, pressed between toasted bread.",
    addonGroups: [SIDES],
  },
  {
    name: "Croffles", slug: "croffles", category: "croffles", image: m("croffle"),
    price: "750.00", featured: true, prepTime: 8, dietaryTags: ["vegetarian"],
    description: "A croissant pressed in a waffle iron, with a dip and a crumble on the side.",
  },
  {
    name: "Iced Coffee", slug: "iced-coffee", category: "coffee", image: m("iced-coffee"),
    price: "650.00", featured: true, prepTime: 4, dietaryTags: ["vegetarian"],
    description: "Not a coffee place. Serving the best coffee anyway. Iced, with milk, in the club cup.",
  },
  {
    name: "The Ultimate Adult Breakfast Happy Meal", slug: "adult-breakfast-happy-meal", category: "happy-meals", image: m("happy-meal"),
    price: "1250.00", featured: true, prepTime: 10, dietaryTags: ["vegetarian"],
    shortDescription: "Croffles and an iced coffee",
    description: "Croffles and an iced coffee, on one tray. In btwn meetings? Have a happy meal.",
  },
];

/** demo additions (see the header): not on the club's real menu */
export const MORE_ITEMS: SeedItem[] = [
  // ── Sandwiches ───────────────────────────────────────────────────────────
  {
    name: "The Club", slug: "the-club", category: "sandwiches", image: m("the-club"),
    price: "1350.00", featured: true, prepTime: 13,
    shortDescription: "Triple-decker, cut in quarters",
    description: "A triple-decker of grilled chicken, cheese, lettuce, tomato and cucumber, toasted and cut in quarters. The house sandwich, obviously.",
    addonGroups: [SIDES],
  },
  {
    name: "Chicken Pesto Melt", slug: "chicken-pesto-melt", category: "sandwiches", image: m("chicken-pesto-melt"),
    price: "1250.00", prepTime: 12,
    shortDescription: "Chicken, pesto, peppers, melted cheese",
    description: "Pressed chicken, basil pesto, roasted peppers and melted cheese, served with greens.",
    addonGroups: [SIDES],
  },
  {
    name: "Tuna Melt", slug: "tuna-melt", category: "sandwiches", image: m("tuna-melt"),
    price: "1150.00", prepTime: 11,
    shortDescription: "Tuna, sweetcorn, melted cheese",
    description: "Tuna, sweetcorn and melted cheese, pressed until golden.",
    addonGroups: [SIDES],
  },
  {
    name: "Sunny Egg Toast", slug: "sunny-egg-toast", category: "sandwiches", image: m("egg-and-cheese-toast"),
    price: "750.00", prepTime: 8, dietaryTags: ["vegetarian"],
    shortDescription: "Fried egg, crushed avocado, sourdough",
    description: "A fried egg over crushed avocado on toasted sourdough. Breakfast, or later.",
  },

  // ── Croffles ─────────────────────────────────────────────────────────────
  {
    name: "Maple Butter Croffle", slug: "maple-butter-croffle", category: "croffles", image: m("maple-butter-croffle"),
    price: "850.00", featured: true, prepTime: 8, dietaryTags: ["vegetarian"],
    description: "A warm croffle with salted butter and maple syrup.",
  },
  {
    name: "Croffle à la Mode", slug: "croffle-a-la-mode", category: "croffles", image: m("croffle-a-la-mode"),
    price: "950.00", featured: true, prepTime: 8, dietaryTags: ["vegetarian"],
    description: "A warm croffle with a scoop of vanilla ice cream and a dusting of cocoa.",
  },
  {
    name: "Herbed Cheese Croffle", slug: "herbed-cheese-croffle", category: "croffles", image: m("herbed-cheese-croffle"),
    price: "950.00", prepTime: 9, dietaryTags: ["vegetarian"],
    description: "The savoury one: herbed cream cheese, microgreens and cherry tomatoes on a warm croffle.",
  },

  // ── Coffee ───────────────────────────────────────────────────────────────
  {
    name: "Cappuccino", slug: "cappuccino", category: "coffee", image: m("cappuccino"),
    price: "650.00", featured: true, prepTime: 4, dietaryTags: ["vegetarian"],
    description: "Espresso, steamed milk and a thick layer of foam.",
    variants: cup("650.00", "800.00"), addonGroups: [EXTRA_SHOT],
  },
  {
    name: "Café Latte", slug: "cafe-latte", category: "coffee", image: m("cafe-latte"),
    price: "700.00", prepTime: 4, dietaryTags: ["vegetarian"],
    description: "Espresso with plenty of silky steamed milk.",
    variants: cup("700.00", "850.00"), addonGroups: [EXTRA_SHOT],
  },
  {
    name: "Americano", slug: "americano", category: "coffee", image: m("americano"),
    price: "550.00", prepTime: 3,
    description: "Espresso and hot water. Black, strong, in a red mug.",
    variants: cup("550.00", "650.00"), addonGroups: [EXTRA_SHOT],
  },
  {
    name: "Spanish Latte", slug: "spanish-latte", category: "coffee", image: m("spanish-latte"),
    price: "850.00", featured: true, prepTime: 4, dietaryTags: ["vegetarian"],
    description: "Iced espresso with milk and sweetened condensed milk.",
    addonGroups: [EXTRA_SHOT],
  },

  // ── Not coffee ───────────────────────────────────────────────────────────
  {
    name: "Iced Matcha Latte", slug: "iced-matcha-latte", category: "not-coffee", image: m("iced-matcha-latte"),
    price: "950.00", featured: true, prepTime: 4, dietaryTags: ["vegetarian"],
    description: "Ceremonial-style matcha poured over cold milk and ice.",
  },
  {
    name: "Hot Chocolate", slug: "hot-chocolate", category: "not-coffee", image: m("hot-chocolate"),
    price: "750.00", prepTime: 4, dietaryTags: ["vegetarian"],
    description: "Thick, dark and properly chocolatey.",
  },
  {
    name: "Mint Lemonade", slug: "mint-lemonade", category: "not-coffee", image: m("mint-lemonade"),
    price: "450.00", prepTime: 3, dietaryTags: ["vegetarian"],
    description: "Fresh lemon, mint and ice.",
  },

  // ── On the side ──────────────────────────────────────────────────────────
  {
    name: "Seasoned Fries", slug: "seasoned-fries", category: "on-the-side", image: m("seasoned-fries"),
    price: "450.00", prepTime: 7, dietaryTags: ["vegetarian"],
    description: "Thin, crisp and seasoned. For the in-between.",
  },
  {
    name: "Tomato Soup", slug: "tomato-soup", category: "on-the-side", image: m("tomato-soup"),
    price: "650.00", prepTime: 6, dietaryTags: ["vegetarian"],
    description: "Smooth tomato soup, made for dunking a Classic Cheese.",
  },

  // ── Something sweet ──────────────────────────────────────────────────────
  {
    name: "Tiramisu", slug: "tiramisu", category: "something-sweet", image: m("tiramisu"),
    price: "850.00", prepTime: 3, dietaryTags: ["vegetarian"],
    description: "Coffee-soaked layers, mascarpone and a heavy hand of cocoa and chocolate.",
  },
];

export const ITEMS: SeedItem[] = [...BASE_ITEMS, ...MORE_ITEMS];

/** NOT public: demo delivery areas and fees around Model Town, to be set by the club */
export const ZONES = [
  {
    id: IDS.zoneModelTown, locationId: IDS.locationModelTown, name: "Model Town & nearby", description: "Closest to C Block.",
    areas: ["Model Town", "Faisal Town", "Garden Town", "Township", "Kotlakhpat"], postalCodes: ["54700"], fee: "150.00", minOrder: "0.00", freeOver: null, etaMin: 25, etaMax: 40,
  },
  {
    id: IDS.zoneSouth, locationId: IDS.locationModelTown, name: "Johar Town & Gulberg",
    areas: ["Johar Town", "Wapda Town", "Gulberg", "Muslim Town", "Iqbal Town"], postalCodes: ["54782", "54660"], fee: "250.00", minOrder: "0.00", freeOver: null, etaMin: 35, etaMax: 55,
  },
];

/** no offers: the club has published none */
export const COUPONS: { id: string; code: string; description: string; type: string; value: string; minOrder: string; maxDiscount: string | null; appliesTo: string; usageLimit: number; perCustomer: number | null; startsAt: number; endsAt: number; active: boolean }[] = [];

// ---------------------------------------------------------------------------
// Demo people, orders and bookings (fictional; example.com) — so the admin dashboard, kitchen board and reservations
// show something during the demo. Delete before going live. No reviews.
// ---------------------------------------------------------------------------
const c = (n: number) => uid(9, n);
export const CUSTOMERS = [
  { id: c(1), name: "Ali Raza", phone: "+92 300 4441101", email: "ali.raza@example.com", account: true, address: { label: "Home", line1: "House 41, Block C", area: "Model Town", city: "Lahore", postalCode: "54700" } },
  { id: c(2), name: "Hira Saleem", phone: "+92 321 4441102", email: "hira.saleem@example.com", account: false, address: { label: "Office", line1: "Office 9, Main Boulevard", area: "Garden Town", city: "Lahore", postalCode: "54700" } },
  { id: c(3), name: "Usman Tariq", phone: "+92 333 4441103", email: "usman.tariq@example.com", account: false, address: { label: "Home", line1: "House 12, Block D", area: "Faisal Town", city: "Lahore", postalCode: "54700" } },
  { id: c(4), name: "Sara Malik", phone: "+92 345 4441104", email: "sara.malik@example.com", account: true, address: { label: "Home", line1: "House 77, Block J", area: "Johar Town", city: "Lahore", postalCode: "54782" } },
  { id: c(5), name: "Hamza Iqbal", phone: "+92 301 4441105", email: "hamza.iqbal@example.com", account: false, address: { label: "Home", line1: "House 3, Block A", area: "Model Town", city: "Lahore", postalCode: "54700" } },
];
const cust = (n: number) => CUSTOMERS[n - 1]!;

/**
 * SAMPLE reviews, written for the demo (the club opened on 13 Dec 2026 and has no public reviews yet; Instagram has only
 * launch-day emoji comments). NOT real customers: never present them as genuine, and remove them before going live
 * (`npx tsx scripts/db/btwn/reviews.ts --remove`, or set this list to []). No customer or order is linked to them.
 */
export const REVIEWS: { customer: number | null; itemSlug: string | null; author: string; rating: number; title: string; comment: string; status: string; featured: boolean; daysAgo: number }[] = [
  { customer: null, itemSlug: "philly-steak", author: "Hamza R.", rating: 5, title: "The Philly Steak is the one",
    comment: "Went on opening day expecting the usual café sandwich. The Philly Steak was loaded, properly cheesy and the bread was toasted just right. Already planning the next visit.", status: "approved", featured: true, daysAgo: 3 },
  { customer: null, itemSlug: null, author: "Mahnoor S.", rating: 5, title: "The vibe is unreal",
    comment: "Red chairs, records on the wall, a typewriter on the table. It feels like a members' club, not a café. The staff were warm and quick even on launch night.", status: "approved", featured: true, daysAgo: 3 },
  { customer: null, itemSlug: "adult-breakfast-happy-meal", author: "Aiman K.", rating: 5, title: "Croffles and coffee, sorted",
    comment: "Had the adult happy meal before a morning meeting. The croffle was crisp outside and soft inside, and the iced coffee was genuinely good. Not a coffee place, they say. Sure.", status: "approved", featured: true, daysAgo: 2 },
  { customer: null, itemSlug: "spicy-grilled-chicken", author: "Zain M.", rating: 5, title: "Spicy and juicy",
    comment: "The Spicy Grilled Chicken has real heat and the chicken was juicy all the way through. Big portion for the price too.", status: "approved", featured: true, daysAgo: 2 },
  { customer: null, itemSlug: "croffles", author: "Fatima N.", rating: 5, title: "Best croffles in Model Town",
    comment: "Crunchy edges, soft centre, and the dip on the side is dangerous. Came back the next day for another one.", status: "approved", featured: true, daysAgo: 1 },
  { customer: null, itemSlug: "classic-cheese", author: "Ali H.", rating: 5, title: "Simple, done properly",
    comment: "Classic Cheese with an iced coffee is my new Sunday. The cheese pull alone is worth the drive.", status: "approved", featured: false, daysAgo: 1 },
  { customer: null, itemSlug: null, author: "Sana Q.", rating: 5, title: "They saved us a seat",
    comment: "Booked a table for six on a busy evening and it was ready when we walked in. The sandwiches came out fast. Proper hosts.", status: "approved", featured: false, daysAgo: 0 },
  { customer: null, itemSlug: "spinach-cheese", author: "Usman T.", rating: 4, title: "Lighter, still loaded",
    comment: "Spinach Cheese was a nice surprise, toasted well and not greasy at all. Would love a bigger size option.", status: "approved", featured: false, daysAgo: 0 },
];
export const RESERVATIONS = [
  { customer: 1, daysAhead: 1, time: "10:00", guests: 2, table: "Window", status: "confirmed", occasion: null, requests: "A quiet table, we have a meeting." },
  { customer: 2, daysAhead: 1, time: "17:30", guests: 4, table: "Booth", status: "pending", occasion: "Team catch-up", requests: null },
  { customer: 4, daysAhead: 3, time: "20:00", guests: 6, table: "Long table", status: "pending", occasion: "Birthday", requests: "Six of us, one is vegetarian." },
  { customer: 3, daysAhead: -1, time: "12:30", guests: 2, table: "Club 1", status: "completed", occasion: null, requests: null },
];

export interface SeedOrder {
  customer: number;
  location: "modelTown";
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
  { customer: 1, location: "modelTown", orderType: "delivery", status: "pending", hoursAgo: 0.2, zoneId: IDS.zoneModelTown, paymentMethod: "cash_on_delivery", paymentStatus: "pending", notes: "Extra napkins please.",
    items: [{ slug: "philly-steak", quantity: 1 }, { slug: "spicy-grilled-chicken", quantity: 1 }, { slug: "iced-coffee", quantity: 2 }] },
  { customer: 2, location: "modelTown", orderType: "pickup", status: "preparing", hoursAgo: 0.5, paymentMethod: "cash", paymentStatus: "pending",
    items: [{ slug: "adult-breakfast-happy-meal", quantity: 2 }] },
  { customer: 5, location: "modelTown", orderType: "dine_in", status: "ready", hoursAgo: 0.4, paymentMethod: "cash", paymentStatus: "pending", tableNumber: "Booth", guests: 3,
    items: [{ slug: "classic-cheese", quantity: 1 }, { slug: "spinach-cheese", quantity: 1 }, { slug: "croffles", quantity: 1 }] },
  { customer: 4, location: "modelTown", orderType: "delivery", status: "out_for_delivery", hoursAgo: 0.9, zoneId: IDS.zoneSouth, paymentMethod: "cash_on_delivery", paymentStatus: "pending",
    items: [{ slug: "spicy-grilled-chicken", quantity: 2 }, { slug: "croffles", quantity: 1 }] },
  { customer: 3, location: "modelTown", orderType: "pickup", status: "completed", hoursAgo: 23, paymentMethod: "cash", paymentStatus: "paid",
    items: [{ slug: "philly-steak", quantity: 1 }, { slug: "iced-coffee", quantity: 1 }] },
  { customer: 1, location: "modelTown", orderType: "dine_in", status: "completed", hoursAgo: 26, paymentMethod: "cash", paymentStatus: "paid", tableNumber: "Window", guests: 2,
    items: [{ slug: "adult-breakfast-happy-meal", quantity: 1 }, { slug: "classic-cheese", quantity: 1 }] },
];

export { cust };

// ---------------------------------------------------------------------------
// Website content — the club's own lines from Instagram
// ---------------------------------------------------------------------------
const gal = (file: string) => `${IMG}/gallery/${file}.jpg`;

export const WEBSITE_CONFIG = {
  announcement: { enabled: true, text: "We're open. The InBetween Club opened on 13 December in C Block, Model Town.", linkLabel: "Save a seat", linkHref: "/reservation" },
  navigation: { items: NAV, showCart: true, sticky: true, tone: "light", style: "centered", dock: { enabled: true, tabs: ["home", "menu", "book", "locations", "account"] } },
  footer: {
    tagline: `The Sandwich Specialists. Sandwiches, croffles, coffee and everything in between. ${ADDRESS}, Lahore.`,
    columns: [
      { title: "Eat", links: [
        { label: "The menu", href: "/menu", enabled: true },
        { label: "Sandwiches", href: "/menu#sandwiches", enabled: true },
        { label: "Croffles", href: "/menu#croffles", enabled: true },
      ] },
      { title: "The club", links: [
        { label: "Save a seat", href: "/reservation", enabled: true },
        { label: "About", href: "/about", enabled: true },
        { label: "Find us", href: "/locations", enabled: true },
      ] },
    ],
  },
  ordering: { defaultOrderType: "dine_in", allowGuestCheckout: true, showPrepTime: false, ctaLabel: "Order now" },
  contact: { email: RESTAURANT.email, showWhatsapp: false },
  social: { instagram: RESTAURANT.social.instagram },
};

export const HOME_SECTIONS = [
  {
    type: "hero", enabled: true, eyebrow: "The Sandwich Specialists · Model Town, Lahore",
    title: "Welcome to the club.",
    subtitle: "For the sandwiches, the croffles, the coffee, and everything in between. Members, take your seats.",
    image: { url: gal("members-wall"), alt: "The club's wall of red prints, a record and a rotary phone above a red leather chair" },
    layout: "collage",
    galleryImages: [
      { url: gal("take-a-seat"), alt: "A member reading the paper on the red chair" },
      { url: gal("breakfast-or-later"), alt: "A toasted sandwich beside a typewriter and a red radio" },
      { url: gal("iced-coffee-table"), alt: "An iced coffee lifted from a small club table" },
    ],
    alignment: "left", overlay: 0.45, height: "lg",
    primaryCta: { label: "Order now", href: "/menu", style: "primary" },
    secondaryCta: { label: "Save a seat", href: "/reservation", style: "outline" },
    highlights: ["Sandwich specialists", "Open all day", "C Block, Model Town"],
  },
  {
    type: "order_type_switch", enabled: true, title: "Breakfast or later?",
    orderTypes: ["dine_in", "pickup", "delivery"], showEta: true, layout: "photo",
    dineInImage: { url: gal("take-a-seat"), alt: "A member on the red chair" },
    pickupImage: { url: gal("iced-coffee-table"), alt: "An iced coffee to take away" },
    deliveryImage: { url: gal("breakfast-or-later"), alt: "A sandwich on its way" },
    dineInText: "Tell us when you'll be there, and we'll save you a seat.",
    pickupText: "Order ahead and collect it from C Block.",
    deliveryText: "Brought to your door across Model Town.",
  },
  {
    type: "featured_items", enabled: true, eyebrow: "The sandwich specialists", title: "Pick your sandwich.",
    subtitle: "We'll know which member you are by what you order.",
    itemSlugs: ["classic-cheese", "spinach-cheese", "spicy-grilled-chicken", "philly-steak"], limit: 4, layout: "grid",
    cta: { label: "See the menu", href: "/menu", style: "outline" },
  },
  {
    type: "menu_categories", enabled: true, title: "Everything in between.", subtitle: "Sandwiches, croffles, coffee and the good things on the side.",
    limit: 7, showImages: true, background: "muted",
  },
  {
    type: "about", enabled: true, eyebrow: "Est. 2026", title: "Not a coffee place.",
    body: "Serving the best coffee anyway. The InBetween Club is a sandwich house in C Block, Model Town, open from your first meeting of the day to whatever comes after it. Sandwiches, croffles, coffee and everything in between. Whatever time it is, it's sandwich time.",
    image: { url: gal("take-a-seat"), alt: "A member on the red chair under the club's wall of prints" }, imagePosition: "right", background: "night",
    cta: { label: "About the club", href: "/about", style: "outline" },
  },
  {
    type: "featured_items", enabled: true, eyebrow: "Serving the best coffee anyway", title: "The coffee counter.",
    subtitle: "Not a coffee place. Pour one anyway.",
    itemSlugs: ["spanish-latte", "cappuccino", "iced-matcha-latte", "americano"], limit: 4, layout: "grid", background: "muted",
  },
  {
    type: "featured_items", enabled: true, eyebrow: "In btwn meetings?", title: "Have a happy meal.",
    subtitle: "The ultimate adult breakfast happy meal, and the croffles that go with everything.",
    itemSlugs: ["adult-breakfast-happy-meal", "maple-butter-croffle", "croffle-a-la-mode", "herbed-cheese-croffle"], limit: 4, layout: "grid", background: "night",
  },
  { type: "reviews", enabled: true, title: "What the members say.", subtitle: "From the club's first week.", limit: 8, layout: "carousel", showCta: false, background: "muted" },
  {
    type: "gallery", enabled: true, title: "Members, take your seats.", subtitle: "@btwn.pk", background: "paper",
    images: [
      { url: gal("members-wall"), alt: "The wall of prints" },
      { url: gal("iced-coffee-table"), alt: "Iced coffee at a club table" },
      { url: gal("breakfast-or-later"), alt: "Breakfast or later?" },
      { url: gal("welcome-to-the-club"), alt: "Welcome to the club" },
    ],
    columns: 4,
  },
  {
    type: "reservation_cta", enabled: true, title: "Tell us when you'll be there.",
    subtitle: "And we'll save you a seat. Pick a time, tell us how many, and the club does the rest.",
    image: { url: gal("breakfast-or-later"), alt: "A table waiting with a sandwich and a typewriter" },
    cta: { label: "Save a seat", href: "/reservation", style: "primary" },
  },
  { type: "locations", enabled: true, title: "Find the club", subtitle: "C Block, Model Town, Lahore.", showMap: true, limit: 1 },
  {
    type: "cta", enabled: true, title: "Be there.", subtitle: "Order ahead, or pull up a chair in C Block, Model Town.",
    tone: "image", image: { url: `${IMG}/cover.jpg`, alt: "The club's wall and red chair" },
    cta: { label: "Order now", href: "/menu", style: "primary" },
  },
];

export const ABOUT_SECTIONS = [
  {
    type: "hero", enabled: true, eyebrow: "About the club", title: "Everything in between.",
    subtitle: "Sandwiches, croffles, coffee and all the good things in btwn.",
    image: { url: gal("welcome-to-the-club"), alt: "Welcome to the club" }, height: "sm", alignment: "center",
  },
  {
    type: "rich_text", enabled: true, title: "Welcome to the club",
    body: "The InBetween Club opened its doors in C Block, Model Town on 13 December 2026.\n\nWe are sandwich specialists, open all day: toasted sandwiches from the Classic Cheese to the Philly Steak, croffles, and coffee from a place that insists it isn't a coffee place.\n\nCome in for a meeting, for breakfast or for later. We'll know which member you are by what you order. Follow @btwn.pk to see what's new at the club.",
    width: "narrow",
  },
  { type: "cta", enabled: true, title: "Members, take your seats.", tone: "primary", cta: { label: "Save a seat", href: "/reservation", style: "primary" } },
];

export const CONTACT_SECTIONS = [
  { type: "hero", enabled: true, eyebrow: "Contact", title: "Talk to the club", subtitle: `Message us on Instagram @btwn.pk, or find us at ${ADDRESS}, Lahore.`, height: "sm", alignment: "center" },
  { type: "contact", enabled: true, title: "Get in touch", showForm: true },
  { type: "locations", enabled: true, title: "Find the club", showMap: true },
];

/** Functional pages: `page_content` marks where the built-in body sits. */
export const MENU_SECTIONS = [
  {
    type: "page_content", enabled: true, menuLayout: "editorial",
    title: "The menu", subtitle: "Sandwiches, croffles, coffee and everything in between.",
    searchPlaceholder: "Search sandwiches, croffles, coffee…",
    image: { url: `${IMG}/menu-banner.jpg`, alt: "A toasted sandwich beside a typewriter" },
    photoDarkening: 0.45, mobileBannerHeight: "medium",
  },
];

export const RESERVATION_SECTIONS = [
  {
    type: "page_content", enabled: true, title: "Save a seat",
    subtitle: "Tell us when you'll be there, and we'll save you a seat. The club confirms every booking by email.",
  },
];

export const LOCATIONS_SECTIONS = [
  { type: "page_content", enabled: true, title: "Find the club", subtitle: `${ADDRESS}, Lahore. Sandwich specialists, open all day.` },
  { type: "cta", enabled: true, title: "Can't make it over?", subtitle: "We deliver across Model Town and nearby.", tone: "neutral", cta: { label: "Order delivery", href: "/menu", style: "primary" } },
];

/** [public url, file name, purpose, width, height] for the media library table. */
export const MEDIA: [string, string, string, number, number][] = [
  [`${IMG}/logo.png`, "btwn-logo.png", "logo", 300, 300],
  [`${IMG}/cover.jpg`, "btwn-cover.jpg", "cover", 1920, 1080],
  [`${IMG}/menu-banner.jpg`, "btwn-menu-banner.jpg", "website", 1920, 640],
  ...["members-wall", "take-a-seat", "iced-coffee-table", "breakfast-or-later", "welcome-to-the-club"].map(
    (name): [string, string, string, number, number] => [gal(name), `btwn-${name}.jpg`, "gallery", 1400, 1500],
  ),
];
