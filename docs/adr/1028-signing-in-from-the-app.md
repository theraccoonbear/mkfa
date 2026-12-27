# ADR-1028: Signing in is optional, in one quiet place, and the session stays on the device

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

ADR-1014 decides how the backend signs users in and hands the app a session. This is the app half (#28), for the browser and Android. The backend has no address yet. The app is meant to have no sign-up nags, and today an account gives nothing: recordings are not uploaded before #44.

Read on 2026-12-26:

- [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252): the system browser, never a view of the app's own; a private scheme has to be a reversed domain name.
- [expo-web-browser](https://docs.expo.dev/versions/latest/sdk/webbrowser/) opens a Custom Tab, or the browser there is, and closes it when a link opens the app again. Its `openAuthSessionAsync` is on Android the same tab with listeners in JavaScript, which are gone when Android ends the app.
- [expo-secure-store](https://docs.expo.dev/versions/latest/sdk/securestore/): "values are stored in SharedPreferences, encrypted with Android's Keystore system", and its plugin leaves them out of backups.
- Buttons: [Google](https://developers.google.com/identity/branding-guidelines) prescribes texts, colours and its unchanged "G", and wants to be at least as prominent as the others. [Facebook](https://developers.facebook.com/documentation/facebook-login/userexperience/) prefers "Continue with Facebook" in white and its blue; its "f" comes from its brand centre only. [GitHub](https://brand.github.com/foundations/logo) does not mention sign-in buttons and wants to be asked before its logo is used.

## Decision

**One setting.** `MKFA_BACKEND` in the `Makefile` is the origin of the backend, for all builds. While it is empty there is no link, no screen and no request about accounts. iOS has none in any case until it is tried on a device (M6).

**One place.** "Account" is a plain link below the list of recordings. Nothing else mentions accounts, nothing is asked of the backend before the screen is opened, and a session that has ended is said there and nowhere else. The screen says first that mkfa works without an account and what an account does not do yet.

**The attempt.** State and verifier are made anew for each attempt and kept until the browser comes back or another attempt begins, so there is one at most. A return with another state is ignored without a word. An attempt is used up before its code is sent. On Android it lies beside the session, because Android may end the app while the browser is in front. In the browser it is in `sessionStorage`, so that two tabs do not spoil each other's.

**Return to the Android app:** `io.github.theraccoonbear.mkfa:/signed-in`. It is a scheme for now, because links that only this app can open need a file on a domain. Another app can claim the scheme as well; it gets a code that is useless without the verifier, but it could also run a sign-in of its own (ADR-1014). To be replaced once there is a domain. The address is read through [expo-linking](https://docs.expo.dev/versions/latest/sdk/linking/): when Android has ended the app, it restores the activity first and then hands it the return, which React Native's `getInitialURL` does not see.

**The browser opens in the app's task.** By default expo-web-browser starts it from an activity of its own in a separate task. When Android has ended the app under the browser, that task stays, and the next sign-in only brings it to the front with the old page: the new address is never opened (seen on the emulator, #28). In the app's task, the return to the app closes the page, and nothing is left over.

**Return to the browser:** the address of the page itself, without fragment. The code is taken out of the address and the history at once.

**The session on Android** is encrypted with a key in the Android Keystore, by expo-secure-store. Neither it nor an error of a request is logged. The two permissions for fingerprints that the package brings are removed; mkfa does not ask for one.

**The session in the browser** is in `localStorage`. A browser has no keystore, and no place there is safe from a script that runs in the page:

| Place | Against an injected script | Otherwise |
|---|---|---|
| **`localStorage`** | Can be read and taken away | Signed in until signing out |
| `sessionStorage` | The same while the page is open | Signs in anew in each tab |
| Memory | Harder to read, but the script can make requests | Signs in anew at each load |
| `HttpOnly` cookie | Cannot be taken away, but the script can make requests | Another protocol than ADR-1014, with protection against forged requests, and on the same site only |

A stolen session works until it expires or somebody signs out everywhere (ADR-1014), and opens nothing but the account's data. The page loads no script from elsewhere. So what counts is who can put a script on the origin, and that decides the next point.

**Not on GitHub Pages.** All previews and all projects of the account share that origin (ADR-1010, ADR-1059). The browser build therefore treats a host under `github.io` as if there were no backend, whatever the setting says. Signing in there needs an address of its own for the page.

**Signing out leaves the recordings on the device**, and so do an ended session, signing out everywhere and deleting the account. They were there before the account, may be the only copy, and signing out must never cost one. On a shared device they have to be deleted one by one, as before. What happens to them when somebody else signs in on the same device is for #44, which first gives recordings an account; until then signing in does nothing to them.

**Signing out works offline.** The device drops the session first and tells the server after that. If that fails, the session there can be used by nobody and expires. Signing out everywhere and deleting the account need the server and change nothing without it.

**After removing a provider** the screen says that devices stay signed in and points to signing out everywhere.

**Buttons** say "Continue with …" for all three, in the colours each provider asks for. Google has its "G", cut out of the [button it offers](https://developers.google.com/static/identity/images/signin-assets.zip) for download. The other two have no logo: a name is enough to say what the button does, and the logos have conditions that the owner would have to accept.

**Packages:** expo-web-browser, expo-secure-store, expo-crypto and expo-linking, all of the Expo version in use. expo-auth-session and AppAuth are clients for a provider; here the provider is the backend's business (ADR-1014).

**Tests.** `make web-test` and the emulator use the server's own code on PGlite, with the stand-in for the providers from its tests. The browser is tested with a second build, since what is published has no backend. The build for the emulator has the address `backend.mkfa.test`.

## Consequences

- When the backend gets an address: `MKFA_BACKEND` in the `Makefile`, and on the server `AUTH_REDIRECTS` with the scheme above and, if the page has moved to an origin of its own, its exact address.
- The emulator has a plain browser and not Chrome. Chrome may refuse to open an app after a redirect that no tap has led to, as when a provider remembers the user and asks nothing. That has to be tried on a phone.
- White on Facebook's blue has a contrast of 4.2 to 1, less than the 4.5 of WCAG for text of this size.
- After the app has been removed with its data kept (#108), the key is gone, and one is signed out.
- Switching to another app during sign-in and back, by the recent apps and by the launcher, has to be tried on a phone.
