import type { Messages } from "./index.ts";

export const en = {
  app: {
    language: "Language",
    languages: { id: "Indonesia", en: "English" },
    skipToContent: "Skip to content",
  },
  start: {
    title: "Keep track of your home, together",
    intro:
      "{name} remembers the bills, vehicles and appliances at home, and tells you before something is due.",
    notYet: "We are still building it. There is nothing to try here yet.",
  },
  notFound: {
    title: "This page does not exist",
    text: "The link may be wrong, or it no longer works.",
    back: "Go to the start page",
  },
  failed: {
    title: "This page could not open",
    text: "Your data is safe. Try loading the page again.",
    again: "Load again",
  },
  mail: {
    code: {
      subject: "{code} is your code for {name}",
      text: "Your code: {code}\n\nType it on the page where you asked for it. It works for 10 minutes.\n\nNever give this code to anyone, not even to somebody who says they are from {name}. If you did not ask for it, ignore this email.",
    },
  },
  errors: {
    invalid: "Something in the form is not right yet.",
    wrong_code: "This code is wrong. Look at our email again.",
    sign_in_needed: "Sign in first.",
    fresh_code_needed: "This step needs a new code from your email.",
    not_allowed: "You are not allowed to do this.",
    wrong_origin: "This request did not come from our page, so we refused it.",
    not_found: "This does not exist, or you have no access to it.",
    stale: "Somebody just changed this. Look at the newest version, then try again.",
    changed_since: "This changed after the request was made. Ask again.",
    already_closed: "This was already marked as done.",
    bin_not_empty: "There is still something in the bin. Empty it first, then try again.",
    last_owner: "This home needs an owner. Choose somebody to take over first.",
    home_is_closing: "This home is closing, so you can only read it.",
    full: "There is no room for more. Remove something that you don't need any more, also from the bin.",
    gone: "This is no longer valid.",
    too_large: "This is too large.",
    wrong_type: "This kind of file does not work here.",
    too_many: "Too many tries in a short time. Wait a moment, then try again.",
    broken: "Something broke on our side. Try again in a moment.",
    not_ready: "We are not ready yet. Try again in a moment.",
  },
  fields: {
    required: "Fill this in.",
    unknown_field: "There is a field that we don't know.",
    wrong_format: "This is not written in the right way.",
    too_short: "This is too short.",
    too_long: "This is too long.",
    too_small: "This number is too small.",
    too_big: "This number is too big.",
    not_an_option: "Choose one from the list.",
    date_in_past: "This date is in the past.",
    date_in_future: "This date has not come yet.",
    odometer_required: "Fill in the odometer, because this service counts kilometres.",
  },
} satisfies Messages;
