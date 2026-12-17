import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/theme';

import { Text } from '../ui/Text';

export type BrandMarkProps = {
  size?: number;
  color?: string;
  /** Hides the swoosh for tight spaces like headers. */
  underline?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Aspect ratio of the swoosh artwork below (320 x 22). */
const SWOOSH_ASPECT = 320 / 22;

/**
 * The "errands" wordmark: a heavy italic setting with a hand-drawn swoosh
 * underneath. Built from type + SVG rather than a bitmap so it stays crisp at
 * every size and can be recoloured for light surfaces.
 *
 * The swoosh is sized from the *measured* width of the word rather than a
 * multiple of the font size. Guessing made the component's box far wider than
 * the text, so anything that centred the mark actually centred the swoosh and
 * pushed the word off to the left.
 */
export function BrandMark({ size = 44, color, underline = true, style }: BrandMarkProps) {
  // Resolved at render, not as a default parameter, so the mark follows the
  // theme. `accent` rather than `lime`: over a light background the fill lime
  // is too pale to read as type.
  const { colors } = useTheme();
  const inkColor = color ?? colors.accent;
  const [wordWidth, setWordWidth] = useState(0);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    // Ignore sub-pixel jitter so this cannot loop.
    if (Math.abs(width - wordWidth) > 0.5) setWordWidth(width);
  };

  const swooshWidth = wordWidth;
  const swooshHeight = swooshWidth / SWOOSH_ASPECT;

  return (
    <View style={[styles.container, style]}>
      <Text
        onLayout={handleLayout}
        style={[styles.word, { fontSize: size, lineHeight: size * 1.12, color: inkColor }]}
      >
        errand$
      </Text>

      {underline ? (
        swooshWidth > 0 ? (
          <Svg
            width={swooshWidth}
            height={swooshHeight}
            viewBox="0 0 320 22"
            style={{ marginTop: -size * 0.1 }}
          >
            <Path
              d="M6 15.5C60 6.5 140 2.5 232 6.5c28 1.2 56 4 82 9"
              stroke={inkColor}
              strokeWidth={7}
              strokeLinecap="round"
              fill="none"
            />
          </Svg>
        ) : (
          // Holds the space for one frame, before the word has been measured,
          // so the mark does not jump as the swoosh appears.
          <View style={{ height: size * 0.28 - size * 0.1 }} />
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Centred so the swoosh sits under the middle of the word, and the box hugs
  // the text — leaving placement entirely to the parent.
  container: { alignItems: 'center', alignSelf: 'flex-start' },
  word: {
    fontWeight: '800',
    fontStyle: 'italic',
    letterSpacing: -1.2,
    // Italic glyphs overhang their advance width; a little breathing room stops
    // the final "s" being clipped on Android.
    paddingRight: 2,
  },
});
