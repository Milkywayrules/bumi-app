// The only place in the code that knows the name of the product. It can still change.
export const brand = {
  name: "Kabumi",
  shortName: "Kabumi",
  command: "kabumi",
  supportAddress: null as string | null, // shown only when it is set
} as const;
