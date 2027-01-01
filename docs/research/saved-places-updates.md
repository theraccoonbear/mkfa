# Keeping saved places up to date

For #216 and the order of #206. Sources were read on 2027-01-01. The decision is proposed in [ADR-1216](../adr/1216-saved-places-keep-themselves-up-to-date.md).

- **Read**: on the page that is linked. **Reported**: by somebody other than the maker of the product.
- **Measured**: from a file or a service, as described there. **Inferred**: a conclusion drawn here. **Not known**: no source settles it.

Nobody was signed in, no account or project was made, and no real list was used. No phone was at hand: what needs one is in #218.

## Result

1. **New places come in at once** by two ways that need nothing from Google: sharing from Google Maps to a list of mkfa (#215), and saving in mkfa itself (#219, #220).
2. **The scheduled export is the safety net.** Nothing fresher than two months comes by itself for an account in the United States. It catches what was saved only at Google, and is the only way to see changes and removals made there.
3. **Fetching it needs no backend and no verification for one person.** Google Cloud has a "Personal mode" for apps whose only user is their maker: no warning, no expiry after seven days.
4. **For the public there is no easy way.** Reading an export in Drive that the app did not create needs a restricted scope, with yearly verification.
5. **Once a year** the schedule has to be made again. mkfa can open the page with everything chosen.

## How fresh each way is

| Way | Addition | Change | Removal | What the user does |
|---|---|---|---|---|
| Save in mkfa, from the map or a search | At once | At once | At once | The saving itself |
| Share from Google Maps | At once | Not seen | Not seen; take it out in mkfa | 2 or 3 taps for each place (inferred) |
| Export on demand | Minutes to days, mostly the same day (read) | The same | The same | Open the link and confirm |
| Scheduled export | Up to 2 months, and the time for the export | The same | The same | Once a year |
| [Data Portability API](https://developers.google.com/data-portability/schema-reference/save) | On request | On request | On request | Not available: [EU countries, Switzerland and the United Kingdom only](https://support.google.com/accounts/answer/14452558) |

"At once" for mkfa's own ways is a property of the design, not a measurement.

## Sharing from Google Maps

**What arrives.** Google does not document it. Reported:

- It is an ordinary `SEND` of `text/plain`, by a [short answer of 2020](https://stackoverflow.com/a/62399002).
- The one example found, in a [comment there](https://stackoverflow.com/questions/62398370), is a name, a phone number and a link of `maps.app.goo.gl`, all in one line and without a position.
- [GeoShare](https://github.com/jakubvalenta/geoshare), an app for such links that is still maintained, treats the position as something to be asked for, which fits.

Which parts there are today, in which order, and whether the name is always among them is **not known** (#218). So the whole text is to be stored, and read by a function that can be replaced.

**How many taps.** Google Maps moved to Android's own share sheet [in April 2024](https://9to5google.com/2024/04/10/google-maps-share-sheet/) on Android 14. In 2025 a smaller sheet with "Share this place", "Copy link" and a collaborative list was [reported](https://www.androidauthority.com/google-maps-share-sheet-update-3571897) to come before it (read in a search result only; the page refused the request). So it is "Share", perhaps "Share this place", and the list: 2 or 3 taps.

**One target for each list.** [Direct Share](https://developer.android.com/develop/ui/compose/sharing/direct-share-targets) lets an app offer targets of its own in the share sheet. Read there:

- They are dynamic shortcuts with a category, and the app receives the text with the id of the chosen one.
- The sheet shows a fixed number and ranks them. Use improves the rank. A place in the sheet is not promised.
- They also appear when the icon of the app is held. The limit for shortcuts applies; in [Android's source](https://github.com/aosp-mirror/platform_frameworks_base/blob/master/services/core/java/com/android/server/pm/ShortcutService.java) the default is 15 for each activity.
- A tap on a target "must" lead to a screen about that target. Storing without any screen goes against that. A small panel that says where the place went, with "Undo" and "Other list", meets it and asks for no tap.

Because the rank is not in our hands, mkfa's plain entry has to work as well: it stores to the list used last, with the same panel. By that the number of taps is the same.

**Without a signal** all of this works, because nothing is asked of anybody. Whether Google Maps itself can share without a connection is not known.

**Name and position without Google**

| Way | Gives | Judgement |
|---|---|---|
| The name in the text, looked up in open data (#208, #209) | Kind and position, if the name is unique in the covered area | Used. With several of the same name the user chooses |
| The next export | The address with both ids, and so the hint of #207 | Used: it completes the place, up to two months later |
| The position set by hand (#213) | Position | Used when nothing else helps |
| One request for the short link, reading only the address it leads to | Name and position, in the [examples of 2023](https://asilichenko.blogspot.com/2023/09) of a developer | A decision of the owner, off at first (#223). See "Left out" for the line |
| Reading the page behind the link | Position | Left out |
| Places API | Everything | Left out: its [terms](https://cloud.google.com/maps-platform/terms/maps-service-terms), section 15.2, exclude a map that is not Google's |

## Saving in mkfa

**From the map.** The tiles that mkfa draws already have a layer [`poi`](https://openmaptiles.org/schema/#poi) with name, class and position, and MapLibre's package for React Native has [`queryRenderedFeatures`](https://maplibre.org/maplibre-react-native/docs/components/map/) to ask what is under a finger. So a tap on a named place gives name, kind and exact position without a request, also on a kept map.

Measured on one tile of OpenFreeMap of 2026-12-27, zoom 14, around the State Capitol in Madison: 1,858 entries, 721 with a name, among them 80 of the class restaurant, 34 bar, 21 cafe and 27 park (the classes counted with and without a name). This is one tile of a city centre and says nothing about completeness; #208 measures that.

**By name.** This needs data on places on the phone or a service. #208 decides, and #141 wants the same for addresses.

**Back to Google Maps.** [Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) open a search by name or position in Google Maps, without a key.

**The price:** a place that is saved only in mkfa is not in Google's list. Nothing can write it there for a US account, as far as the pages read here say. Who wants it in both saves it in Google Maps and shares it.

## Google's export

[Google's page](https://support.google.com/accounts/answer/3024190) says:

- A schedule makes an export "every 2 months for one year", the first one at once. No other interval is named, for the page or for the link below. So there is no shorter one, and no way to extend a schedule is described.
- An export takes "from a few minutes to a few days", mostly the same day. So the data can be **two months and some days** old, and grow older without limit once the schedule has ended.
- It can go to Google Drive, Dropbox or Box. OneDrive was "temporarily unavailable".
- Accounts in the Advanced Protection Program get no schedule, and single exports only after two days.
- An app may open Takeout with products, target and interval chosen: `https://takeout.google.com/settings/takeout/custom/PRODUCTS?dest=drive&frequency=2_months`. Google calls this a work in progress. The name of the product *Saved* in it is not known (#218).

**More often.** An export can be requested by hand at any time, with the same link and a confirmation. No number of permitted requests is published. Whether several schedules can run side by side, a month apart, is not known (#218); if they can, the lag is halved for one more set-up a year. This is a use that Google's page does not describe, so nothing is to depend on it.

**The renewal cannot be avoided.** A robot that presses the buttons is left out below. mkfa can notice it in time: the newest export is older than 75 days (two months and two weeks for delays), or 11 months have passed since the first one. Then it reminds, and a tap opens the link (#222).

## From Google Drive to the phone

Restricted, sensitive and other scopes are as in [Google's list](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).

| Way | Once, by the user | To register | Lasts | One person | Public |
|---|---|---|---|---|---|
| **A** Android's folder picker on Google Drive | Choose the folder | Nothing | Until the folder is moved or deleted | **Not known**; "no" in 2019 | The same |
| **B** Drive API, `drive.file`, folder picked once | Consent, pick the folder | Cloud project, Android client | Until withdrawn | **Doubtful** for files added later | No restricted scope, so no yearly verification |
| **C** Drive API, `drive.readonly`, project in Personal mode | Consent | Cloud project, Android client | Until withdrawn | **Yes, by the documentation** | No: its maker only |
| **D** as C, project "External", in Testing | Consent every 7 days | The same, and test users | 7 days | No | 100 testers, no |
| **E** as C, "External", in production, not verified | Consent past a warning | The same | Until withdrawn | Yes | 100 users in the life of the project |
| **F** as C, verified | Consent | The same, home page and privacy policy on a domain of our own, video, review | Until withdrawn | Needless | Only if Google permits the kind of app |
| **G** Script in the user's own account | Paste a script, allow it past a warning, copy a link | Nothing | Until withdrawn | Yes | Yes, for who can do this set-up |
| **H** An app that copies a Drive folder to the phone | Install it, sign in, choose both folders | Nothing | As that app | Yes | Yes, with another company's app |
| **I** Dropbox in place of Drive | Accounts linked at Takeout, consent | App at Dropbox | Until withdrawn | Yes, with a Dropbox account | After approval from 50 users on |

`drive.metadata.readonly` is restricted too and gives no content. `drive.appdata` sees only what the app itself stored.

**A. Folder picker.** [Android's documentation](https://developer.android.com/training/data-storage/shared/documents-files) gives lasting access to everything in a chosen folder, also in cloud storage, if the storage app offers folders. Google Drive did not [in 2019](https://stackoverflow.com/a/59390835). No newer statement was found. It is the easiest way by far if that has changed, and takes a minute to try. A single file can be chosen in Drive, but each export is a new file.

**B. `drive.file`.** Google describes it as access to files that the app created, or that the user opened or picked with it. The [picker](https://developers.google.com/workspace/drive/picker/guides/desktop-mobile-picker) works on Android without a backend and has an option for folders, but the page does not say what a picked folder gives. A developer [reports](https://groups.google.com/g/google-apps-script-community/c/3aPYQeoWWSY) that files can be added to such a folder while the folder itself cannot be read. Inferred: new exports are not covered. To be tried once there is a project, because it would be the narrower permission.

**C. Personal mode.** [Google](https://support.google.com/cloud/answer/15549945) says: such projects are for the one account that made them, need no verification, have no cap, no expiry after seven days and no warning. It is chosen once and cannot be changed into another kind later. One page does project and client [in a single step](https://support.google.com/cloud/answer/15544987), and Android is among the types. That `drive.readonly` is allowed there follows from "no verification" and is not said outright; it has not been tried.

On the phone, Google's [AuthorizationClient](https://developer.android.com/identity/authorization) asks once and then hands out tokens of one hour "without any user interaction", and takes a plain `Context`, which a background task has. So no backend, no refresh token in the app and no secret in this repository.

Ends when: the user withdraws it; the signing key changes; or the client is not used for [six months](https://support.google.com/cloud/answer/15549257), when Google deletes it after a mail. A daily look keeps it in use.

**D and E.** [Testing](https://support.google.com/cloud/answer/15549945) ends every consent after seven days. Without verification, production shows a warning and is capped at 100 new users, for good.

**F. Verified.** [Google](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) asks for a review with a video, and a new one every year. The yearly **security assessment** by an approved company is for apps that can reach the data "from or through a third-party server". Inferred: an app that reads on the phone only might be spared, but Google decides. Its price is set by the assessors and is not on the pages read. Before all that, Drive permits restricted scopes only to apps for backup and sync, productivity and education, and reporting and security. mkfa is not clearly any of these.

**G. Apps Script.** A few lines in the user's own account answer a request with the lists of the newest export.

- As a [web app](https://developers.google.com/apps-script/guides/web) that runs as its owner, it needs no timer: it looks when it is asked. mkfa keeps its long address like a password. Whoever has that address can read the lists, and only those, which is narrower than C.
- With a timer, it could copy the lists into one file whose content is replaced, for a single file picked as in A or B. That file is then the same each time. Not tried.
- Google shows its "unverified" warning [even to the author](https://developers.google.com/apps-script/guides/client-verification) with an ordinary account.
- [Limits](https://developers.google.com/apps-script/guides/services/quotas): 6 minutes for a run, 90 minutes a day for timers. Enough for an export of *Saved* alone. They can change without notice.
- It breaks silently for the app when Google changes the script environment; its owner gets a mail only when a timer fails.

**H. Another app.** [Autosync for Google Drive](https://play.google.com/store/apps/details?id=com.ttxapps.drivesync) is one that keeps a folder on the phone equal to one in Drive. mkfa then needs lasting access to a folder of the phone, which Android documents. The price: one more company can read the files, it must not be stopped by Android's battery saving, and mkfa cannot tell why nothing arrives.

**I. Dropbox.** Its [authorisation](https://docs.dropboxapi.com/dropbox-api/docs/oauth) works on a phone without a secret and with lasting consent, and there is no yearly assessment on the pages read. But Takeout writes into its own app folder there, so mkfa would need access to the whole Dropbox. It needs an account there, and the lists lie with one more company.

**The backend** (#14) is not needed for any of these. With it, the data would pass through a server, which brings in the security assessment and makes a place where lists could leak.

## How it fails, and what is seen

| Failure | Noticed by | What the user sees |
|---|---|---|
| The schedule has ended, or Google stopped it | Age of the newest export | Reminder with the link |
| Consent withdrawn, client deleted, key changed | Authorisation asks for the user again | "Connect again" at the lists |
| Drive is full | No new export | The same reminder |
| Export without *Saved*, or cut off | The reader of #207 | What is wrong; the lists stay as they are |
| Google changes the format | Rows that cannot be read | The same |
| Android holds the daily task back | Later fetch | Nothing; the next start fetches |
| The app was replaced by one with another key | All data of the app is gone (ADR-1106) | The first load by hand, or a new fetch |

## Left out, and why

- **Reading Google Maps pages, or the public link of a list, by a program.** The [terms of Google Maps](https://www.google.com/help/terms_maps/) (2026-01-27, section 2) forbid copying content, loading it in bulk, and using it to make a data set for a similar service. The [Terms of Service](https://policies.google.com/terms) add automated access against `robots.txt`. A list would also have to be made public first.
- **Driving Takeout with the user's session.** It needs the user's sign-in in a program, and the Terms of Service forbid going around protective measures. Takeout can ask for the password again before a download, to protect the data. Its [`robots.txt`](https://takeout.google.com/robots.txt) closes `/u/`. Exporting is meant for the person.
- **Reading the screen or the notifications of Google Maps.** Not looked into: it needs rights over the whole phone that are out of proportion.

**The line for short links.** Following one link that the user has just shared, once, and reading only the address in the answer copies no content and loads nothing in bulk. Whether Google sees it the same way is not written anywhere that was found. `maps.app.goo.gl` has no `robots.txt` (it answers 400, measured). So it is off until the owner decides, and everything works without it. Nothing was tried here.

## The set-up, once

1. **On a computer, at [Takeout](https://takeout.google.com):** "Deselect all", choose only *Saved*. "Next step". "Add to Drive", "every 2 months for 1 year", ZIP. "Create export".
2. **On the phone, in mkfa:** saved places, "Connect Google Drive", choose the account, agree.
3. **In Google Maps, once:** share any place. If mkfa's lists are not among the first targets, hold mkfa's icon there and pin it ([reported in 2020](https://9to5google.com/2020/03/02/google-pixel-android-share-menu-pin-update/) for Pixel phones, not checked on Android 16).

For way C, the owner does this before step 2, once:

1. Open the [page for Personal mode](https://console.cloud.google.com/auth/overview/personal) with the Google account that has the lists.
2. Application type: Android. Package name `io.github.theraccoonbear.mkfa`. SHA-1 `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`. Accept the terms, "Continue".
3. In the same project, switch on the Google Drive API in the API Library.

The SHA-1 was measured on the published APK of 2027-01-01. It is that of the public debug key (ADR-1106): a key of our own needs a new client. Nothing from these steps has to be handed over or stored. Whether Google asks for more on the way, such as a billing account, was not seen.

## To repeat the measurements

- SHA-1: `apksigner verify --print-certs mkfa.apk`, or any other reader of the signing block.
- Tile: the address is in `https://tiles.openfreemap.org/planet`; tile 14/4124/6015, layer `poi`, counted by class.
