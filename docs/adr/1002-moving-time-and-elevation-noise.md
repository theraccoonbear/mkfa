# ADR-1002: Moving time from a 15 s window, elevation gain between turning points

- **Status:** Accepted; the climb of a recording is that of the ground, with a threshold of 3 m, by ADR-1110
- **Date:** 2026-12-24

## Context

GPS positions and altitudes wander while the device is still. Summing every altitude change turns that into climb, and the speed between two fixes a second apart turns it into movement. Tools use different rules and thresholds, so their totals differ. The sources below were read on 2026-12-24.

- gpxpy treats a segment at or below 1 km/h as stopped ([`gpx.py`](https://github.com/tkrajina/gpxpy/blob/120b03988024816a789458383eb9e2fea3b4b3b1/gpxpy/gpx.py#L50)).
- Strava treats a run as moving when faster than a 30-minute mile, about 3.2 km/h ([glossary](https://support.strava.com/hc/en-us/articles/216917157-Strava-Training-Glossary-for-Running)).
- Strava counts climbing only after more than 10 m, or more than 2 m with barometric data ([elevation FAQ](https://support.strava.com/en-us/articles/15402093-elevation-on-strava-faqs)).
- GoldenCheetah counts a rise only once it is more than 3 m from a reference altitude, by default ([`BasicRideMetrics.cpp`](https://github.com/GoldenCheetah/GoldenCheetah/blob/dafab4c21593bf3bcd511f09445223fd8d1eb91e/src/Metrics/BasicRideMetrics.cpp#L855)).

## Decision

**Points.** Points with an invalid position or time are dropped, the rest sorted by time. Of several with the same time the most accurate is kept.

**Moving time.** A segment is a rest when its own speed, or the straight-line speed across the points within 7.5 s either side of its middle, is at or below 1 km/h. The segment's own speed places the ends of a clean stop exactly; the window rejects jitter. The 1 km/h is gpxpy's: Strava's running value would count steep hiking as rest. The 15 s window is our choice: at 1 km/h it tolerates 4.2 m of drift.

**Gaps.** A gap is one segment: a straight line, moving or resting by its average speed.

**Pace.** Average pace is elapsed time over the whole distance. Moving pace is moving time over the distance covered while moving, so jitter during a rest does not improve it.

**Elevation.** Altitude changes direction only when it moves more than a threshold back from its last extreme. Each climb and descent between those turning points counts in full. The default is Strava's 10 m, because a point does not say whether its altitude is barometric. Points without altitude are skipped, and a route with none has no gain or loss rather than 0.

Both thresholds are parameters.

## Consequences

- Hills of 10 m or less are not counted by default. A caller that knows the altitude is barometric can pass 2 m.
- Jitter can count as movement for up to about 7.5 s at each end of a rest, and drift faster than the threshold counts as movement throughout.
- Turning straight back loses a few seconds of moving time at the turn.
- A stop hidden inside a gap counts as moving when the gap's average speed is above the threshold.
- The defaults come from other tools and synthetic tracks; they are not yet checked against a recorded device track.
