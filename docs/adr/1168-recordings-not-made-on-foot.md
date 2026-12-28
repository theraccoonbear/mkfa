# ADR-1168: A recording that was not made on foot is shown as recorded, without KFA

- **Status:** Accepted; steps 1 to 3 of #168
- **Date:** 2026-12-27, parts on foot and step 3 on 2026-12-28

## Context

KFA (ADR-1166) judges fixes for travel on foot, at most 12 mph. ADR-1074 accepts that a ride is cut to pieces. In fact hardly a piece remains: of a drive the screen showed one point, a distance of 0, and a sentence that there was no position for its whole duration, although all positions had arrived (#168).

A recording of a drive has to be told from a walk with bad reception. The positions alone cannot do it: the fixes of a receiver that slides away agree with each other (ADR-1074).

## Decision

This replaces what ADR-1074 says about rides. Its limit to foot travel stays, and so does the judgement itself: the measured speed only decides whether KFA applies.

**Detection** (`packages/core/src/travel.ts`). `TravelFinder` reads the received fixes as they come and gives the fast stretches, and whether anything on foot remains.

- A fix is **fast** when two speeds are above 6 m/s (13.4 mph), both over the 60 s around it: the straight distance over the time, and the median of the speeds that the receiver measured. At least 40% of the fixes there need a measured speed. The limit lies above the [marathon world record](https://en.wikipedia.org/wiki/Marathon_world_record_progression), 13.2 mph, and just below where KFA gives way.
- A **fast stretch** has at least 2 minutes of fast fixes. Up to 5 slower minutes between fast ones belong to it, such as a traffic light. A gap counts as fast when the fixes on both sides are.
- A recording is **not made on foot** when it has one fast stretch and less than 5 minutes before it and after it. A pause adds no time.
- **Without any measured speed**, as in a GPX file, 10 minutes have to be fast without a break, and the way must not turn back by more than 120 degrees at any fix. #168 asks for 10 minutes and for neighbours that agree; that they are unbroken is added here, since slides that follow each other would pass otherwise.
- **In doubt KFA applies as before.**

**A walk and a ride in one recording** (`packages/core/src/divided-route.ts`), such as a hike and the drive home. When a fast stretch is found and at least 5 minutes on foot remain, the recording is divided:

- Less than 5 minutes between a fast stretch and the beginning or the end of the recording belong to that stretch. Between two fast ones there is always more, or they would be one.
- Each part on foot is judged alone, as if it were a recording of its own. KFA sees no fix of a ride.
- A ride is shown as received, with the steps from the last fix on foot and to the next one, so that no way is lost. As everywhere, fixes more than 15 s apart are not connected (ADR-1005), nor are those on both sides of a pause.
- The fixes are read a second time for it, since a ride is known only when all of them have been read. A recording without a fast stretch goes the same way as before, with the same route and numbers.
- When none of the parts on foot has a reliable route, nothing is claimed about a ride either, and ADR-1178 applies to the whole recording.

**What is shown of a recording not made on foot.** The line as received, its distance, the duration, the average, and the highest measured speed, as the median over 10 s so that a single wrong one does not count. The numbers are labelled as recorded and not cleaned up. There is no pace, moving time, climb, profile or splits, and the heights of the ground are not asked for. Only time in which fixes are more than 15 s apart (ADR-1005) is called time without a position; what the list of gaps (ADR-1160) has told of is not named again. The list has the received distance.

**The card** comes before the numbers. Above 45 mph for 2 minutes without a break it has a playful sentence, then a plain one that says the same for everybody and explains KFA. Below that, for example for a bicycle, there is only a neutral sentence: the app does not guess the vehicle.

**What is shown of a walk and a ride.** Distance, duration, moving time, climb, profile and splits are those on foot, under the word "On foot". A card says that a part was too fast for walking, is shown as recorded and is not in those numbers. Each ride has a line of text with its own distance and duration, "as recorded". On the map it is a white line with dark edges, unlike the single line of the route, so that the two can be told apart without colours. Not a dashed line: the Android emulator did not draw one (ADR-1119). The list has the numbers on foot.

- The duration on foot ends with the last fix before a ride, and begins with the first one after it. Time without a position between the two belongs to neither. After a ride at the end nothing more is counted, so a recording that goes on at home adds nothing.
- The list of gaps (ADR-1160) stays that of the whole recording. The time without a position that is named beside the numbers is only that on foot.
- "Points as received" and the corrections are about the parts on foot.

**The user has the last word.** On the screen of a recording, "This was on foot" applies KFA to all of it, and "Show as recorded" to none. The choice comes before what was found, can be undone, and is for the whole recording, not for a part.

**Where the choice and the note are kept.** #168 expected a migration of `recordings.db`. ADR-1159 avoids one, since every older build would then refuse to open the recordings, and that cannot be taken back. So:

- The choice is a setting of the app: a line with the id of the recording, the time of its beginning and the choice. The line goes when the recording is deleted. It survives a restart, an update and a new calculation. Clearing the data of the app removes it with the recordings.
- What the numbers in the list are of stands in `summary_version`, behind the version and together with the choice. An older build takes that for another version and calculates its own numbers.
- A later migration for another reason can take both over.

**The list** says "The part on foot", "Not on foot" or "As recorded" below the numbers that are not those of a whole recording after KFA.

**The preview of a GPX file** shows each recording as it will be shown once it is added, by the same functions, so a file of a drive has its whole way. A file can have up to 100 tracks, each a recording of its own. Their numbers are added up, and one that was not made on foot is then a ride beside the others. All rides together have one line of text.

**Following a route** (ADR-1119) is offered for what was on foot only, and the button then says "Follow the part on foot". A recording without a part on foot has no such button, nor has one without a reliable route (ADR-1178), nor one that the user wants as recorded: for that there is no route on foot, and "Undo this choice" brings it back. One of those that was chosen before is not followed any more, and the record screen says why. What the user says of a followed recording counts at once.

**Just after Stop** the record screen shows the recording in the same way: the card, the numbers on foot under the words "On foot", and the ride in its own line. A drive has the words "As recorded" above its numbers. The map is fitted once that is known. For a long recording with a ride this takes a moment, and the screen says so. While recording nothing changes: a stretch is known to be fast only after 2 minutes, and nothing is claimed before the recording is finished.

**The card of what KFA cleaned up** (ADR-1153) is about the parts on foot only, and leaves out what is near a ride or may have been one.

**The stored fixes and the files stay as they are.** The limits are among `JUDGEMENT_SETTINGS`, so the summaries are calculated again once. They are so again for the parts on foot.

## Result

Synthetic travel with an error of about 3 m, a fix a second, seed 101. `scripts/dev.sh node packages/core/tools/travel-report.ts` prints this and more. "Before" is the distance after KFA.

| Travel | True, mi | Before, mi | Now, mi | Card | Without measured speeds |
|---|---|---|---|---|---|
| Drive at 30 mph, 20 min | 9.99 | 0.00 | 9.99 | neutral | the same |
| Drive at 50 mph, 20 min | 16.65 | 0.00 | 16.65 | playful | the same |
| Drive at 70 mph, 20 min | 23.31 | 0.00 | 23.31 | playful | the same |
| Stop-and-go, 50 s at 35 mph, 30 s at rest | 9.72 | 0.00 | 9.75 | neutral | KFA |
| Drive at 45 mph with stops of 90 s | 15.75 | 0.00 | 15.79 | neutral | KFA |
| Flight at 500 mph with gaps of 4 min | 249.86 | 0.00 | 149.59 | playful | the same |
| Bicycle at 14 mph | 7.00 | 7.00 | 7.00 | neutral | the same |
| Bicycle at 15 mph | 7.50 | 0.03 | 7.50 | neutral | the same |
| Bicycle at 8 to 22 mph | 13.59 | 3.63 | 13.59 | neutral | KFA |
| Bicycle at 10 mph | 5.00 | 5.00 | 5.00 | none | the same |
| Run at 8 mph | 4.00 | 4.00 | 4.00 | none | the same |
| Run at 13 mph | 6.50 | 6.50 | 6.50 | none | the same |
| Walk with three slides of 1.2 km | 1.56 | 1.56 | 1.56 | none | the same |

None of the error cases of ADR-1074 and none of the paths of ADR-1099 is taken for a ride, with or without measured speeds.

Recordings with a walk and a ride, made in the same way. The hikes are at 3.1 mph, the drives at 40 mph if nothing else is said.

| Travel | On foot, true, mi | On foot, shown, mi | Rides, true, mi | Rides, shown, mi | Largest error of a boundary, s |
|---|---|---|---|---|---|
| Hike of 60 min, drive of 45 min | 3.13 | 3.13 | 30.00 | 29.99 | 1 |
| Drive of 20 min, hike of 60 min | 3.13 | 3.14 | 13.33 | 13.33 | 0 |
| Drive, hike of 60 min, drive | 3.13 | 3.14 | 26.67 | 26.66 | 1 |
| Hike of 40 min, drive, hike of 30 min | 3.65 | 3.66 | 13.33 | 13.33 | 1 |
| Hike of 60 min, bicycle at 15 mph | 3.13 | 3.13 | 7.50 | 7.41 | 22 |
| Hike of 60 min, 10 min at 10 mph, drive | 3.13 | 4.80 | 21.67 | 20.00 | 1 |
| Hike of 60 min, drive with a jam of 10 min at 2 mph | 3.13 | 3.47 | 20.33 | 19.99 | 1 |

Without measured speeds the boundaries are up to 26 s off, and the numbers on foot are the same to 0.01 mi.

## What it cannot do

- **A ride begins where it is fast.** Slow travel before that, on a car park or a rough road, is counted as on foot, up to 13.4 mph for as long as it lasts: see the 10 minutes at 10 mph above. Where exactly somebody got into a car is not known, and nothing says so. #190 proposes to look back from a ride.
- **A ride of less than 2 minutes**, or of less than 10 without measured speeds, is not known. KFA mostly leaves its fixes out, as before.

- **The measured speed is simulated here.** Whether it stays low on real phones while the positions slide has to be checked by hand. If it follows the positions, a bad walk could be taken for a drive.
- **A receiver that always reports 0**, or a speed for less than 40% of the fixes, leaves a drive to KFA.
- **A stop or a jam of more than 5 minutes** counts as a part on foot, with numbers of its own. "Show as recorded" is there for such a drive.
- **A GPX file of a drive with stops** stays with KFA. A walk with one slide of more than 10 minutes at more than 6 m/s in a file without speeds would be taken for a ride.
- **At most 5 minutes on foot** beside a ride are shown with it.

## Consequences

- While recording, the record screen still uses the judged route of the whole recording. So a drive has a distance near 0 until Stop, and its real one after that.
- A followed route with a ride in it has parts that are not joined. The distance left counts only those on foot, and after a ride it goes on where the next part begins (ADR-1119: gaps are not counted).
- The preview of a file with a ride takes longer, since the fixes are judged a second time.
- The numbers in the list change once for recordings with a walk and a ride: the duration is now that on foot.
- Taking a choice into another installation is not possible: it is in none of the files.
- The distance of a flight with gaps is incomplete, and the screen says so.
