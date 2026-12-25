# Household features and Indonesian due dates: research brief

24 December 2026. Depth: standard, with a challenge pass. Sources: public, extended to news and essays. Searched in Indonesian and English.

## Answer

One recurring engine can carry bills, vehicles and appliances. It must keep the official date, the reminder date and the paid date apart, allow rules per biller and per province, and support two ways of repeating: from the due date, and from the day the work was done. What we propose to build from this is in [product-proposal.md](product-proposal.md).

## Reasoning

### Date patterns the data model must support

| Pattern | Example |
| --- | --- |
| Fixed day each month | Electricity on the 20th [S9], BPJS Kesehatan on the 10th [S10] |
| Biller cycle | IndiHome on the 20th or the 10th, by cycle, and blocked a day later [S14] |
| Two unpaid months lead to a cut | Bandung water [S12] |
| Two-step deadline | BPJS: due on the 10th [S10], cover stops on the 1st of the next month [S11] |
| Yearly anniversary | Vehicle tax, 12 months counted from registration [S1] [S2] |
| Due before the period ends | West Kalimantan: one day before [S3] |
| Earliest payment by region | Six months in West Java [S2], three in West Kalimantan [S3]. Jakarta opens plate renewal 40 days ahead [S5] |
| Several years from the issue date | STNK: five years [S6] |
| Hard end, no grace | SIM [S8] |
| Set each year by local government | PBB. Semarang Regency moved one year's date [S16] |
| Read from each invoice | IPL. Apartment fees are agreed in a meeting [S15] |
| Holiday moves the date later | Bandung water [S12], West Kalimantan vehicle tax [S3], West Java vehicle tax [S2] |
| Holiday means pay earlier | Aetra Tangerang, 2020 leaflet [S13] |
| Kilometres or months, whichever first | Honda BeAT, 4,000 km or 4 months [S17]. Toyota, 10,000 km or 6 months [S18] |
| Interval from last done | AC: 2 months in dusty areas, otherwise 3 to 4, at most 4 to 6 [S19] |
| Estimated run-out | Electricity token, gas cylinder (design choice) |
| Due on the 31st | The calendar standard skips short months [S20], so Kabumi needs its own rule |

### Tests to write before the date engine

Dates are shown as local dates, never as moments in time.

| Case | Expected |
| --- | --- |
| Monthly on the 31st, starting 31 January 2027 | 28 February, 31 March, 30 April |
| Monthly on the 31st, in February 2028 | 29 February |
| Yearly on 29 February, starting 2028 | 28 February 2029, 29 February 2032 |
| West Kalimantan vehicle tax, period ends 14 May 2027 | Due 13 May 2027 |
| West Java vehicle tax due Sunday 13 June 2027 | Can be paid Monday 14 June, reminder still comes before the weekend |
| West Java vehicle tax due Sunday 16 May 2027 | Not Monday 17 May, which is Idul Adha. The first working day is Friday 21 May if collective leave counts as closed [S38]. Check that with the province first |
| Vehicle tax due 14 May 2027, paid 20 April 2027 | Next date 14 May 2028 |
| Vehicle tax due 14 May 2027, paid 3 August 2027 | Next date 14 May 2028, and the user is asked to check it |
| AC every 3 months, due 1 June 2027, cleaned 11 June | Next date 11 September 2027 |
| Property tax moved from 30 September to 31 October for one year | The next year returns to 30 September |
| Electricity unpaid for two months | Two open bills, each with its own amount |
| BPJS due Sunday 10 January 2027 | An extra reminder on Friday 8 January, besides the usual ones |
| Same reminder job run twice | One message |
| Server down for two days | One catch-up summary |
| Household in Jayapura, summary at 07:00 | Sent at 07:00 WIT |
| Bill paid in part | Stays open with the rest of the amount |

### People

Household tools often leave one person as the keeper of context, and the tools add upkeep [S22]. People get defensive when an app tells them they are unequal partners [S23]. In 1,000 urban Indonesian households, 34.9% of women and 18.4% of men often or very often felt overwhelmed by household duties, and 71.7% of women and 60.8% of men said they manage most daily spending decisions [S24]. Safety guidance warns that notifications can alert an abusive partner [S25]. Two password managers show workable exits: 30 days to take personal items along [S36], and no account deletion for an only owner [S37].

