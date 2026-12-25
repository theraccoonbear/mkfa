import type { LatLon } from '@mkfa/core';
import type { Map } from 'maplibre-gl';
import { useEffect, useMemo, useRef } from 'react';
import { createMap, setStyle, uncached, type Overlay } from './browserMap';
import { bounds, toLineString } from './geo';
import { MapNotice } from './MapNotice';
import {
  EXAMPLE_NOTICE_BOTTOM,
  examplePadding,
  routeLine,
  routePadding,
  type Padding,
} from './mapStyle';
import { useMapStyle } from './useMapStyle';

/** RouteMap for the browser. The credit is drawn by Attribution. */
export function RouteMap({ route }: { route: readonly LatLon[] }) {
  const lines = useMemo(() => [route], [route]);
  return <LineMap lines={lines} padding={examplePadding} noticeBottom={EXAMPLE_NOTICE_BOTTOM} />;
}

/** TrackMap for the browser, which only ever shows whole recordings. */
export function TrackMap({
  stretches,
  padding = routePadding,
  noticeTop,
}: {
  stretches: readonly (readonly LatLon[])[];
  live: boolean;
  id: number | undefined;
  padding?: Padding;
  noticeTop?: number;
}) {
  // A new map also has to ask for its style anew.
  return (
    <LineMap
      key={Object.values(padding).join()}
      lines={stretches}
      padding={padding}
      noticeTop={noticeTop}
    />
  );
}

function LineMap({
  lines,
  padding: { top, right, bottom, left },
  noticeBottom,
  noticeTop,
}: {
  lines: readonly (readonly LatLon[])[];
  padding: Padding;
  noticeBottom?: number;
  noticeTop?: number | undefined;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map>(null);
  const { style, state, reports } = useMapStyle(uncached);
  useEffect(() => {
    if (!container.current) return;
    const options = {
      container: container.current,
      bounds: bounds(lines.flat()),
      fitBoundsOptions: { padding: { top, right, bottom, left } },
    };
    const created = createMap(options, reports);
    map.current = created;
    return () => created.remove();
  }, [lines, top, right, bottom, left, reports]);
  useEffect(() => {
    if (map.current) setStyle(map.current, style, drawing(lines));
  }, [lines, top, right, bottom, left, style]);
  return (
    <>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
      <MapNotice state={state} bottom={noticeBottom} top={noticeTop} />
    </>
  );
}

const drawing = (lines: readonly (readonly LatLon[])[]): Overlay => ({
  sources: {
    route: {
      type: 'geojson',
      data: {
        type: 'MultiLineString',
        coordinates: lines.map((line) => toLineString(line).coordinates),
      },
    },
  },
  layers: [{ id: 'route-line', type: 'line', source: 'route', ...routeLine }],
});
