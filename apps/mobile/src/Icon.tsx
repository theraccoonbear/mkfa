import type { ComponentType } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';
import { colours } from './colours';
import { ICONS } from './icons/shapes';

export type IconName = keyof typeof ICONS;

export const ELEMENTS: Record<string, ComponentType<Record<string, unknown>>> = {
  circle: Circle,
  line: Line,
  path: Path,
  polygon: Polygon,
  polyline: Polyline,
  rect: Rect,
};

/**
 * One of the kit's interface icons (assets/brand/interface-icons). It is
 * decoration beside a text that says the same, so screen readers skip it.
 */
export function Icon({
  name,
  size = 24,
  colour = colours.nearBlack,
  style,
}: {
  name: IconName;
  size?: number;
  colour?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={[{ width: size, height: size }, style]}
    >
      <Svg width={size} height={size} viewBox="0 0 24 24">
        {ICONS[name].map(({ kind, filled, ...attributes }, at) => {
          const Element = ELEMENTS[kind];
          if (!Element) throw new Error(`no element for ${kind}`);
          const paint = filled
            ? { fill: colour }
            : {
                fill: 'none',
                stroke: colour,
                strokeWidth: 2,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              };
          return <Element key={at} {...attributes} {...paint} />;
        })}
      </Svg>
    </View>
  );
}
