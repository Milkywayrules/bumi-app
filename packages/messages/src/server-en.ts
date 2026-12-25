import type { ServerMessages } from "./server.ts";

export const serverEn = {
  // Inside the file that somebody downloads. It has to make sense in many years, without this app.
  copy: {
    made: "A copy of what was here on {day}. The proofs are in the folder “{folder}”. The file data.json is for other programs.",
    folder: "proofs",
    nothing: "Nothing was saved here yet.",
    day: "Date",
    what: "What",
    amount: "Amount",
    more: "Details",
    due: "Still open: {days}",
    everyKm: "every {count, number} km",
    done: "Done",
    skipped: "Skipped",
    paidBy: "Paid by {name}",
    km: "{count, number} km",
    forWhom: "For {name}",
    plate: "Number plate {plate}",
    brand: "Brand: {brand}",
    room: "In: {room}",
    boughtOn: "Bought on {day}",
    archived: "Archived, no more reminders.",
    missing: "{name} (this file is gone)",
  },
  mail: {
    code: {
      subject: "{code} is your code for {name}",
      text: "Your code: {code}\n\nType it on the page where you asked for it. It works for 10 minutes.\n\nNever give this code to anyone, not even to somebody who says they are from {name}. If you did not ask for it, ignore this email.",
    },
    day: {
      subject: "{count, plural, one {# thing needs you} other {# things need you}}",
      line: "{thing}: {title}, {when}",
      lineAtHome: "{thing} at {home}: {title}, {when}",
      more: "{count, plural, other {and # more}}",
      personal: "{count, plural, one {# thing in your private space} other {# things in your private space}}",
      when: {
        due: {
          late: "late since {day}",
          today: "due today",
          tomorrow: "due tomorrow",
          later: "due {day}",
        },
        runsOut: {
          late: "probably empty since {day}",
          today: "probably runs out today",
          tomorrow: "probably runs out tomorrow",
          later: "probably runs out {day}",
        },
        ends: {
          late: "ended {day}",
          today: "ends today",
          tomorrow: "ends tomorrow",
          later: "ends {day}",
        },
        unknown: "the next date is still missing",
      },
      open: "Already done? Mark it in {name}: {url}",
      stop: "Rather not get these emails? Turn them off here: {url}",
    },
    test: {
      title: "It works",
      text: "Reminders from {name} will look like this.",
    },
    telegram: {
      subject: "Telegram is connected to your account",
      text: "The Telegram of {person} was just connected to your {name} account. Reminders and news from home now go there too, and can be answered there.\n\nWasn't that you? Disconnect it here: {url}",
    },
    program: {
      private: "“Only me”",
      subject: "A program is connected to {home}",
      text: "{from, select, none {The {name} command line tool} other {An AI app from {from}}} was just connected to {home} with your account. {canWrite, select, true {It can see what you keep there, add to it and change it.} other {It can only look at what you keep there.}}\n\nWasn't that you? Disconnect it here: {url}",
    },
    news: {
      wants_to_join: {
        subject: "Somebody would like to join your home",
        text: "{person} would like to join {home}. If you know them, let them in from the app. If not, turn them down.",
      },
      welcome_home: {
        subject: "You are in",
        text: "You are now part of {home}, so you can see its bills and records too.",
      },
      no_longer_in_home: {
        subject: "You were removed from a home",
        text: "You were removed from {home}. A copy of its records is in your settings, and you can download it for 30 days.",
      },
      new_owner: {
        subject: "Your home has a new owner",
        text: "{person} is now an owner of {home} too. Owners decide who lives there.",
      },
      you_are_owner: {
        subject: "You are now an owner",
        text: "You are now an owner of {home} too. You can decide who lives there.",
      },
      home_is_closing: {
        subject: "A home is closing",
        text: "The owner is closing {home}. You can still read everything and download a copy until {day}. After that it is all deleted.",
      },
      ownership_claimed: {
        subject: "Somebody asks to become an owner",
        text: "{person} asks to become an owner of {home}, because no owner has opened the app for 60 days. If you are the owner, just open the app before {day}, and the request ends.",
      },
      claim_ended: {
        subject: "Your request has ended",
        text: "An owner of {home} is back, so your request to become one has ended.",
      },
      took_over: {
        subject: "Somebody took over your home",
        text: "{person} is now an owner of {home} too, because you did not open the app for a long time. If that is not all right, take the home back before {day}.",
      },
      taken_back: {
        subject: "You are not an owner any more",
        text: "{person} took {home} back. You are still a member.",
      },
      somebody: "Somebody",
      open: "See it in {name}: {url}",
      stop: "Rather not get these emails? Turn them off here, daily reminders included: {url}",
    },
  },
  telegram: {
    ask: "Connect this Telegram to the {name} account of {account}? Reminders and news from home will then arrive here.",
    askNameless:
      "Connect this Telegram to the {name} account that just made this link? Reminders and news from home will then arrive here.",
    yes: "Yes, connect it",
    no: "Not my account",
    linked:
      "Connected. Reminders and news from home now arrive here too.\n\nSend /stop whenever you've had enough.",
    notLinked: "Okay, nothing was connected.",
    linkOld: "This link no longer works. Make a new one in the {name} settings: {url}",
    taken:
      "This Telegram is already connected to a different {name} account. Send /stop here to disconnect it, then try again.",
    stranger: "Hi! This Telegram isn't connected to {name} yet. You can do that in the settings: {url}",
    strangerShort: "This Telegram is no longer connected.",
    help: "I only send reminders and news from home, so nobody reads what you write here.\n\nWant me to stop? Send /stop. Everything else is in the {name} settings: {url}",
    stopped:
      "Disconnected. No more reminders will come here. If you change your mind, connect it again in {name}: {url}",
    failed: "That didn't work. Try again in a moment.",
    undone: "Taken back.",
    said: {
      done: "Marked as done today.",
      claim: "Okay, it's yours.",
      release: "Okay, the others get reminders again.",
      snooze: "Okay, you'll hear about it tomorrow.",
    },
    saidNoAmount: "Marked as done today. You can add the amount in the app.",
    day: {
      nothingLeft: "Nothing here needs you any more",
      choose: "Which one is it about?",
      which: "This one: {thing}",
      done: "done",
      skipped: "skipped",
      mine: "you're on it",
      theirs: "{person} is on it",
      somebody: "somebody else",
      quiet: "next reminder on {day}",
      markDone: "It's done",
      claim: "I'll do it",
      release: "Let it go",
      snooze: "Remind me tomorrow",
      undo: "Take that back",
      back: "Back to the list",
      open: "Open {name}: {url}",
    },
  },
} as const satisfies ServerMessages;
