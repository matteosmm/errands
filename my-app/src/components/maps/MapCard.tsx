import { forwardRef, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { PressableScale } from '@/components/motion';
import { Icon, type IconName } from '@/components/ui';
import { mapTheme, spacing } from '@/constants/theme';

import { MapCanvas } from './MapCanvas';
import type { MapCanvasHandle, MapCanvasProps } from './types';

const NOTCH_WIDTH = 92;
const NOTCH_DEPTH = 46;
const CARD_RADIUS = 32;

/**
 * A map inside a rounded card, with a notch cut into the top edge holding a
 * close button — the "map mode" of a screen. The close button is how the user
 * switches back to the list or details view, so it is always in the same
 * place and always reachable with a thumb-free glance.
 *
 * The card fits whatever box it is given (it is `flex: 1`), so the map never
 * spills under headers or the home indicator; `overlay` sits on top of the map
 * at the bottom — the info card.
 *
 * `backdrop` must match the colour behind the card: the notch is drawn in that
 * colour so it reads as a cut-out.
 */
export const MapCard = forwardRef<
  MapCanvasHandle,
  MapCanvasProps & {
    onClose: () => void;
    closeIcon?: IconName;
    closeLabel?: string;
    backdrop: string;
    overlay?: ReactNode;
    /** Floating content just under the notch, e.g. a live-sharing banner. */
    topOverlay?: ReactNode;
    containerStyle?: StyleProp<ViewStyle>;
  }
>(function MapCard(
  { onClose, closeIcon = 'close', closeLabel = 'Close map', backdrop, overlay, topOverlay, containerStyle, style, ...mapProps },
  ref,
) {
  return (
    <Animated.View entering={FadeIn.duration(260)} style={[styles.frame, containerStyle]}>
      <View style={styles.card}>
        <MapCanvas ref={ref} {...mapProps} style={[styles.map, style]} />
        {topOverlay ? <View style={styles.topOverlay} pointerEvents="box-none">{topOverlay}</View> : null}
        {overlay ? (
          <View style={styles.overlay} pointerEvents="box-none">
            {overlay}
          </View>
        ) : null}
      </View>

      {/* The notch: a backdrop-coloured tab over the card's top edge. */}
      <View style={[styles.notch, { backgroundColor: backdrop }]} pointerEvents="box-none">
        <Animated.View entering={ZoomIn.delay(120).springify().damping(16)}>
          <PressableScale
            onPress={onClose}
            haptic="light"
            scaleTo={0.9}
            style={styles.close}
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
          >
            <Icon name={closeIcon} size={20} color="#FFFFFF" />
          </PressableScale>
        </Animated.View>
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  frame: { flex: 1 },
  card: {
    flex: 1,
    borderRadius: CARD_RADIUS,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: mapTheme.surfaceMuted,
  },
  map: { ...StyleSheet.absoluteFillObject, borderRadius: 0 },
  notch: {
    position: 'absolute',
    top: -1,
    alignSelf: 'center',
    width: NOTCH_WIDTH,
    height: NOTCH_DEPTH,
    borderBottomLeftRadius: NOTCH_DEPTH,
    borderBottomRightRadius: NOTCH_DEPTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  close: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1F2126',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  topOverlay: { position: 'absolute', top: NOTCH_DEPTH + spacing.sm, left: spacing.md, right: spacing.md },
  overlay: { position: 'absolute', left: spacing.md, right: spacing.md, bottom: spacing.md },
});
