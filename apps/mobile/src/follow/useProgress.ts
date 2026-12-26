import { RouteFollower, type FollowedRoute, type Progress } from '@mkfa/core';
import { useEffect, useRef, useState } from 'react';
import type { Shown } from '../record/read';
import { takeTurns } from '../turns';

/** Points in one go: a few ms on a phone. */
const STEP = 50;

/** Follows a route with the points of one recording. */
class Walk {
  readonly route: FollowedRoute;
  readonly recording: number;
  readonly #follower: RouteFollower;
  /** The next settled point. */
  #stretch = 0;
  #point = 0;

  constructor(route: FollowedRoute, recording: number) {
    this.route = route;
    this.recording = recording;
    this.#follower = new RouteFollower(route);
  }

  /** Has to be awaited before it is called again. */
  async progress({ settled, track }: Shown): Promise<Progress | undefined> {
    const turn = takeTurns();
    for (const point of this.#next(settled.stretches)) {
      this.#follower.add(point);
      if (this.#point % STEP === 0) await turn();
    }
    // What can still change is added to a copy.
    const [stretch, point] = [this.#stretch, this.#point];
    const copy = this.#follower.clone();
    for (const open of this.#next(track.stretches)) copy.add(open);
    [this.#stretch, this.#point] = [stretch, point];
    return copy.progress();
  }

  *#next(stretches: Shown['track']['stretches']) {
    for (;;) {
      const point = stretches[this.#stretch]?.[this.#point];
      if (point) {
        this.#point++;
        yield point;
      } else if (this.#stretch + 1 < stretches.length) {
        this.#stretch++;
        this.#point = 0;
      } else return;
    }
  }
}

/** How far the recording has got on the route. */
export function useProgress(
  route: FollowedRoute | undefined,
  shown: Shown | undefined,
): Progress | undefined {
  const [progress, setProgress] = useState<Progress>();
  const walk = useRef<Walk>(undefined);
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    if (!route || !shown) {
      setProgress(undefined);
      return;
    }
    let left = false;
    queue.current = queue.current.then(async () => {
      if (left) return;
      const { id } = shown.recording;
      if (walk.current?.route !== route || walk.current.recording !== id) {
        walk.current = new Walk(route, id);
      }
      const next = await walk.current.progress(shown);
      if (!left) setProgress(next);
    });
    return () => {
      left = true;
    };
  }, [route, shown]);

  return progress;
}
