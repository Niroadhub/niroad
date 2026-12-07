# antislop Delivery Gate: Cosign web

Mode: During. Run on the production build (`web/dist`) served locally, 2026-12-07.
Evidence folder: `web/.shots/` (screenshots, report.json per page, audit.txt).

## Block 1: Hard Gate

| Rule | Status | Evidence |
|---|---|---|
| R-02 em dash | PASS | `grep` for em and en dashes across `web/src`, `mcp/src`, README files and LAUNCH.md returns nothing. |
| R-03 mobile layout | PASS | `overflowX: false` on all 5 pages at 390 px. Docs tables restack into label and value rows. Tool names stay on one line. Code blocks wrap. Checked by hand at 375 px on /docs (`scrollWidth - innerWidth = 0`) and on /sign with a draft open. |
| R-17 statistics | PASS | No numbers without a source. The only figures are chain ids, a 30-minute default expiry and testnet amounts, and all of them come from the code. |
| R-18 testimonials | PASS | None. |
| R-23 assets | PASS (placeholder) | The wordmark is plain type. `favicon.svg` and `og.png` are placeholder marks drawn from the site's own signature stroke, and they are listed as such in the handoff. No avatars, logos or stats were invented. |
| R-24 dead nav | PASS | Every internal link was fetched: `/` 200, `/docs` 200, `/sign` 200. A missing path returns a real 404. GitHub and X links stay hidden until the URLs are filled in. |
| R-25 contrast | PASS | Script results: muted on ground 6.43:1, muted on paper 7.15:1, accent on paper 7.15:1, white on accent 7.56:1, void on paper 7.00:1, code label on ink 6.55:1. axe `serious` is 0 on all pages after the faded /sign label was fixed. |
| R-26 dead controls | PASS | Home demo: Draft it, the four example chips, the signature pad, Countersign, Sign for me, Clear, Discard and New request. Copy address on the token record once a contract is set; "Buy on Pons" stays a disabled button until `token.ponsUrl` is set. Desk: Save rules (with address and number validation), Clear rules, Clear history, Check my wallet. Sign page: Open draft, Load a testnet example, Connect, Sign, Discard, Paste another link, Copy (falls back to "Select and copy" when the clipboard is blocked) and the TOC toggle all work. |
| R-27 states | PASS | /desk has a pre-launch open state, connect, short-balance and RPC-unreachable states, empty and filled history, and inline form errors. /sign has empty ("No draft open"), loading ("Reading Robinhood Chain…"), error ("This draft can't be signed" + Void), discarded, declined-in-wallet and RPC-unreachable states. |
| R-28 FAQ | PASS | No FAQ. |
| R-32 keyboard | PASS | `skipLinkFirst: true`, `invisibleFocus` and `noVisibleFocus` are empty, and the k-01 to k-04 frames show the focus ring with a 4 px offset. The site has no dialogs, so there is nothing to close with Escape. |
| R-33 external patches | PASS | Every feature lives in source. |
| R-34 theme toggle | PASS (n/a) | The light theme is fixed on purpose: the paper metaphor, documented in DESIGN.md. |
| R-35 run and click-through | PASS | Production build plus three full shoot passes and audit (0 FAIL, 0 WARN). Clicked by hand: Load a testnet example → draft view with chain check "recipient is a wallet". Discard → Void stamp, buttons disabled, hash cleared. `#d=garbage` → error view. Footer "Sign here." on /sign → focuses Connect wallet and keeps the draft in the URL. With no draft open, the same link focuses the paste field. Docs TOC marks the current section on scroll and starts collapsed on a phone. Copy → fallback message. |
| R-36 fabricated claims | PASS | Every claim describes code that exists: no key field, drafts in the fragment, env limits. "Not on npm yet" and "Not launched yet" are stated plainly. |
| R-37 direction | PASS | DESIGN.md: concept "countersignature form", dials ENERGY 3 / RHYTHM 3 / MOTION 3 (raised on 2026-12-07 for the demo and the louder hero). |
| R-38 fabricated content | PASS | The example draft is labelled "Example only. Not a real transaction." There is no team, partner or customer content. |
| R-39 affordances | PASS | `cursor: pointer` is set in the base layer. Native buttons and links throughout, and every field has a `<label for>`. Every page has `lang`, `<title>` and landmarks. Reduced motion: `reduced.moving: false`, `hiddenText: 0`. |
| R-40 performance | PASS | No raster media on the pages. Fonts are preloaded. Measured: mobile LCP 0.73 to 0.82 s, CLS 0 (0.013 on the 404), heaviest page 176 KB with 101 KB of gzipped JS. |