### Demand

Two Samsat surveys put forgetting first among reasons for late vehicle tax: 39.8% of 200 people [S31] and 56% with no published method [S32]. Reporting from villages names money, distance and paperwork instead [S33]. The effort of collecting data made up 57.1% of reasons for quitting finance tracking in one 2016 study [S26].

### Channels

WhatsApp reaches 92.7% and Telegram 52.0% of internet users aged 16 and over [S34]. In November 2025 the government named Telegram, WhatsApp and Discord as apps it could block [S35]. Each channel must therefore work alone. In an Australian trial with 24,053 credit card customers, texts at least a week ahead raised repayments by 28%, and email had no significant effect [S21].

### Tours

People who read a tutorial succeeded in 91% of tasks, and people who skipped it in 94%, which is no real difference [S27]. A vendor reports 74% finishing a tour of four steps and 16% finishing seven or more [S28].

## Confidence

**Overall headline: 66/100**, the plain average. Scores are structured estimates, not statistics. Equal weights, with coverage at 1.2. The rules for SIM, IndiHome, PBB, IPL and service intervals rest on one source each and are not scored.

| Code | Axis | What it measures |
| --- | --- | --- |
| SQ | Source quality | Authority of the sources |
| EC | Evidence convergence | Independent sources agreeing |
| CG | Claim grounding | How well the text supports the claim |
| CO | Coverage | Scope, place, time |
| VR | Verification rigour | Fetch success and freshness |

| Claim | SQ | EC | CG | CO | VR | Score | Weakest |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Vehicle tax interest is 1% a month, at most 24 months [S1] [S4] | 90 | 80 | 92 | 75 | 82 | 83 | CO |
| The yearly vehicle tax date stays the same after a late payment [S1] [S2] [S4] | 75 | 45 | 45 | 50 | 60 | 55 | EC |
| The window for paying vehicle tax early differs by province [S2] [S3] | 75 | 55 | 90 | 45 | 75 | 67 | CO |
| STNK data can be deleted two years after the five-year expiry, after three warnings [S6] [S7] | 90 | 70 | 92 | 75 | 80 | 81 | EC |
| Electricity is due on the 20th. BPJS is due on the 10th and cover stops on the 1st [S9] [S10] [S11] | 82 | 65 | 90 | 80 | 82 | 80 | EC |
| Holiday rules differ by biller [S3] [S12] [S13] | 75 | 60 | 92 | 50 | 70 | 69 | CO |
| Messages a week ahead can raise payment, and text messages beat email [S21] | 90 | 30 | 75 | 35 | 82 | 61 | EC |
| One named person per task works better than reminding everyone [S22] [S23] | 65 | 30 | 35 | 35 | 75 | 48 | EC |
| Short, optional tours are the safer design [S27] [S28] | 65 | 50 | 65 | 45 | 82 | 61 | CO |
| PP 33/2026 applies from 16 January 2027 [S29] [S30] | 75 | 75 | 95 | 85 | 80 | 82 | SQ |
| Its household exemption does not cover hosting other families [S30] | 60 | 30 | 45 | 45 | 65 | 49 | EC |
| Forgetting is a leading reason for late vehicle tax [S31] [S32] [S33] | 50 | 50 | 80 | 35 | 65 | 55 | CO |

Pages were read through a tool that extracts and summarises text, some from stored copies. Nothing here is legal or financial advice.

## Conflicts

- **BPJS inpatient fine:** Perpres 59/2024 caps it at Rp20 million [S11]. Some news sites still print Rp30 million. Use Rp20 million.
- **Vehicle tax penalty:** older articles print 25% or 2% a month. PP 35/2023 says 1% a month, at most 24 months [S1].
- **"Unpaid for two years means deleted":** the two years start after the five-year STNK expires, and three warnings come first [S6] [S7].

## Unverified

- A rule stating outright that a late payment leaves the yearly tax date unchanged.
- Early-payment windows outside West Java and West Kalimantan.
- Whether PLN moves its date on holidays.
- Due dates of water companies outside Bandung and Tangerang.
- Whether holiday-allowance rules bind households that employ a helper.
- The current rule on warranty cards.
- The official text of PP 33/2026.
- First-person community posts. None could be read.

