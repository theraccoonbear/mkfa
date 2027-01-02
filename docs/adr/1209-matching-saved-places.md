# ADR-1209: A saved place is matched without asking only when nine in ten such matches are right

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

ADR-1208 says where kind and position of a saved place come from. This is how a place is found there (#209). A wrong match is worse than none, because it looks right.

There are two cases. An entry of an export has a hint that is typically 3 km off (ADR-1207). A place that comes in another way can have an exact position (ADR-1216).

The measurement uses the public places of #208: every other one of the 1,393 of the large list (697) to set the limits, the rest (696) and the 100 chosen places to check them. The data is that of ADR-1208. Hints are moved by errors drawn from those measured in #208.

## Decision

**Likeness.** The words of both names are compared: their shared weight over that of all words, where rare words weigh more. Case, accents, punctuation, small words and common abbreviations do not count.

**How sure.** The confidence is the share of right answers in the half that sets the limits. A neighbour among restaurant, cafe and bar counts as right here, since both names are of the same place.

| Names | With a hint, within 12 km | With a position, within 1 km |
|---|---|---|
| All words the same | 95% of 389 | 97% of 367 |
| Likeness 0.7 and more | 79% of 97 | 95% of 84 |
| Likeness 0.5 to 0.7 | 71% of 78 | 88% of 67 |
| Less | not offered | not offered |

**The limit is 90%.** From there on a match is used. Below, it is a suggestion to confirm, with up to five candidates, and gives no kind by itself. So with a hint only the same words match, and with a position also similar ones.

**1 km for a position,** because sources mark a park or a trail at different points:

| Radius, 697 places | Right | Next kind | Wrong place | Wrong kind |
|---|---:|---:|---:|---:|
| 250 m | 336 | 49 | 0 | 10 |
| 500 m | 368 | 50 | 0 | 11 |
| **1 km** | 387 | 49 | 3 | 11 |
| 2 km | 398 | 49 | 8 | 11 |

**The result** is one of: matched, suggested, none, outside, position unknown. A place is "outside" when it is further from the covered area than the radius, or outside of it and not found. It names the version of the data and of the matching, so that a place can be matched again when either changes.

**Without hint and position** a place is never matched. Places with the same words anywhere in the area are offered as candidates: of 1,000 places elsewhere in the world, 42 have a namesake here and 23 exactly one, so even a single one is a guess.

**Kinds from the name.** Words that are sure give a kind without a match, and the result says that it comes from the name. "Trailhead", "State Park", "Natural Area" and the like mean "hike" by definition. For the others the category of the source agreed with the word for 89 to 98% of the names, in both sources. A business called after the outdoors ("Trailhead Bar & Grill") is no place to hike. Data that contradicts the word is not considered: a trailhead is not matched with the park of that name.

## Rates

Answers that are used without asking, and the rest:

| | Right | Next kind | Wrong place | Wrong kind | Suggested (right one among them) | None or outside |
|---|---:|---:|---:|---:|---:|---:|
| **100 places, hint** | 48 | 5 | 3 | 2 | 20 (17) | 22 |
| 100 places, position | 57 | 6 | 0 | 3 | 7 (7) | 27 |
| 100 places, position 300 m off | 53 | 6 | 0 | 3 | 8 (8) | 30 |
| **696 places, hint** | 350 | 36 | 8 | 6 | 173 (138) | 123 |
| 696 places, position | 415 | 46 | 0 | 10 | 65 (60) | 160 |
| 696 places, position 300 m off | 410 | 46 | 0 | 10 | 68 (63) | 162 |

Of what is used, 9% (100 places) and 4% (696 places) are wrong with a hint, 5% and 2% with a position. Of the 100 places that are not matched with a hint, 32 have a kind from their name.

With the files of the app (ADR-1208), which have repeats removed and other outlines, no number of right or wrong answers in the table differs by more than 4.

When the place itself is taken out of the data, 5 of the 100 and 20 of the 696 are still matched, with a namesake nearby.

## Consequences

- With a hint, a fifth to a quarter of the places need a tap (#213), and about a fifth stay unknown or have only the kind of their name.
- Most wrong kinds are a matter of opinion of the source: a hotel listed as a theatre, a music bar as a venue. A limit does not help there, only correction by hand.
- Chains remain the weak point with a hint: when several of one name lie more than 1 km apart, the place gets a kind and no position, but the only one that is known nearby is taken, even if another one was meant.
- The names in the sample are those of agencies and Wikivoyage, not Google's. The rates are an estimate until a real list has been imported.
- The places that a name speaks for were partly drawn by such words, so the sample says little about kinds from names. The figure for that is the one from the whole data.
- `scripts/research/place-matching.mjs` repeats all figures.
