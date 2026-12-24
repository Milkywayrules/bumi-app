/** Only what is seen, because the menu has its button twice and hides one. */
export const findSeen = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].find((one) => one.getClientRects().length > 0);

/** The place to go on from, when the thing that had the focus is gone. */
export function focusHeading(options?: FocusOptions) {
  const heading = findSeen("h1");
  heading?.setAttribute("tabindex", "-1");
  heading?.focus(options);
}
