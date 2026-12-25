// What a person may type or send at most. The database repeats the lengths, so change both together.
export const limits = {
  name: 80,
  note: 2000,
  forWhom: 40,
  plate: 15,
  brand: 60,
  room: 40,
  odometerKm: 9_999_999,
  amountIdr: 999_999_999_999,
  remindDays: 12,
  everyDays: 730,
  everyOther: 120, // weeks, months or years
  shiftDays: 366, // how far one date can move, or be quiet
  everyKm: 1_000_000,
  quantityMilli: 99_999_999,
  schedulesAtOnce: 5,
  // For one home, with what is in the bin. For one person. Far more than a family needs.
  things: 500,
  schedules: 500,
  // About 20 years of a busy home. All of it fits in one copy.
  entries: 20_000,
  files: 10_000,
  homes: 20,
  invitations: 10, // that still work, for one home
  // What one person may change at home in a day. Each change also writes history.
  changesPerDay: 1000,
  // Each one can copy a gigabyte of proofs.
  downloadsPerDay: 10,
  homeCopiesPerDay: 20,
  datesCopied: 5000, // that are open, in one copy
  periodDays: 400, // a year in a calendar, with the days around it
  fileName: 200,
  pageSize: 50,
  pageSizeMax: 200,
  file: { bytes: 10 * 1024 * 1024, megapixels: 51 },
  proofs: 20, // of one payment or one thing, without what others have announced
  uploadsWaiting: 20, // announced by one person in one home, and not here yet
  homeFilesBytes: 1024 * 1024 * 1024, // about 2,000 photos
  aiChangesPerHour: 60,
  deletionTargets: 50, // in one request of a program
  deletionsWithoutCode: 10, // more than that needs a fresh code
  deletionReason: 300,
  browsers: 10, // of one person that get messages
  connections: 20, // programs of one person that are on
  bodyBytes: 100 * 1024,
} as const;

export const fileTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
