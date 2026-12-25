// Ready-made schedules as data. The words for each id and code live in the messages package.
// When a rule changes, add an entry with the same id and its own `validFrom`, and keep the old one.
import type { Day, EveryUnit, OnClosedDay, ScheduleMode } from "../dates/index.ts";

export type Source = {
  title: string;
  url: string;
  /** The day when somebody last compared our data with the source. */
  checkedOn: Day;
};

export type Template = {
  id: string;
  kind: "utility" | "vehicle" | "appliance" | "home" | "document" | "other";
  mode: ScheduleMode;
  everyN: number;
  everyUnit: EveryUnit;
  /** Whichever comes first, the time or the kilometres. Null means that kilometres do not count. */
  everyKm: number | null;
  /** The day of the month when it is due, or null when we ask. */
  dueDay: number | null;
  /** What we ask for when there is no `dueDay`. */
  askFor:
    | "date_on_bill"
    | "period_end"
    | "date_on_paper"
    | "last_purchase"
    | "agreed_day"
    | "last_done"
    | null;
  remindDays: readonly number[];
  thenWeekly: boolean;
  /** Also remind on the last working day before a due day on which offices are closed. */
  beforeClosedDay: boolean;
  /** What a holiday or a weekend does to the due day. Null means that we found no rule. */
  onClosedDay: OnClosedDay | null;
  /** What happens to somebody who has not paid, and when. */
  consequence: { code: "cover_stops" | "blocked" | "apply_again"; when: "next_day" | "next_month" } | null;
  /** When to ask the person to compare the next date with the new bill. */
  checkNext: "always" | "when_late" | null;
  /** First day of the rule, or null when the source does not say it. */
  validFrom: Day | null;
  /** Empty means that the interval is our own suggestion. */
  sources: readonly Source[];
};

const monthly = [-7, -1, 0, 1, 8, 15, 22];
const yearly = [-30, -7, -1, 1, 8, 15, 22];
const everyFiveYears = [-90, -30, -14, -3, 1, 8, 15, 22];

const checkedOn = "2026-12-24";

const monthlyBill = {
  kind: "utility",
  mode: "fixed",
  everyN: 1,
  everyUnit: "month",
  everyKm: null,
  dueDay: null,
  askFor: "date_on_bill",
  remindDays: monthly,
  thenWeekly: false,
  beforeClosedDay: true,
  onClosedDay: null,
  consequence: null,
  checkNext: null,
  validFrom: null,
  sources: [],
} as const satisfies Omit<Template, "id">;

const yearlyBill = { ...monthlyBill, everyUnit: "year", remindDays: yearly } as const;

const paper = {
  ...monthlyBill,
  mode: "from_document",
  everyN: 5,
  everyUnit: "year",
  askFor: "date_on_paper",
  remindDays: everyFiveYears,
} as const;

// It counts from the day it was done, and it can wait a little, so it asks every week and not every day.
const upkeep = {
  ...monthlyBill,
  kind: "vehicle",
  mode: "from_completion",
  askFor: "last_done",
  remindDays: [-7, 0],
  thenWeekly: true,
  beforeClosedDay: false,
} as const;

// Our own suggestions, unless a source says otherwise. People can change how often.
const appliance = { ...upkeep, kind: "appliance" } as const;

// Nobody knows the day. The first gap is a guess, and after two purchases we count from those.
const estimate = {
  ...monthlyBill,
  mode: "estimated",
  everyN: 30,
  everyUnit: "day",
  askFor: "last_purchase",
  remindDays: [-3, 0, 7],
  beforeClosedDay: false,
} as const;

const indihome = {
  ...monthlyBill,
  askFor: null,
  consequence: { code: "blocked", when: "next_day" },
  sources: [
    {
      title: "Telkomsel, periode tagihan IndiHome",
      url: "https://www.telkomsel.com/indihome/infoperiodetagihan",
      checkedOn,
    },
  ],
} as const;

