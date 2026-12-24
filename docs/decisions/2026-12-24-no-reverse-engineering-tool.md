# We study other products as customers, without a reverse engineering tool

- Status: accepted
- Decided by: captain

## Why

Our questions about other products are what they do, how it feels, what it costs and what people complain about. Using them and reading about them answers that. Decompiling shows how something was built, which we don't need, and it carries the most legal risk. REA coordinates tools for taking programs and apps apart. The comparison is in [the research](../research/crew-tools/deep-research-brief.md).

| Allowed | Not allowed |
| --- | --- |
| Public pages, help, changelogs, store pages, reviews and videos | Decompiling, unpacking or patching an app |
| Our own account with an invented household, where the terms allow it | Getting around a login, a paywall or a protection |
| Looking at our own session in the browser's developer tools, where the terms allow it | Calling private interfaces, scraping, or touching another household's data |
| Notes in our own words, then our own design and code | Copying code, text, pictures or near-identical screens |

Read a product's terms before you open an account. Some forbid using the product to build a competing one, and then only public material is left. This is our working rule and not legal advice.

## What we rejected

REA, jadx, MobSF and mitmproxy for studying others. The last two can be useful to test our own app.

## What would make us reopen this

A household needs to bring its data from a product that offers no export, and a lawyer agrees with the method.