## References

- [S1] PP 35/2023, regional taxes (text extract). Tier T0. https://jdih.kemenkeu.go.id/download/06195e1e-c66b-4254-b3b0-877cfa443aa3/35TAHUN2023PP.pdf (accessed 2026-12-24)
- [S2] West Java regulation on vehicle tax, 2025. Tier T0. https://jdih.jabarprov.go.id/page/eksekusi_download/32/2025pg00320003.pdf (accessed 2026-12-24)
- [S3] West Kalimantan Pergub 41/2024 (mirror). Tier T2. https://pasal.id/en/peraturan/pergub/pergub-prov-kalimantan-barat-no-41-tahun-2024 (accessed 2026-12-24)
- [S4] East Java Pergub 34/2024. Tier T0. https://peraturan.bpk.go.id/Download/368337/Pergub%20Jawa%20Timur%20Nomor%2034%20Tahun%202024.pdf (accessed 2026-12-24)
- [S5] Jakarta e-Samsat page (plate renewal from 40 days before). Tier T0. https://jakarta.go.id/e-samsat (accessed 2026-12-24)
- [S6] Police Regulation 7/2021. Tier T0. https://peraturan.go.id/files/bn476-2021.pdf (accessed 2026-12-24)
- [S7] CNN Indonesia, 30 Nov 2026, deletion of STNK data. Tier T1. https://cnnindonesia.com/otomotif/20261130093222-579-1433075/bahaya-membiarkan-stnk-mati-tak-diurus-2-tahun (accessed 2026-12-24)
- [S8] detikOto, late SIM. Tier T1. https://oto.detik.com/berita/d-8554640/sim-mati-telat-sehari-harus-bikin-baru-ini-aturannya (accessed 2026-12-24)
- [S9] Hukumonline, late electricity payment. Tier T1. https://www.hukumonline.com/klinik/a/sanksi-telat-bayar-listrik-pln-lt69fa4ce9ac3fb/ (accessed 2026-12-24)
- [S10] Bisnis, BPJS contributions, 23 Apr 2026. Tier T1. https://finansial.bisnis.com/read/20260423/215/1968683/ini-rincian-iuran-bpjs-kesehatan-terbaru-2026 (accessed 2026-12-24)
- [S11] Perpres 59/2024, art. 42. Tier T0. https://peraturan.go.id/files/perpres-no-59-tahun-2024.pdf (accessed 2026-12-24)
- [S12] Bandung Perwal 26/2022, water. Tier T0. https://peraturan.bpk.go.id/Download/206622/SLN%20PERWAL%2026%20TAHUN%202022.pdf (accessed 2026-12-24)
- [S13] Aetra Tangerang customer leaflet, 2020. Tier T0. https://aetratangerang.co.id/wp-content/uploads/2020/07/Informasi-Pelanggan.pdf (accessed 2026-12-24)
- [S14] IndiHome billing periods. Tier T0. https://www.telkomsel.com/indihome/infoperiodetagihan (accessed 2026-12-24)
- [S15] Permen PKP 4/2025, apartments (mirror, marked unreviewed). Tier T2. https://pasal.id/peraturan/permen/permenpkp-no-4-tahun-2025 (accessed 2026-12-24)
- [S16] DDTC, PBB date moved, Semarang Regency. Tier T1. https://news.ddtc.co.id/berita/daerah/1823102/ringankan-beban-wp-jatuh-tempo-pbb-p2-diperpanjang-sampai-31-oktober (accessed 2026-12-24)
- [S17] Honda BeAT service book (dealer copy). Tier T1. https://dayaauto.co.id/wp-content/uploads/2022/01/BeAT.pdf (accessed 2026-12-24)
- [S18] Auto2000, service interval. Tier T1. https://auto2000.co.id/berita-dan-tips/jangka-waktu-servis-mobil-tips (accessed 2026-12-24)
- [S19] Midea Indonesia, AC service (maker's advice). Tier T2. https://www.midea.com/id/blog/2026/jadwal-service-ac (accessed 2026-12-24)
- [S20] iCalendar recurrence rule, RFC 5545 text. Tier T0. https://icalendar.org/iCalendar-RFC-5545/3-3-10-recurrence-rule.html (accessed 2026-12-24)
- [S21] Credit card reminder trial, Australian Government. Tier T0. https://www.pmc.gov.au/sites/default/files/2025-06/credit-cards-final-report.pdf (accessed 2026-12-24)
- [S22] CHI 2026 study of household tools, 50 UK adults. Tier T0. https://orca.cardiff.ac.uk/id/eprint/185455/1/chi26c-sub3668-cam-i16.pdf (accessed 2026-12-24)
- [S23] MIT Technology Review, chore apps. Tier T1. https://www.technologyreview.com/2022/05/10/1051954/chore-apps/amp/ (accessed 2026-12-24)
- [S24] GoodStats, Populix household survey 2026. Tier T2. https://data.goodstats.id/statistic/34-perempuan-sering-kewalahan-urus-rumah-tangga-bagaimana-dengan-laki-laki-pzpdf (accessed 2026-12-24)
- [S25] eSafety Commissioner, coercive control guide. Tier T1. https://esafety.gov.au/industry/safety-by-design/industry-guides/safety-by-design-guide-to-preventing-coercive-control-facilitated-by-technology/part-4-practical-measures-to-address-coercive-control (accessed 2026-12-24)
- [S26] Why people abandon self-tracking, 2016. Tier T0. https://pmc.ncbi.nlm.nih.gov/articles/PMC5428074 (accessed 2026-12-24)
- [S27] Nielsen Norman Group, tutorials. Tier T1. https://www.nngroup.com/articles/mobile-tutorials/ (accessed 2026-12-24)
- [S28] Chameleon, tour completion (vendor data). Tier T2. https://www.chameleon.io/blog/mastering-product-tours (accessed 2026-12-24)
- [S29] PwC Indonesia on PP 33/2026. Tier T1. https://www.pwc.com/id/en/pwc-publications/services-publications/digital-publications/government-regulation-33-2026-personal-data-protection.html (accessed 2026-12-24)
- [S30] SIP Law Firm on PP 33/2026. Tier T1. https://siplawfirm.id/id/publikasi/pp-33-2026-pelindungan-data-pribadi-kewajiban-korporasi (accessed 2026-12-24)
- [S31] Samsat Semarang Regency survey, in an Undip thesis. Tier T2. https://eprints2.undip.ac.id/40970/3/S_AP_Auralia%20Zahra%20Dhia1.pdf (accessed 2026-12-24)
- [S32] DDTC, Samsat Blora survey, 2022. Tier T1. https://news.ddtc.co.id/berita/daerah/41133/tunggakan-pajak-motor-daerah-ini-tembus-rp12-m-mayoritas-karena-lupa (accessed 2026-12-24)
- [S33] Mojok, why villagers skip vehicle tax. Tier T2. https://mojok.co/liputan/harian/orang-desa-ogah-bayar-pajak-motor-perpanjang-stnk-di-samsat/ (accessed 2026-12-24)
- [S34] DataReportal Digital 2027 Indonesia (GWI, Q2 2026). Tier T1. https://datareportal.com/reports/digital-2027-indonesia (accessed 2026-12-24)
- [S35] detikInet, Nov 2025, possible blocking of chat apps. Tier T1. https://inet.detik.com/law-and-policy/d-8219016/konten-negatif-tak-turun-whatsapp-telegram-discord-bisa-diblokir (accessed 2026-12-24)
- [S36] 1Password, removed family members. Tier T0. https://support.1password.com/add-remove-family-members/ (accessed 2026-12-24)
- [S37] Bitwarden, deleting an account. Tier T0. https://bitwarden.com/help/delete-your-account.md (accessed 2026-12-24)
- [S38] Metro TV, public holidays and collective leave 2027. Tier T1. https://www.metrotvnews.com/read/kWDCzMJ3-daftar-hari-libur-nasional-dan-cuti-bersama-2027 (accessed 2026-12-24)

## Recommendation

Store these rules as dated data with a source link and a "last checked" date. Check vehicle tax rules every January. Ask five households to show their real tax sheet and bills before the vehicle stage starts. Look at them together, keep no copies, and put none in the repository.
