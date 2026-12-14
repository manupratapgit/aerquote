/**
 * Buyer item master for the demo: 30 MRO lines across 4 categories.
 * MPNs are real public manufacturer part numbers where mpn_verified is true (source_url points to a public listing).
 * Fasteners bought by DIN spec have no single manufacturer part number: those carry mpn_verified=false and no MPN.
 * Prices are our own plausible Indian B2B figures (INR ex-GST per base UoM), never copied from a website.
 */

export type Category = "Bearings and power transmission" | "Fasteners" | "Electrical and switchgear" | "Lubricants";

export interface PackOption {
  label: string; // "box of 200"
  unit: string; // "box"
  qty: number; // in base UoM
}

export interface CatalogItem {
  code: string; // buyer item code
  category: Category;
  manufacturer: string | null;
  mpn: string | null;
  mpn_verified: boolean;
  description: string;
  specs: Record<string, string>;
  uom_base: "piece" | "kg" | "litre";
  pack_options: PackOption[];
  /** How the RFx asks for it: base UoM or a named pack */
  rfx_uom: string;
  rfx_pack_qty: number; // base units per RFx UoM (1 when rfx_uom is the base)
  annual_qty: number; // in RFx UoM
  approved_alternates: { manufacturer: string; mpn: string }[];
  hsn: string;
  gst_rate: number;
  source_url: string | null;
  /** Last PO price, INR ex-GST per BASE UoM. Basis for every vendor price. */
  last_po_price: number;
  icon: "bearing" | "bolt" | "breaker" | "oilcan";
}

const BRG = "Bearings and power transmission" as const;
const FST = "Fasteners" as const;
const ELE = "Electrical and switchgear" as const;
const LUB = "Lubricants" as const;

