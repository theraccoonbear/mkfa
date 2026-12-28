# ADR-1165: A cone at the position shows where the phone faces, by its compass, or nothing when that cannot be trusted

- **Status:** Accepted; Android only so far
- **Date:** 2026-12-28

## Context

To match the map to the view, one has to know which way one faces (#165). That is not the direction of travel: it exists while standing still, and it comes from the magnetometer, not from positions. A phone's compass is easily wrong, near a car, a magnet in the case or metal, and a wrong direction is worse than none.

Android's documentation and source, read on 2026-12-28:

- [`TYPE_ROTATION_VECTOR`](https://developer.android.com/reference/android/hardware/SensorEvent) turns the axes of the phone into east, magnetic north and up. Its fifth value is the estimated error of the heading in radians, or -1.
- For that sensor the status is [always "high"](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android16-release/core/jni/android_hardware_SensorManager.cpp): only sensors such as the magnetometer pass theirs on.
- Android's [own rotation vector](https://android.googlesource.com/platform/frameworks/native/+/refs/heads/android16-release/services/sensorservice/RotationVectorSensor.cpp), for phones whose maker brings none, does not set the fifth value. What is there belongs to the accelerometer, so a zero is not a perfect compass.
- [`GeomagneticField`](https://developer.android.com/reference/android/hardware/GeomagneticField) gives the declination and the strength of the earth's field at a place, on the device.
- The system does not switch sensors off with the screen ([`SensorManager`](https://developer.android.com/reference/android/hardware/SensorManager)). Only rates above 200 Hz need a permission.

## Decision

**Compass only.** The direction of travel is never shown in its place, because it would look the same.

**Where.** On the Record screen, at the position, while a recording runs and positions arrive. After 15 s without a new one the cone goes, as the route is cut there too. "Where am I" on the first screen is a single reading and has none.

**The direction** is that of the top edge of the screen when the phone lies flat, and of its back when it is upright. In between, from a tilt of 45 to 70 degrees, one passes into the other. #165 proposed a switch with hysteresis; tilted straight the two agree, so nothing jumps and nothing has to be remembered. The turn of the picture on the screen is taken into account. With its screen down the phone faces nowhere, and there is no cone.

**True north.** The declination is added, for the position rounded to a tenth of a degree.

**The error** is the largest of

- the phone's own estimate. Without one, 30 degrees for a magnetometer with the status "high" and 45 for "medium", which are assumptions;
- what a disturbance can do. When the field that is measured is stronger or weaker than that of the earth by *d*, something else adds at least *d*. Across the needle that turns it by asin(*d* / *H*), with *H* the horizontal part of the earth's field.

**The width** of the cone is twice the error, in steps of 30, 60 and 90 degrees.

**No cone** when the error is above 45 degrees, or the magnetometer's status is "low" or "unreliable". After 3 s a line below the map says: "Compass not reliable. Move the phone in a figure of eight, away from metal and magnets." To come back to a narrower cone the error has to be 3 degrees better than the limit, so that it does not flicker.

**Smoothing.** A low-pass of 0.3 s on the direction as a vector and on the strength of the field. Android sends at most ten readings a second, and a turn of less than 3 degrees draws nothing.

**Drawing.** A shape in map coordinates, 56 dp long, below the position and above the route. It turns with the map by itself. An image with `icon-rotate`, the first proposal of #165, was not tried: it needs a phone to see whether it flickers, since MapLibre fades images in (ADR-1139). The shape is calculated anew after the zoom has changed, so during a pinch it grows and shrinks with the map.

**In words**, "Facing north-east" is below the map, one of eight points. A screen reader reads it on demand and does not announce it.

**Sensors run only** while there is something to show: they are registered when the first of these is true and released when one ends: the Record screen is open, the app is in front, a recording runs, positions arrive. The Kotlin module also releases them itself when the app goes to the background.

**Nothing is stored or sent.** The recorder is not involved, recordings and files are unchanged, and there is no new permission.

## Contrast

By the formula of WCAG 2.2, with the grounds of ADR-1139. The edge is near-black, 1 dp on both sides of a white line of 2 dp.

| | Ratio |
|---|---|
| Near-black edge on the grounds of the map | 7.81 to 14.10 |
| Near-black edge on the cone's fill, on paper and on the background | 8.70 and 9.05 |
| White line on the near-black edge | 15.43 |
| Near-black and white on the route line | 3.34 and 4.62 |
| Route line under the fill, against the fill beside it | 3.37 and 3.51 |
| The fill on its ground | 1.54 |

The fill alone would not be seen, so the edge carries the shape. Blue is also the colour of public land here; the shape tells them apart.

## Consequences

- A disturbance that leaves the strength of the field nearly as it was, but turns it, is noticed only if the phone notices it.
- Near the magnetic poles the horizontal part is weak, so there is hardly ever a cone.
- A phone without a gyroscope or a compass may have no rotation vector. It shows no cone and no line, and nothing says why.
- Older Android versions have an older model of the earth's field. How far off its declination is was not looked at.
- The thresholds, the assumed errors and the smoothing are not tuned on a phone. Neither battery use nor the accuracy that real phones report has been measured, nor whether the figure of eight helps.
- The emulator test sets the sensors to NOAA's published values for a place with a declination of -33 degrees, so a missing or reversed correction would show another word. Android's own rotation vector runs there, not that of a maker.
- The browser and iOS show nothing yet: #185.
