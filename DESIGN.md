# Niroad: design direction

Reading this as: a developer-tool product site plus a transaction-signing app, for people who run AI agents and trade on Robinhood Chain, in a countersignature-form language, dial ENERGY 3 / RHYTHM 3 / MOTION 3.

Revision, 2026-12-07: the owner found the first build too quiet for the Robinhood Chain memecoin crowd. Raised ENERGY and MOTION from 2 to 3: a hands-on demo where visitors sign with their own mouse or finger, stamps that thump, one dark carbon-paper band, and a token record sheet. The paper concept is unchanged.

## Brief

- Subject: Niroad, an open-source MCP server that lets an AI agent draft Robinhood Chain transactions, and a web page where a person reads the draft in plain words and signs it in their own wallet.
- Audience: builders who use Claude, Cursor or other MCP clients, and Robinhood Chain traders who are curious about agentic trading.
- Job: get people to install the MCP server, and make the signing page trustworthy enough to sign on.
- Token: $NIROAD, launching on Pons. Contract address is unknown until launch.
- Assumptions (owner must confirm or replace): domain `niroadsign.com` (bought through Netlify, which serves its DNS), GitHub `Niroadhub/niroad`, X `@niroadhub`, logo traced to `web/public/logo.svg`.

## Concepts considered

| | Idea | Anchor | Signature | O / F / Fe / P |
|---|---|---|---|---|
| A. Material | The site is a countersignature form: the agent fills the top in machine type, nothing happens until you sign the bottom line | the product literally needs two parties: a drafter and a signer | scrolling the hero draws a signature across the line, then a "Countersigned" stamp lands | 4 / 5 / 4 / 2 |
| B. Formal | Two-ply carbon form: what the agent types on the top copy shows through as an impression on your copy | drafts and signed copies are different documents | typed values bleed through to a carbon copy below | 4 / 4 / 3 / 2 |
| C. Process | Dual control, like a vault that needs two keys turned at once | banks never let one person move money alone | two keys turn together | 3 / 4 / 3 / 3 |

Picked A: it fits the product's real mechanism (the agent drafts, the person countersigns), and it carries through to the sign page, docs and 404. Stolen from B: the carbon-copy palette (blue-black type, ballpoint blue signature) and the 404 as a voided form.

## Concept card

```
Idea:        The agent fills in the form. Nothing happens until you sign the bottom line.
Metaphor:    a two-party countersignature form (bank or legal paperwork)
Signature:   hero signature line; the signature inks itself once the draft fields have typed in (on a phone, once the sheet is in view), then a stamp lands
Emotion:     calm control. Paper, not a trading terminal.
Motion verb: ink in, left to right (pen-stroke wipes, underlines that draw, fills that flood from the left)
Screenshot:  the example draft sheet: machine-typed fields above, a blue signature over the line, stamp tilted
```

## Palette

| Role | Hex | Why |
|---|---|---|
| ground | `#E8EEEA` | safety paper used for cheques: pale, cool, slightly green. Not the warm cream default |
| paper | `#F7F9F7` | the form sheet itself, a step lighter than the ground so sheets read as objects |
| ink | `#16213A` | blue-black typewriter ink. 13.6:1 on ground |
| muted | `#4A5752` | form labels and secondary text. 6.4:1 on ground, 7.2:1 on paper |
| accent | `#2C44C9` | ballpoint blue: only for what a person does (signature, primary action, focus). 7.2:1 on paper, white on it 7.6:1 |
| void | `#A4231B` | stamp red: only for real failure states (rejected, invalid, would revert). 7.0:1 on paper |
| line | `rgb(22 33 58 / 0.18)` | form rules |

Fixed light theme. Reason: the whole identity is a paper form, and the signing screen must be maximally legible. No toggle.

Texture: a faint guilloche (wavy security lines, like cheque paper) on the ground only. Reason: it is the visual sign of anti-forgery paper, which is the product's promise. Never behind text blocks at a contrast-affecting strength.

## Type

| Role | Family | Why |
|---|---|---|
| display | Hedvig Letters Serif 400 | contemporary but slightly odd serif with the gravity of a legal form heading |
| text / UI | Host Grotesk 400, 500, 600 | clean, slightly humanist grotesk for reading and form labels |
| machine | Fragment Mono 400 | used ONLY for what the agent wrote (draft values, addresses, code). Mono means "written by the machine"; the ballpoint signature means "you" |

Scale: fluid, large jump between display and text. Display tracking -0.02 to -0.035em. Body 16 to 18px, 1.55 leading, measure under 65ch. No all-caps labels; form labels in sentence case at 13 to 14px.

## Grid and rhythm

12 columns desktop, 4 on phones, gutter `clamp(1rem, 0.6rem + 1.6vw, 2.5rem)`. Two strong vertical lines: col 1 and col 6. Section spacing moods: tight (hero to statement), airy (statement), normal (lists), full (footer).

Composition plan (each family once):

```
Hero (split frame)        | H1 + paragraph + two actions | example draft sheet (signature) |
Statement                 |   large serif paragraph across cols 2 to 10                    |
Index list (tools)        | tool name (mono) | what it drafts | what you see before signing |
Install (asymmetric pair) | 3 real steps (cols 1 to 5)   | config code block + copy (6 to 12)|
Clauses (terms)           | §1 to §4: what Niroad will never do, set like contract clauses |
Token (data/facts)        | $NIROAD: launch status, contract placeholder, planned perks      |
Footer (finale)           | "Sign here." at display size over a long rule, real links        |
```

Shape: radius 2px on fields and buttons, 0 on sheets (paper has square corners). Stamps are the only rotated element.

Shadow: one elevation only, on the paper sheets (they sit on the ground like real paper). Nothing else lifts.

## Motion

- One easing family from the engine (`expo.out`, `expo.inOut`). Small UI at 0.35s, sheets at 0.9 to 1.2s.
- Reveals: pen-stroke wipe (clip-path from the right edge to zero), not fade-up.
- Hover, primary targets: an ink underline draws left to right; buttons flood with ink from the left. Utility links (legal, social) change color only.
- Page transition: the next sheet slides up over the current one, like turning to a new form in a pad. The sheet carries the destination's form title.
- Stamps: a rubber stamp comes down at 2.4x, lands in 0.3s with `power4.in`, and jolts the sheet it hits. Used for Countersigned, Void, Pending and Live.
- Demo: the visitor's own pointer is the pen. A canvas records the stroke, and "Sign for me" draws the house signature for keyboard users.
- Hero signature: inked 1.9s into the intro, after the fields type in, so the first frame works as a poster. It used to scrub with scroll behind a pinned hero; the third critic pass showed the payoff only appeared after scrolling (revised 2026-12-07).
- At rest: the page is still on purpose. The product's promise is that nothing moves until you act, so there is no idle animation. Life comes from the hero signature, the stamps, the demo and the hover treatments.
- Reduced motion: no smooth scroll, signature shown drawn, stamps shown placed, no wipes.

## Genericness test

A generic model given "landing page for an AI agent wallet tool" lands on a near-black page, a purple glow, a fake terminal and three feature cards. Changed: light safety-paper ground instead of dark, the product's real signing sheet instead of a terminal, an index list of real tool names instead of cards, contract clauses instead of a "security" grid.