export const CATALOG: CatalogItem[] = [
  // ---------------- Bearings and power transmission (8) ----------------
  {
    code: "NAC-BRG-0101", category: BRG, manufacturer: "SKF", mpn: "6205-2RSH/C3", mpn_verified: true,
    description: "Deep groove ball bearing, 25x52x15 mm, both sides sealed, C3 clearance",
    specs: { bore: "25 mm", od: "52 mm", width: "15 mm", seal: "2RSH contact seals both sides", clearance: "C3" },
    uom_base: "piece", pack_options: [{ label: "pack of 10", unit: "pack", qty: 10 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 6000, approved_alternates: [{ manufacturer: "Schaeffler FAG", mpn: "6205-2RSR-C3" }, { manufacturer: "NTN", mpn: "6205LLUC3" }],
    hsn: "84821011", gst_rate: 18, source_url: "https://www.skf.com/group/products/rolling-bearings/ball-bearings/deep-groove-ball-bearings/productid-6205-2RSH%2FC3",
    last_po_price: 248, icon: "bearing",
  },
  {
    code: "NAC-BRG-0102", category: BRG, manufacturer: "SKF", mpn: "6206-2Z/C3", mpn_verified: true,
    description: "Deep groove ball bearing, 30x62x16 mm, both sides shielded, C3 clearance",
    specs: { bore: "30 mm", od: "62 mm", width: "16 mm", seal: "2Z metal shields both sides", clearance: "C3" },
    uom_base: "piece", pack_options: [{ label: "pack of 10", unit: "pack", qty: 10 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 4000, approved_alternates: [{ manufacturer: "Schaeffler FAG", mpn: "6206-2Z-C3" }, { manufacturer: "NTN", mpn: "6206ZZC3" }],
    hsn: "84821011", gst_rate: 18, source_url: "https://www.skf.com/group/products/rolling-bearings/ball-bearings/deep-groove-ball-bearings/productid-6206-2Z%2FC3",
    last_po_price: 312, icon: "bearing",
  },
  {
    code: "NAC-BRG-0103", category: BRG, manufacturer: "SKF", mpn: "22210 E", mpn_verified: true,
    description: "Spherical roller bearing, 50x90x23 mm, cylindrical bore",
    specs: { bore: "50 mm", od: "90 mm", width: "23 mm", design: "E, two rows", bore_type: "cylindrical" },
    uom_base: "piece", pack_options: [], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 300, approved_alternates: [{ manufacturer: "Schaeffler FAG", mpn: "22210-E1" }],
    hsn: "84825000", gst_rate: 18, source_url: "https://uk.rs-online.com/web/p/roller-bearings/0506173",
    last_po_price: 4850, icon: "bearing",
  },
  {
    code: "NAC-BRG-0104", category: BRG, manufacturer: "Schaeffler FAG", mpn: "6305-2RSR-C3", mpn_verified: true,
    description: "Deep groove ball bearing, 25x62x17 mm, both sides sealed, C3 clearance",
    specs: { bore: "25 mm", od: "62 mm", width: "17 mm", seal: "2RSR lip seals both sides", clearance: "C3" },
    uom_base: "piece", pack_options: [{ label: "pack of 10", unit: "pack", qty: 10 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 3000, approved_alternates: [{ manufacturer: "SKF", mpn: "6305-2RSH/C3" }],
    hsn: "84821011", gst_rate: 18, source_url: "https://uk.misumi-ec.com/pdf/ds/FAG1/FAG1_F4033240208_EN.pdf",
    last_po_price: 395, icon: "bearing",
  },
  {
    code: "NAC-BRG-0105", category: BRG, manufacturer: "NTN", mpn: "6204LLU", mpn_verified: true,
    description: "Deep groove ball bearing, 20x47x14 mm, both sides contact sealed",
    specs: { bore: "20 mm", od: "47 mm", width: "14 mm", seal: "LLU contact seals both sides", clearance: "CN" },
    uom_base: "piece", pack_options: [{ label: "pack of 10", unit: "pack", qty: 10 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 7500, approved_alternates: [{ manufacturer: "SKF", mpn: "6204-2RSH" }],
    hsn: "84821011", gst_rate: 18, source_url: "https://www.applied.com/c-brands/c-ntn-bearing-corp-/6204llu/Single-Row-Radial-Ball-Bearing/p/100757691",
    last_po_price: 186, icon: "bearing",
  },
  {
    code: "NAC-BRG-0106", category: BRG, manufacturer: "SKF", mpn: "SY 30 TF", mpn_verified: true,
    description: "Y-bearing plummer block unit, 30 mm shaft, cast iron housing, grub screw locking",
    specs: { shaft: "30 mm", housing: "cast iron", centre_height: "42.9 mm", locking: "grub screws" },
    uom_base: "piece", pack_options: [], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 400, approved_alternates: [],
    hsn: "84833000", gst_rate: 18, source_url: "https://uk.rs-online.com/web/p/plummer-blocks-pillow-blocks/3398451",
    last_po_price: 2650, icon: "bearing",
  },
  {
    code: "NAC-PTR-0107", category: BRG, manufacturer: "Fenner", mpn: "B52", mpn_verified: true,
    description: "Classical wrapped V-belt, B section, 52 inch, Poly-F Plus",
    specs: { section: "B (17 x 11 mm)", length: "52 in inside", construction: "wrapped" },
    uom_base: "piece", pack_options: [{ label: "matched set of 3", unit: "set", qty: 3 }, { label: "pack of 5", unit: "pack", qty: 5 }],
    rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 2000, approved_alternates: [{ manufacturer: "Gates", mpn: "B52" }],
    hsn: "40103290", gst_rate: 18, source_url: "https://www.moglix.com/fenner-b52-poly-f-plus-classical-wrapped-v-belt-pack-of-5/mp/msn8klp7vmnn5v",
    last_po_price: 305, icon: "bearing",
  },
  {
    code: "NAC-PTR-0108", category: BRG, manufacturer: "Fenner", mpn: null, mpn_verified: false,
    description: "Taper Lock bush 2012, 25 mm bore, metric keyway, cast iron",
    specs: { size: "2012", bore: "25 mm", keyway: "8 x 3.3 mm", material: "cast iron" },
    uom_base: "piece", pack_options: [], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 600, approved_alternates: [],
    hsn: "84834000", gst_rate: 18, source_url: "https://shop.eriks.co.uk/en/taper-lock-bush-imperial-bore-size-2012-pr-rc0003-0006/1/",
    last_po_price: 420, icon: "bearing",
  },

  // ---------------- Fasteners (8) ----------------
  {
    code: "NAC-FST-0201", category: FST, manufacturer: "Unbrako", mpn: "119351", mpn_verified: true,
    description: "Socket head cap screw M8x25, class 12.9, full thread, black",
    specs: { thread: "M8 x 1.25", length: "25 mm", class: "12.9", standard: "DIN 912 / ISO 4762", thread_form: "full" },
    uom_base: "piece", pack_options: [{ label: "box of 200", unit: "box", qty: 200 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 200000, approved_alternates: [],
    hsn: "73181500", gst_rate: 18, source_url: null,
    last_po_price: 4.65, icon: "bolt",
  },
  {
    code: "NAC-FST-0202", category: FST, manufacturer: "Unbrako", mpn: "122114", mpn_verified: true,
    description: "Socket head cap screw M10x30, class 12.9, full thread, black",
    specs: { thread: "M10 x 1.5", length: "30 mm", class: "12.9", standard: "DIN 912 / ISO 4762", thread_form: "full" },
    uom_base: "piece", pack_options: [{ label: "box of 100", unit: "box", qty: 100 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 120000, approved_alternates: [],
    hsn: "73181500", gst_rate: 18, source_url: "https://www.moglix.com/unbrako-m10x30mm-full-threaded-socket-head-cap-screw-122114/mp/msn2vs831r5uix",
    last_po_price: 7.6, icon: "bolt",
  },
  {
    code: "NAC-FST-0203", category: FST, manufacturer: null, mpn: null, mpn_verified: false,
    description: "Hex head bolt M12x50, property class 8.8, part thread, zinc plated, DIN 931",
    specs: { thread: "M12 x 1.75", length: "50 mm", class: "8.8", standard: "DIN 931 / ISO 4014", finish: "zinc" },
    uom_base: "piece", pack_options: [{ label: "box of 100", unit: "box", qty: 100 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 75000, approved_alternates: [],
    hsn: "73181500", gst_rate: 18, source_url: null,
    last_po_price: 9.8, icon: "bolt",
  },
  {
    code: "NAC-FST-0204", category: FST, manufacturer: null, mpn: null, mpn_verified: false,
    description: "Hex nut M12, property class 8, zinc plated, DIN 934",
    specs: { thread: "M12 x 1.75", class: "8", standard: "DIN 934 / ISO 4032", finish: "zinc" },
    uom_base: "piece", pack_options: [{ label: "box of 200", unit: "box", qty: 200 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 100000, approved_alternates: [],
    hsn: "73181600", gst_rate: 18, source_url: null,
    last_po_price: 2.1, icon: "bolt",
  },
  {
    code: "NAC-FST-0205", category: FST, manufacturer: null, mpn: null, mpn_verified: false,
    description: "Plain washer M12, zinc plated, DIN 125A",
    specs: { size: "M12 (13 x 24 x 2.5 mm)", standard: "DIN 125A / ISO 7089", finish: "zinc" },
    uom_base: "piece", pack_options: [{ label: "pack of 500", unit: "pack", qty: 500 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 150000, approved_alternates: [],
    hsn: "73182200", gst_rate: 18, source_url: null,
    last_po_price: 0.55, icon: "bolt",
  },
  {
    code: "NAC-FST-0206", category: FST, manufacturer: null, mpn: null, mpn_verified: false,
    description: "Spring lock washer M10, zinc plated, DIN 127B",
    specs: { size: "M10", standard: "DIN 127B", finish: "zinc" },
    uom_base: "piece", pack_options: [{ label: "pack of 500", unit: "pack", qty: 500 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 125000, approved_alternates: [],
    hsn: "73182100", gst_rate: 18, source_url: null,
    last_po_price: 0.45, icon: "bolt",
  },
  {
    code: "NAC-FST-0207", category: FST, manufacturer: null, mpn: null, mpn_verified: false,
    description: "Socket countersunk head screw M6x20, class 10.9, DIN 7991",
    specs: { thread: "M6 x 1.0", length: "20 mm", class: "10.9", standard: "DIN 7991 / ISO 10642" },
    uom_base: "piece", pack_options: [{ label: "box of 200", unit: "box", qty: 200 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 90000, approved_alternates: [],
    hsn: "73181500", gst_rate: 18, source_url: null,
    last_po_price: 3.2, icon: "bolt",
  },
  {
    code: "NAC-FST-0208", category: FST, manufacturer: null, mpn: null, mpn_verified: false,
    description: "Hex head screw M16x60, property class 8.8, full thread, zinc plated, DIN 933",
    specs: { thread: "M16 x 2.0", length: "60 mm", class: "8.8", standard: "DIN 933 / ISO 4017", finish: "zinc" },
    uom_base: "piece", pack_options: [{ label: "box of 50", unit: "box", qty: 50 }], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 30000, approved_alternates: [],
    hsn: "73181500", gst_rate: 18, source_url: null,
    last_po_price: 24.5, icon: "bolt",
  },

  // ---------------- Electrical and switchgear (7) ----------------
  {
    code: "NAC-ELE-0301", category: ELE, manufacturer: "Schneider Electric", mpn: "A9F54332", mpn_verified: true,
    description: "Acti9 iC60H miniature circuit breaker, 3-pole, 32 A, C-curve",
    specs: { poles: "3", rating: "32 A", curve: "C", breaking_capacity: "10 kA (IEC 60898-1)", range: "Acti9 iC60H" },
    uom_base: "piece", pack_options: [], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 750, approved_alternates: [],
    hsn: "85362030", gst_rate: 18, source_url: "https://www.se.com/in/en/product/A9F54332/",
    last_po_price: 2950, icon: "breaker",
  },
  {
    code: "NAC-ELE-0302", category: ELE, manufacturer: "L&T (Lauritz Knudsen)", mpn: "CS94110BOOO", mpn_verified: true,
    description: "MNX 25 power contactor, 3-pole, 25 A AC-3, 240 V AC coil",
    specs: { poles: "3", rating: "25 A AC-3", coil: "240 V AC 50/60 Hz", range: "MNX" },
    uom_base: "piece", pack_options: [], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 600, approved_alternates: [{ manufacturer: "Schneider Electric", mpn: "LC1D25M7" }],
    hsn: "85364900", gst_rate: 18, source_url: "https://lntsufin.com/product/l-t-cs94110booo-ac-240-v-three-pole-25-a-electrical-contactors/15743-22",
    last_po_price: 1780, icon: "breaker",
  },
  {
    code: "NAC-ELE-0303", category: ELE, manufacturer: "Schneider Electric", mpn: "LC1D18M7", mpn_verified: true,
    description: "TeSys D contactor, 3-pole 3 NO, 18 A AC-3, 220 V AC coil",
    specs: { poles: "3 NO", rating: "18 A AC-3", coil: "220 V AC", range: "TeSys D" },
    uom_base: "piece", pack_options: [], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 500, approved_alternates: [],
    hsn: "85364900", gst_rate: 18, source_url: "https://www.se.com/id/en/product/LC1D18M7",
    last_po_price: 2350, icon: "breaker",
  },
  {
    code: "NAC-ELE-0304", category: ELE, manufacturer: "ABB", mpn: "2CDS253001R0164", mpn_verified: true,
    description: "S203-C16 miniature circuit breaker, 3-pole, 16 A, C-curve",
    specs: { poles: "3", rating: "16 A", curve: "C", range: "System pro M compact S200" },
    uom_base: "piece", pack_options: [], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 700, approved_alternates: [],
    hsn: "85362030", gst_rate: 18, source_url: "https://uk.rs-online.com/web/p/mcbs/7467766",
    last_po_price: 2480, icon: "breaker",
  },
  {
    code: "NAC-ELE-0305", category: ELE, manufacturer: "Siemens", mpn: "3RU2126-4AB0", mpn_verified: true,
    description: "SIRIUS 3RU2 thermal overload relay, 11 to 16 A, size S0, class 10",
    specs: { range: "11 to 16 A", size: "S0", trip_class: "10", aux: "1 NO + 1 NC" },
    uom_base: "piece", pack_options: [], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 450, approved_alternates: [],
    hsn: "85364900", gst_rate: 18, source_url: "https://mall.industry.siemens.com/mall/en/in/Catalog/Product/3RU2126-4AB0",
    last_po_price: 2150, icon: "breaker",
  },
  {
    code: "NAC-ELE-0306", category: ELE, manufacturer: "Siemens", mpn: "3RT2026-1AP00", mpn_verified: true,
    description: "SIRIUS 3RT2 power contactor, 3-pole, 25 A, 11 kW / 400 V, 230 V AC coil, size S0",
    specs: { poles: "3", rating: "25 A AC-3, 11 kW", coil: "230 V AC 50 Hz", aux: "1 NO + 1 NC", size: "S0" },
    uom_base: "piece", pack_options: [], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 400, approved_alternates: [{ manufacturer: "Schneider Electric", mpn: "LC1D25M7" }],
    hsn: "85364900", gst_rate: 18, source_url: "https://mall.industry.siemens.com/mall/en/vn/Catalog/Product/3RT2026-1AP00",
    last_po_price: 3400, icon: "breaker",
  },
  {
    code: "NAC-ELE-0307", category: ELE, manufacturer: "Schneider Electric", mpn: "XB5AA31", mpn_verified: true,
    description: "Harmony XB5 push button, 22 mm, green, flush, spring return, 1 NO",
    specs: { diameter: "22 mm", colour: "green", operator: "flush, spring return", contacts: "1 NO" },
    uom_base: "piece", pack_options: [], rfx_uom: "piece", rfx_pack_qty: 1,
    annual_qty: 2000, approved_alternates: [],
    hsn: "85365090", gst_rate: 18, source_url: "https://www.se.com/in/en/product/XB5AA31/push-button-plastic-flush-green-%C3%B822-spring-return-unmarked-1-no",
    last_po_price: 285, icon: "breaker",
  },

  // ---------------- Lubricants (7) ----------------
  {
    code: "NAC-LUB-0401", category: LUB, manufacturer: "Mobil", mpn: "Mobilux EP 2", mpn_verified: true,
    description: "Lithium hydroxystearate EP grease, NLGI 2",
    specs: { thickener: "lithium hydroxystearate", nlgi: "2", type: "EP" },
    uom_base: "kg", pack_options: [{ label: "18 kg pail", unit: "pail", qty: 18 }, { label: "180 kg drum", unit: "drum", qty: 180 }],
    rfx_uom: "pail (18 kg)", rfx_pack_qty: 18,
    annual_qty: 300, approved_alternates: [{ manufacturer: "IndianOil", mpn: "Servo Gem EP 2" }],
    hsn: "27101990", gst_rate: 18, source_url: "https://www.mobil.com/en-in/grease/pds/gl-xx-mobilux-ep-series",
    last_po_price: 365, icon: "oilcan",
  },
  {
    code: "NAC-LUB-0402", category: LUB, manufacturer: "IndianOil", mpn: "Servo Gem RR3", mpn_verified: true,
    description: "Lithium soap grease for anti-friction bearings, NLGI 3",
    specs: { thickener: "lithium soap", nlgi: "3", use: "motor and axle-box bearings" },
    uom_base: "kg", pack_options: [{ label: "18 kg pail", unit: "pail", qty: 18 }],
    rfx_uom: "pail (18 kg)", rfx_pack_qty: 18,
    annual_qty: 200, approved_alternates: [],
    hsn: "27101990", gst_rate: 18, source_url: "https://www.iocl.com/railroad-greases",
    last_po_price: 290, icon: "oilcan",
  },
  {
    code: "NAC-LUB-0403", category: LUB, manufacturer: "Castrol", mpn: "Hyspin AWS 68", mpn_verified: true,
    description: "Anti-wear hydraulic oil, ISO VG 68",
    specs: { grade: "ISO VG 68", type: "anti-wear hydraulic" },
    uom_base: "litre", pack_options: [{ label: "210 L barrel", unit: "barrel", qty: 210 }, { label: "20 L can", unit: "can", qty: 20 }],
    rfx_uom: "litre", rfx_pack_qty: 1,
    annual_qty: 21000, approved_alternates: [{ manufacturer: "Shell", mpn: "Tellus S2 MX 68" }],
    hsn: "27101980", gst_rate: 18, source_url: "https://lntsufin.com/product/castrol-hysprin-industrial-oil-vg-68/17623-1801",
    last_po_price: 178, icon: "oilcan",
  },
  {
    code: "NAC-LUB-0404", category: LUB, manufacturer: "IndianOil", mpn: "Servo System 68", mpn_verified: true,
    description: "Industrial hydraulic and circulating oil, grade 68",
    specs: { grade: "68", type: "hydraulic / circulating" },
    uom_base: "litre", pack_options: [{ label: "210 L barrel", unit: "barrel", qty: 210 }],
    rfx_uom: "litre", rfx_pack_qty: 1,
    annual_qty: 31500, approved_alternates: [],
    hsn: "27101980", gst_rate: 18, source_url: "https://lntsufin.com/product/servo-system-68-industrial-hydraulic-oil-210-l-steel-drum/17419-1598",
    last_po_price: 118, icon: "oilcan",
  },
  {
    code: "NAC-LUB-0405", category: LUB, manufacturer: "Shell", mpn: "Tellus S2 MX 68", mpn_verified: true,
    description: "Industrial hydraulic fluid, ISO VG 68, Group II base",
    specs: { grade: "ISO VG 68", type: "hydraulic" },
    uom_base: "litre", pack_options: [{ label: "20 L can", unit: "can", qty: 20 }, { label: "209 L drum", unit: "drum", qty: 209 }],
    rfx_uom: "litre", rfx_pack_qty: 1,
    annual_qty: 8000, approved_alternates: [{ manufacturer: "Castrol", mpn: "Hyspin AWS 68" }],
    hsn: "27101980", gst_rate: 18, source_url: "https://kramp.com/shop-gb/en/p/tellus-s2-mx-68-20l--550065935",
    last_po_price: 215, icon: "oilcan",
  },
  {
    code: "NAC-LUB-0406", category: LUB, manufacturer: "Shell", mpn: "Omala S2 GX 220", mpn_verified: true,
    description: "Extreme pressure industrial gear oil, ISO VG 220",
    specs: { grade: "ISO VG 220", type: "EP gear oil" },
    uom_base: "litre", pack_options: [{ label: "20 L can", unit: "can", qty: 20 }],
    rfx_uom: "litre", rfx_pack_qty: 1,
    annual_qty: 6000, approved_alternates: [{ manufacturer: "Castrol", mpn: "Alpha SP 220" }],
    hsn: "27101980", gst_rate: 18, source_url: "https://kramp.com/shop-gb/en/p/omala-s2-gx-220-20l--550066374",
    last_po_price: 265, icon: "oilcan",
  },
  {
    code: "NAC-LUB-0407", category: LUB, manufacturer: "Castrol", mpn: "Alpha SP 220", mpn_verified: true,
    description: "Mineral extreme pressure gear oil, ISO VG 220",
    specs: { grade: "ISO VG 220", type: "EP gear oil" },
    uom_base: "litre", pack_options: [{ label: "20 L can", unit: "can", qty: 20 }, { label: "210 L barrel", unit: "barrel", qty: 210 }],
    rfx_uom: "litre", rfx_pack_qty: 1,
    annual_qty: 7000, approved_alternates: [{ manufacturer: "Shell", mpn: "Omala S2 GX 220" }],
    hsn: "27101980", gst_rate: 18, source_url: "https://www.bearingboys.co.uk/Castrol/Castrol-Alpha-SP-220-Gear-Oil-20L-470100-p",
    last_po_price: 248, icon: "oilcan",
  },
];

export const byCode = (code: string) => {
  const it = CATALOG.find((i) => i.code === code);
  if (!it) throw new Error(`unknown item ${code}`);
  return it;
};

/** Price per RFx UoM (what a like-for-like comparison is expressed in) */
export const rfxUnitPrice = (item: CatalogItem, pricePerBase: number) => pricePerBase * item.rfx_pack_qty;
