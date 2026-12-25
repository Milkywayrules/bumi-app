# Security and privacy

We build toward OWASP Top 10:2025 and ASVS level 2. Nobody has gone through the full lists yet, see [the gate](#gate-before-public-sign-up). This page names what matters for a household.

## Who might attack

| Who | Wants | What stops them |
| --- | --- | --- |
| A stranger on the internet | Any account or file | Codes by email with few tries, limits, no public files |
| Someone in another household | Our bills, by changing an id | Access is checked in the command, and again by the database |
| Someone at home, or who left | Private things, or to lock others out, take over or erase | Personal space, waiting times that nobody can shorten, notices to everybody, access ends at once |
| A text inside a bill or note | To instruct an AI | An AI has no way to delete, reach files or change people. A person decides |
| An AI that misunderstands | Nothing, but breaks things | Old versions are kept, undo, 60 changes an hour, read-only as a choice |
| Someone who steals a phone | What is on the lock screen | Messages without amounts and addresses |
| A bad package | Our server | Seven days of waiting, no install scripts, fixed versions |
| Whoever gets a backup | Everything | Encrypted before it leaves the server. The storage refuses to delete young copies |

Whoever runs the server can still reach the data. The privacy text has to say so.

## Two walls

1. **The command** finds the household through the membership of the person who asks. Something that is not yours looks like something that does not exist.
2. **The database** repeats the check for every row. Each door has its own login and pool, so a mistake in the code still meets a closed door.

| Login | Can | Cannot |
| --- | --- | --- |
| `app_web` | Read and edit where the person is a member | Erase, write history, choose who did something, read codes or tokens |
| `app_ai` | Read and edit in the household of one connection | Bin, archive, share, manage people, claim a home, start a download, read file names or channels, or reach private things from a shared home |
| `app_auth` | Sign-in tables, connections, names of homes | Things, entries, files |
| `app_worker` | Plan, send, erase | Write or change history |
| `app_backup` | Read, and note which rows of the journal it copied | Write anything else |

Composite keys (household and id together) stop a row from pointing into another household. Every transaction sets the person with `set_config(…, true)`, so nothing is left over for the next one.

What a caller must not choose is filled in by the database: who added or decided something, when it went to the bin, the version, the name of a stored file. Steps with a rule behind them, such as approving, closing or claiming a home, are functions and not columns.

**The limit of this wall:** the server tells the database who is asking. Somebody who can run their own SQL as `app_web` can claim to be anyone. So all queries use parameters, and a check in CI refuses SQL that is put together from text.

**What one person can use.** They can make 1,000 changes in their homes a day. A home holds 500 things and 500 schedules, with what is in the bin, and a person can have or join 20 homes. A home or person that is full gets `full`, and too many changes get `too_many`. Two requests of one person run at a time, 30 wait, and the rest gets `too_many` as well, because the database has few connections. A copy of things takes at most 5,000 open dates along. Copies of a whole home are made one at a time for everybody, and each person can make 20 a day.

## Sign-in

- A code of 6 digits, stored as a hash, valid for 10 minutes and 3 tries, only in the browser that asked for it.
- The answer is the same whether the address has an account or not.
- A stranger who asks for a code to the same address gets another code for another browser. They cannot use up the tries of the real one or replace it.
- Codes have limits: 60 an hour for a network, 5 in 15 minutes and 10 a day for an address together with its network, 30 a day for an address, and `MAIL_PER_DAY` for the whole app. The limit of the address holds also when somebody makes up networks. The price is that a stranger with several networks can stop new codes for one address for a day. Whoever is signed in stays signed in. Counted in PostgreSQL under an HMAC, not a plain hash.
- Until public sign-up, only the addresses in `SIGN_UP_EMAILS` can make an account. For others the answer is the same, no email leaves, and a lucky guess counts as a wrong code.
- The link that ends the emails holds a signed token for one channel of one person. It needs no session, works without an end date and can do nothing else. The worker signs it, and the server has only the public key. In the email it stands behind the `#`, and opening it changes nothing. A mail program sends it in the address, so the proxy in front must not write addresses into a log. That is how Traefik comes.
- A name that somebody at home typed never brings a web address or a line of its own into an email from us. Numbers stay as they are, so a mail program can still make a link out of a phone number or an address that is only numbers. The one exception is the host of an AI app, in the email that says it was let in, because that is what the person has to compare.
- Session cookie `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`, new after sign-in, 30 days. A list of devices, with "keluar dari semua".
- A fresh code for: closing a home, deleting an account, passing on, claiming or taking back ownership, a download, connecting Telegram, connecting a program, and deletion requests with more than 10 items. Changing the email address is not built. It will need one too, because whoever changes it owns the account.
- The secret of an invitation stands after `#` in the link, so it reaches no log.
- better-auth keeps the sessions and the keys of programs. Our commands call it. Only two of its own paths are open, see [AI access](#ai-access), and a test lists every path.

## Browser

One origin for web and API, so there is no CORS. Requests from a browser that change something need our `Origin`. The others prove themselves with a key, a signed link or a secret. Headers: a strict content security policy without any inline script, `frame-ancestors 'none'`, `nosniff`, `no-referrer`, HSTS. Text from people is never used as HTML.

## Files

A proof goes through our server in both directions, and nobody ever gets an address of the storage ([why](../decisions/2026-12-24-proofs-go-through-the-server.md)).

- The page announces a file and then sends its bytes. The server knows who sends before it reads anything, takes no more than what was announced, and 10 MB at most.
- It looks at what the file really is: JPEG, PNG, WebP or PDF. A picture above 51 megapixels is refused, because it could fill the memory of a phone.
- From a photo it keeps only the picture, its color profile and which way up it is. Place, time, phone, preview, comments and whatever stands behind the end never reach the storage. It copies pieces and never decodes the picture, so a broken photo can pass, but it cannot attack a decoder on the server.
- A PDF stays as it is, and the page says that it may hold hidden details. It is always saved, never shown inside the app.
- Opening one asks every time whether that person is signed in and lives there, and whether it is in the bin. The browser keeps no copy.
- One payment or thing has 20 proofs. What other people have announced and not sent yet does not count, so several people together can pass that. One home has about 1 GB, with its bin.
- One person sends two files at a time and reads four, and the whole server takes six and sends forty. A place is free again after a minute for an upload and two for reading. So one slow person stops nobody else, but several together still can.
- One file takes one upload at a time, so nobody can replace a file that we have looked at.
- What never arrived whole is cleared away after a day.

## AI access

```mermaid
sequenceDiagram
  participant A as AI app or CLI
  participant B as Kabumi
  actor P as Person
  A->>B: Connect
  B->>P: Sign in, choose one home, read or edit
  P->>B: Allow
  B->>A: Key for 10 minutes, and one to renew it
  A->>B: "Delete the old fridge"
  B->>B: Store ids, versions, 30 minutes
  B->>A: A link, nothing is deleted
  P->>B: Opens the link, sees each item, confirms
  B->>B: Into the bin, 30 days to restore
```

- **One authorization server** with OAuth 2.1 for MCP and CLI. AI apps identify themselves with a metadata document, and open registration is off. The address of that document is their name, so nobody else can take it. Many people can share a host, so the permission page shows the whole address and not only the host. They hold no secret, and the document has to allow that. The CLI is a known client. Only two addresses of the library are open, `authorize` and `token`.
- **Keys are random texts,** and the database holds only a seal of them. The one exception is the last answer to a program that renews. It stays for up to an hour, and longer in a backup from that hour, encrypted, so that it can be repeated. [Why they are not signed](../decisions/2026-12-25-keys-of-programs-are-random.md)
- **The usual OAuth traps:** PKCE with S256 for everyone, the return address must match exactly (on the same computer any port), each key fits one address (`/mcp` or `/api`), renewing gives a new key and a second use of the old one ends the connection. Within 30 seconds the second use gets the same answer again, because a line can break and two commands can start at once. The description of a client is fetched only over HTTPS from public addresses, without redirects, with limits on time and size, and at most 60 times an hour for one network. We keep a description for an hour, and the worker clears away those of apps that nobody uses.
- **Connecting a program** needs a fresh code, also when it may only look, and sends an email. Otherwise somebody with an unlocked phone could read private things for months. 10 tries a day are enough for a person, and nobody uses up the emails of everybody.
- **Every call checks** that the connection is on and the person is still a member. A key that is still valid does not help after "putuskan".
- **The permission page** shows the home, read or edit, a warning when the person picks "Hanya saya", and where the answer goes. For an AI app also the address of its description, of which our emails and the settings show the host. A link to us never leads on to an AI app before the person has answered, because everybody can describe one. The name a program gives itself is marked as not checked. A program on the same computer gets an extra warning.
- **A deletion request** counts only from a signed-in page, not with a key. If an item changed in between, the request is void and has to be asked again. The page shows the items from the database, and the reason as a quote. It says so when a program changed an item in the last 30 days, with the names from before. A program that is switched off takes its requests with it.
- **Nothing about an AI is trusted because it says so,** including "the user already agreed".
- No sign-in by typing a short code on another device, because that is easy to abuse for phishing.

## Telegram

The webhook compares its secret in constant time and stores each `update_id` once. The secret is derived from the token of the bot, so nobody has to store it. A link works for 10 minutes and one time. The bot first asks "connect to the account of S…?", and a Telegram account that is already linked is never taken over. A button says what was pressed, for which date and in which version, and never who may do it. We look up the person by the Telegram account and run the same command as the page, so somebody who left can press an old button without effect.

- **Agreement:** the page says what Telegram gets to see before it makes a link, and notes the version of that text when the link is used. Making a link needs a fresh code, and an email says that something was connected. Disconnecting ends open links and takes the agreement back, on the page or with `/stop`.
- **What leaves:** names of things, their bills and homes, names of people at home in "diurus Bagas" and in news, and days. No amounts, and nothing by name from the private space, which also has no buttons.
- **Private chats only.** 40 updates a minute for one Telegram account, and the rest is dropped.
- **The token** stands in the address of each request, so an error never carries that address and redirects are refused.

## Browser push

A push address comes from the browser, so it could point at our own network. We accept only HTTPS, without a port or a name in it, and only the hosts of Google, Mozilla, Apple and Microsoft, compared on the parsed host name. Apple and Microsoft use many hosts, so there the ending counts, as [Apple asks](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers). We check when saving and again when sending, and never follow a redirect.

- **Only that browser can read a message.** It is locked with the key of the browser ([RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)). The company in between sees that something was sent, when, its size, and our address. It has names and days, and never an amount, because a locked phone may show it.
- **It ends with the session.** Signing out, also from another device, stops the messages there, and so do 30 days without opening the app. The worker looks at the session again before each one. After a session that ran out or was ended from another device, the same person gets them back by signing in there. After signing out in that browser, or once somebody else signed in there, they stay off.
- **What signing out from another device cannot take back.** What already stands on the screen, and what was sent to a phone that is off. The company keeps that for three days at most. What was already sent also stays for somebody who is removed from a home. Signing out in the browser itself, or signing in as somebody else, clears its screen.
- **Emails never wait for it.** Browser messages have a line of their own, because an address that does not answer costs ten seconds each time. After that, the other browsers of the same person wait a minute. Several accounts together could still slow down the browser messages of others, but no email.
- **A swapped address is put right at the next visit.** Whoever sits at an unlocked browser could save the address of their own. So each visit compares the address on the server with the one of the browser. When they differ, the page puts its own back, or ends the messages when it cannot or when this browser shows none.
- **Limits.** A person can turn it on 30 times and try it 10 times in an hour.
- **At most 10 browsers** for one person.
- **The script in the background** only shows messages. It keeps no pages and no data, so a shared phone has nothing left after signing out.

## Logs

One JSON line for each request: route, result, time, request id. No addresses, names, amounts, titles, tokens or full IP numbers. The logs of the proxy are off or shortened in the same way. Tests check that an unknown address and an error leave nothing typed in the logs, and `deploy/test.sh` searches the logs of all parts for passwords. No test yet sends a marked household through all commands.

## Privacy

This is our reading, not legal advice. We read [PP 33/2026](../research/stack-security-hosting/deep-research-brief.md#reasoning) in an unofficial copy up to article 168, and only summaries of the rest. It applies from 16 January 2027.

| Topic | What we do |
| --- | --- |
| Children | Adults only. No child accounts, profiles or birthdays. "Untuk siapa" is one short word, with the hint to use a nickname |
| Number plates | Nobody has to give one. It stands on the page of the vehicle and in the copy of a home, never in a message or a log |
| Brand, room and day of purchase | The same. Together with a home they say what is in it, so sharing a private thing names them first |
| What we never ask for | Identity card numbers and photos, location, bank access |
| Bills and costs | Treated like financial data, the stricter reading |
| Agreement | With version and time, and as easy to take back as to give. Telegram has one today. The privacy text, being an adult and photos of papers follow before stage 5 |
| Three days | Stopping after a withdrawal, correcting, giving access and reporting a leak each have a limit of 3 × 24 hours. The app does the first three at once, by itself. Only an email address cannot be corrected yet |
| A leak | One page of steps in the repository before outside families join, with the texts ready in Indonesian |

### Gate before outside families

Before stage 5. The product team also made this a condition.

- [ ] Agreement for the privacy text, being an adult, Telegram and photos of papers, each kept with its version
- [ ] Download and deleting an account work without us
- [ ] Impact assessment, list of processing and retention times are written
- [ ] A restore was tried, including the journal
- [ ] A second backup provider, and steps for a leak

### Gate before public sign-up

- [ ] A lawyer has read the privacy text and answered: bills as financial data, data outside Indonesia, Telegram, the four companies that carry browser messages, registration as an operator (PSE) for an individual, articles 169 to 225
- [ ] Signed data agreements with the hosting, email and storage companies
- [ ] A security review of the whole app by someone who did not build it
- [ ] Limits for new accounts, and a contact address for abuse and security
- [ ] An alarm for many wrong codes in the whole app, a limit of requests for each network and for all slow requests together, a limit of codes for an address over a month, a lowest speed for uploads and downloads so that a few accounts cannot hold every place (a copy of a home may take 30 minutes, and ten can run at once), a part of the emails for codes kept for people who have an account, an alarm for free disk space, clearing the replaced dates of old rules, and an IPv6 limit that does not put all phones of a mobile provider together
