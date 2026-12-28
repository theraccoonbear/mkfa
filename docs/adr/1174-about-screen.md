# ADR-1174: The About screen is opened from the list of recordings and repeats no list of its own

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

The app needs one place that says what it is, which build is running, whose data it shows and where to report a problem (#174). The first screen is the map in the browser and on Android and the recorder on iOS (ADR-1094). The map screen's row has three buttons, which just fit on a phone, and every screen has one parent (ADR-1040).

## Decision

- **Where:** a button "About mkfa" at the top of the list of recordings, beside the units and "Open GPX file". The list is one tap from the first screen on every platform. The button is there too when the recordings cannot be read, because a report of that needs the build. The parent of the screen is the list.
- **Artwork:** the kit's horizontal lockup, the symbol beside the lettering, on its own white ground, which is that of the app. `make illustrations` writes it as data, as for the illustrations (ADR-1146). Its one group becomes the same transform on each of its shapes.
- **Build:** the version of `app.json` and the commit that raw data name too (ADR-1076), from one module, `build.ts`. The version is 0.0.0 until there is a scheme, and the screen says so. Without a commit it says "not known".
- **One source for each statement.** The credit of the map, the credit of the heights, the names of the land sources and the sentence about boundaries come from the code that shows them elsewhere, where they stay. The terms are links to the ADRs that record them, because they are long, differ by county and are still being checked (#140).
- **Links** have fixed addresses, without the build or anything else in them. In the browser they are real links with `noreferrer`, so the other page is not told where it was opened. "Report a problem" leads to the list of issues, which can be read without an account.
- **Help pages** (#155) become the first entries of `APP_LINKS` in `about/links.ts`.

Rejected: a fourth button on the map screen, which would take a second row from the map or the answer; a link below the privacy text there, which has to be scrolled to and does not exist on iOS; the header of the list, whose title would break with large text on a narrow phone.

## Consequences

- From the map it is two taps.
- The screen loads nothing and works without a connection; its links do not.
- A build of a pull request in CI names the merge commit that GitHub makes for the check, not the head of the branch. An APK that CI takes from its cache names the commit it was built from, whose app is the same.
- The iOS build does not pass the commit, so it says "not known".
- The ADRs behind the terms are written for developers. The page of terms and privacy of #140 can replace those links.