## Block 2: Purpose-Gate

| Rule | Status | Reason on record |
|---|---|---|
| R-01 gradients/glow | PASS | None used. |
| R-04 icons | PASS | No icon set. The only marks are the check and warning boxes on the checklist and the × on the signature line, both of which belong to a paper form. |
| R-06 type | PASS | Fragment Mono is used only for values written by a machine (addresses, amounts, tool names). Hedvig and Host are chosen with reasons recorded in DESIGN.md. |
| R-07 background pattern | PASS | The guilloche wave stands for cheque security paper, the product's anti-forgery promise (DESIGN.md, base.css comment). |
| R-08 arrows | PASS | No decorative arrows. |
| R-09 badges | PASS | No badges. The stamps ("Countersigned", "Void") record real states of the draft. |
| R-10 glass | PASS | None. |
| R-12 shadows | PASS | Only the paper sheets carry `--sheet-shadow` (a sheet lying on the desk). |
| R-13 glow | PASS | None. |
| R-14 identical cards | PASS | No card grid. |
| R-19 motion | PASS | MOTION 3: an ink wipe, the hero signature inking itself after the intro, stamp thumps, the hands-on demo pad and a page-turn curtain. Nothing idles. |
| R-22 illustrations | PASS | None. |

## Block 3: Liveliness

| Check | Status | Evidence |
|---|---|---|
| Dials declared | PASS | ENERGY 3 / RHYTHM 3 / MOTION 3 |
| Output matches dials | PASS | Sections change shape: split hero, table, steps beside code, § clauses, token facts, big footer line. |
| Focal point per screen | PASS | Hero draft sheet, "Sign here.", Form 404 stamp |
| Structural whitespace | PASS | A fluid section scale steps down on mobile. |
| One accent | PASS | Ink blue on the primary buttons, the signature and the stamp only. |
| Identity motif | PASS | A signature on a ruled line, repeated in the hero, the /sign sheet, the footer, the OG image and the favicon. |

## Outside score

Three fresh critic passes, scored only from screenshots and reports: 7.0, 7.0, then 7.3 / 10 on the build with the demo (Design 7, Usability 8, Creativity 7, Content 7, Semantics 8, Animations 8, A11y 8, WPO 9, Responsive 8, Markup 8).

Applied from the third pass:

- The hero signature inks itself after the intro.
- The phone hero lead is shorter, so the sheet starts above the fold.
- The manifesto is split: one display sentence, with the rest at lead size.
- Docs sections are numbered § clauses, and the decoded draft sits on a paper sheet.
- On a phone, the settings rows are shorter and code blocks scroll sideways instead of breaking commands.
- Disabled buttons use a solid thin border, so dashed only means a clickable chip.
- The muted grey is darker (7.73:1 on the ground).
- /sign has more room above the lead and a 15 px footnote.
- The 404 double rule is gone.
- Nav links have padding for the focus ring.
- "New request" is aligned.

Not applied:

- A real repository URL. It needs the user's GitHub repo; "Clone the repository" links to it as soon as `site.github` is set.

No fresh score exists yet for this build.

Re-run after the fixes: audit 0 FAIL / 0 WARN, axe serious 0 on every page, no small targets, mobile CLS 0 (0.013 on the 404).
