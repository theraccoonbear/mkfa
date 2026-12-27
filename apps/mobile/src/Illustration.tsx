import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg from 'react-native-svg';
import { ELEMENTS } from './Icon';
import { ILLUSTRATIONS, type IllustrationName } from './illustrations/shapes';

/**
 * One of the kit's illustrations (assets/brand/illustrations), as large as `style` makes it
 * and with its own light ground. It is decoration beside a text that says the same, so screen
 * readers skip it.
 */
export function Illustration({
  name,
  style,
}: {
  name: IllustrationName;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      testID={name}
      style={style}
    >
      <Svg width="100%" height="100%" viewBox="0 0 1024 1024">
        {ILLUSTRATIONS[name].map(({ kind, ...attributes }, at) => {
          const Element = ELEMENTS[kind];
          if (!Element) throw new Error(`no element for ${kind}`);
          return <Element key={at} {...attributes} />;
        })}
      </Svg>
    </View>
  );
}