export const templates = [
  {
    ...monthlyBill,
    id: "electricity",
    dueDay: 20,
    askFor: null,
    sources: [
      {
        title: "Hukumonline, sanksi telat bayar listrik PLN",
        url: "https://www.hukumonline.com/klinik/a/sanksi-telat-bayar-listrik-pln-lt69fa4ce9ac3fb/",
        checkedOn,
      },
    ],
  },
  { ...estimate, id: "electricity-token" },
  { ...estimate, id: "gas-cylinder", kind: "home" },
  { ...monthlyBill, id: "water" },
  {
    ...monthlyBill,
    id: "water-bandung",
    dueDay: 20,
    askFor: null,
    onClosedDay: "later",
    validFrom: "2022-03-18",
    sources: [
      {
        title: "Perwal Bandung 26/2022, pasal 32",
        url: "https://peraturan.bpk.go.id/Download/206622/SLN%20PERWAL%2026%20TAHUN%202022.pdf",
        checkedOn,
      },
    ],
  },
  {
    ...monthlyBill,
    id: "water-aetra-tangerang",
    onClosedDay: "earlier",
    sources: [
      {
        title: "Aetra Tangerang, informasi pelanggan 2020",
        url: "https://aetratangerang.co.id/wp-content/uploads/2020/07/Informasi-Pelanggan.pdf",
        checkedOn,
      },
    ],
  },
  { ...monthlyBill, id: "piped-gas" },
  { ...monthlyBill, id: "internet" },
  { ...indihome, id: "internet-indihome-20", dueDay: 20 },
  { ...indihome, id: "internet-indihome-10", dueDay: 10 },
  { ...monthlyBill, id: "ipl", kind: "home" },
  {
    ...monthlyBill,
    id: "bpjs-kesehatan",
    kind: "document",
    dueDay: 10,
    askFor: null,
    sources: [
      {
        title: "Bisnis, rincian iuran BPJS Kesehatan 2026",
        url: "https://finansial.bisnis.com/read/20260423/215/1968683/ini-rincian-iuran-bpjs-kesehatan-terbaru-2026",
        checkedOn,
      },
      {
        title: "Perpres 59/2024, pasal 42",
        url: "https://peraturan.go.id/files/perpres-no-59-tahun-2024.pdf",
        checkedOn,
      },
    ],
    consequence: { code: "cover_stops", when: "next_month" },
  },
  {
    ...yearlyBill,
    id: "property-tax",
    kind: "home",
    checkNext: "always",
    sources: [
      {
        title: "DDTC, jatuh tempo PBB-P2 Kabupaten Semarang diperpanjang",
        url: "https://news.ddtc.co.id/berita/daerah/1823102/ringankan-beban-wp-jatuh-tempo-pbb-p2-diperpanjang-sampai-31-oktober",
        checkedOn,
      },
    ],
  },
  { ...yearlyBill, id: "rent", kind: "home", askFor: "agreed_day" },
  { ...yearlyBill, id: "insurance", kind: "document" },
  { ...monthlyBill, id: "school-fees", kind: "other" },
  { ...monthlyBill, id: "helper-pay", kind: "home", askFor: "agreed_day" },
  // The holiday moves about eleven days each year, so the day of next year is only a start.
  { ...yearlyBill, id: "holiday-allowance", kind: "home", askFor: "agreed_day", checkNext: "always" },
  {
    ...yearlyBill,
    id: "vehicle-tax",
    kind: "vehicle",
    askFor: "period_end",
    checkNext: "when_late",
    sources: [
      {
        title: "PP 35/2023, pajak daerah",
        url: "https://jdih.kemenkeu.go.id/download/06195e1e-c66b-4254-b3b0-877cfa443aa3/35TAHUN2023PP.pdf",
        checkedOn,
      },
    ],
  },
  {
    ...paper,
    id: "vehicle-plate",
    kind: "vehicle",
    sources: [
      {
        title: "Peraturan Kepolisian 7/2021",
        url: "https://peraturan.go.id/files/bn476-2021.pdf",
        checkedOn,
      },
    ],
  },
  { ...upkeep, id: "motorcycle-oil", everyN: 3, everyKm: 2_000 },
  {
    ...upkeep,
    id: "motorcycle-service",
    everyN: 4,
    everyKm: 4_000,
    sources: [
      {
        title: "Honda BeAT, jadwal servis berkala",
        url: "https://dayaauto.co.id/wp-content/uploads/2022/01/BeAT.pdf",
        checkedOn,
      },
    ],
  },
  { ...upkeep, id: "car-oil", everyN: 6, everyKm: 10_000 },
  {
    ...upkeep,
    id: "car-service",
    everyN: 6,
    everyKm: 10_000,
    sources: [
      {
        title: "Auto2000, jangka waktu servis mobil",
        url: "https://auto2000.co.id/berita-dan-tips/jangka-waktu-servis-mobil-tips",
        checkedOn,
      },
    ],
  },
  { ...yearlyBill, id: "vehicle-insurance", kind: "vehicle" },
  {
    ...appliance,
    id: "air-conditioner-cleaning",
    everyN: 3,
    sources: [
      {
        title: "Midea, jadwal service AC",
        url: "https://www.midea.com/id/blog/2026/jadwal-service-ac",
        checkedOn,
      },
    ],
  },
  { ...appliance, id: "fridge-cleaning", everyN: 3 },
  { ...appliance, id: "washing-machine-cleaning", everyN: 3 },
  { ...appliance, id: "water-filter-change", everyN: 6 },
  { ...appliance, id: "water-heater-service", everyN: 12 },
  {
    ...appliance,
    id: "water-tank-cleaning",
    everyN: 6,
    sources: [
      {
        title: "detikProperti, kapan waktu ideal kuras toren air",
        url: "https://www.detik.com/properti/tips-dan-panduan/d-8152377/kapan-waktu-ideal-buat-kuras-toren-air-ini-rekomendasinya/amp",
        checkedOn: "2026-12-25",
      },
    ],
  },
  { ...appliance, id: "water-pump-service", everyN: 12 },
  { ...appliance, id: "gas-hose-check", everyN: 12 },
  { ...appliance, id: "septic-tank-emptying", everyN: 36 },
  { ...appliance, id: "appliance-service", everyN: 12 },
  {
    ...yearlyBill,
    id: "warranty",
    kind: "appliance",
    mode: "once",
    askFor: "date_on_paper",
    // There is still time for a repair. After the last day nothing helps any more.
    remindDays: [-30, -7, 0],
    beforeClosedDay: false,
  },
  {
    ...paper,
    id: "driving-licence",
    kind: "document",
    consequence: { code: "apply_again", when: "next_day" },
    sources: [
      {
        title: "detikOto, SIM mati telat sehari harus bikin baru",
        url: "https://oto.detik.com/berita/d-8554640/sim-mati-telat-sehari-harus-bikin-baru-ini-aturannya",
        checkedOn,
      },
    ],
  },
] as const satisfies readonly Template[];

export type TemplateId = (typeof templates)[number]["id"];
