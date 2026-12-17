import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  Easing,
  ZoomIn,
  ZoomOut,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { springs } from '@/components/motion';
import { layout, spacing } from '@/constants/theme';
import { useConversations } from '@/hooks/queries';
import { useTabBarStore } from '@/store/tabBarStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

import { Icon, type IconName } from '../ui/Icon';
import { Text } from '../ui/Text';

type TabMeta = { icon: IconName; activeIcon: IconName; label: string };

const TABS: Record<string, TabMeta> = {
  index: { icon: 'home-outline', activeIcon: 'home', label: 'Home' },
  explore: { icon: 'briefcase-outline', activeIcon: 'briefcase', label: 'Jobs' },
  create: { icon: 'add-circle-outline', activeIcon: 'add-circle', label: 'Post' },
  messages: { icon: 'chatbubble-outline', activeIcon: 'chatbubble', label: 'Messages' },
  profile: { icon: 'person-outline', activeIcon: 'person', label: 'Profile' },
};

/** Height of the bar itself, before the home-indicator inset is added. */
const BAR_HEIGHT = layout.tabBarHeight;

/**
 * Bottom navigation.
 *
 * A flat, full-bleed bar in the LinkedIn mould: it sits on the bottom edge
 * rather than floating, every destination is weighted the same (no raised
 * centre button), and the active one is marked by a filled icon plus a short
 * rule above it.
 *
 * It slides out of the way while the user reads down a list and returns as soon
 * as they scroll back up — see `useTabBarAutoHide`.
 */
export function FloatingTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const hidden = useTabBarStore((store) => store.hidden);
  const reveal = useTabBarStore((store) => store.reveal);

  // Shared with the inbox's own query, so this costs no extra request.
  const conversationsQuery = useConversations();
  const unread = useMemo(
    () => (conversationsQuery.data ?? []).reduce((sum, conversation) => sum + conversation.unread_count, 0),
    [conversationsQuery.data],
  );

  const totalHeight = BAR_HEIGHT + insets.bottom;
  const offset = useSharedValue(0);

  useEffect(() => {
    offset.value = withTiming(hidden ? totalHeight : 0, {
      duration: hidden ? 220 : 180,
      easing: Easing.out(Easing.cubic),
    });
  }, [hidden, totalHeight, offset]);

  // Changing tab always brings it back, so it can never strand the user.
  useEffect(() => {
    reveal();
  }, [state.index, reveal]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.value }],
  }));

  return (
    <Animated.View
      style={[styles.bar, { height: totalHeight, paddingBottom: insets.bottom }, animatedStyle]}
    >
      {state.routes.map((route, index) => {
        const meta = TABS[route.name];
        if (!meta) return null;

        const focused = state.index === index;

        const onPress = () => {
          void Haptics.selectionAsync();

          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });

          if (!focused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
          }
        };

        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={meta.label}
            onPress={onPress}
            onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            android_ripple={{ color: colors.surfaceRaised, borderless: false }}
            style={styles.item}
          >
            <TabIcon
              meta={meta}
              focused={focused}
              badge={route.name === 'messages' ? unread : 0}
            />

            <Text
              variant="micro"
              numberOfLines={1}
              style={{
                color: focused ? colors.accent : colors.textMuted,
                fontWeight: focused ? '700' : '500',
              }}
            >
              {meta.label}
            </Text>
          </Pressable>
        );
      })}
    </Animated.View>
  );
}

/**
 * The pill behind the active icon springs open from the centre, and the icon
 * gives one small bounce as it becomes active — enough to confirm the tap
 * without drawing the eye away from the screen that is opening.
 */
function TabIcon({ meta, focused, badge }: { meta: TabMeta; focused: boolean; badge: number }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const active = useSharedValue(focused ? 1 : 0);
  const bounce = useSharedValue(1);

  useEffect(() => {
    active.value = withSpring(focused ? 1 : 0, springs.press);
    if (focused) {
      bounce.value = withSequence(withTiming(1.18, { duration: 110 }), withSpring(1, springs.press));
    }
  }, [focused, active, bounce]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: active.value,
    transform: [{ scaleX: 0.5 + active.value * 0.5 }],
  }));
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: bounce.value }] }));

  return (
    <View style={styles.iconContainer}>
      <Animated.View style={[styles.pill, pillStyle]} />
      <Animated.View style={iconStyle}>
        <Icon
          name={focused ? meta.activeIcon : meta.icon}
          size={22}
          color={focused ? colors.accent : colors.textMuted}
        />
      </Animated.View>
      {badge > 0 ? (
        <Animated.View entering={ZoomIn.springify()} exiting={ZoomOut.duration(120)} style={styles.badge}>
          <Text variant="micro" style={styles.badgeText}>
            {badge > 9 ? '9+' : String(badge)}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    bar: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      alignItems: 'stretch',
      backgroundColor: colors.surface,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    item: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingTop: spacing.xs,
    },
    iconContainer: {
      width: 48,
      height: 32,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pill: { ...StyleSheet.absoluteFillObject, borderRadius: 12, backgroundColor: colors.limeSoft },
    badge: {
      position: 'absolute',
      top: -2,
      right: 4,
      minWidth: 18,
      height: 18,
      borderRadius: 9,
      paddingHorizontal: 4,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.danger,
      borderWidth: 2,
      borderColor: colors.surface,
    },
    badgeText: { color: '#FFFFFF', fontSize: 10, lineHeight: 12 },
  });
