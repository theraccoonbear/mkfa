# ADR-1166: The clean-up of the track is named KFA

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

The judgement of fixes (ADR-1074) and the smoothing of the judged route (ADR-1099) are what turns the received points into the route that is drawn and calculated with. Text for users, such as the card of #153, can credit that work by a name.

## Decision

- **KFA**, Key Facilitated Ablation, names the judgement as a whole, with the judged route it gives. Ablation is taking implausible fixes out of use. The key is the plausible fixes, against which the others are judged.
- The full name of the project is **Mapper with Key Facilitated Ablation**.
- The terms of CONTEXT.md, such as judgement and judged route, stay.
- Identifiers in the code are not renamed, to avoid churn.
- User-facing text may use the name, always with a plain explanation beside it.

## Consequences

The stored fixes, the calculation and the text in the app do not change with this decision.
