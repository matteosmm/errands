import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import type { ComponentType } from 'react';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { BrandMark } from '@/components/brand/BrandMark';
import { ReputationArt } from '@/components/brand/OnboardingArt';
import { AuroraBackground, Floating } from '@/components/motion';
import { Button, Icon, Text, type IconName } from '@/components/ui';
import { assets } from '@/constants/assets';
import { radii, spacing } from '@/constants/theme';
import { useOnboarding } from '@/hooks/useOnboarding';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

type Slide = {
  key: string;
  eyebrow: string;
  title: string;
  body: string;
  /** Photography. */
  image?: number;
  /** Original SVG artwork, used where there is no photo. */
  art?: ComponentType<{ width?: number; height?: number }>;
  /**
   * Pixels to shave off the bottom of the photo. The image box is extended
   * below the clipped frame, so the strip is guaranteed to be cut regardless of
   * screen aspect — used to keep a stock watermark off screen.
   */
  cropBottom?: number;
  /** A short highlight floating on the picture. */
  chip: { icon: IconName; label: string };
};

const SLIDES: Slide[] = [
  {
    key: 'find',
    eyebrow: 'GET IT DONE',
    title: 'Find someone to get the job done',
    body: 'Plumbers, movers, cleaners, builders and more — right around the corner from you, in Kwacha you agree up front.',
    image: assets.heroWorker,
    chip: { icon: 'location', label: 'Help nearby' },
  },
  {
    key: 'post',
    eyebrow: 'ALWAYS FREE TO POST',
    title: 'Post an errand, get applications',
    body: 'Describe what you need, set your budget, and pick from the people who apply. Posting and selling never cost a thing.',
    image: assets.onboardingPost,
    // TODO: replace with a licensed copy — this file carries a rawpixel
    // watermark along the bottom edge, cropped off here so it cannot render.
    cropBottom: 64,
    chip: { icon: 'pricetag', label: 'K0 to post' },
  },
  {
    key: 'professionals',
    eyebrow: 'FOR PROFESSIONALS',
    title: 'Professionals win higher-value work',
    body: 'Verified electricians, mechanics, tutors and tradespeople get matched to bigger contracts — not just quick errands.',
    image: assets.onboardingProfessional,
    chip: { icon: 'shield-checkmark', label: 'Verified pros' },
  },
  {
    key: 'reputation',
    eyebrow: 'FOR JOB SEEKERS',
    title: 'Work, earn and build your reputation',
    body: 'Apply free for your first 2 weeks, then just K10 every 2 weeks. Every job you finish grows a rating that brings steady work.',
    art: ReputationArt,
    chip: { icon: 'star', label: 'Ratings that travel' },
  },
];

export default function OnboardingScreen() {
  const styles = useThemedStyles(createStyles);
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { complete } = useOnboarding();

  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollX = useSharedValue(0);
  const [index, setIndex] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const indexRef = useRef(0);

  const isLast = index === SLIDES.length - 1;

  const syncPage = (page: number) => {
    if (page !== indexRef.current) {
      indexRef.current = page;
      setIndex(page);
    }
  };

  // The page is tracked from the scroll position itself: momentum events do
  // not fire on the web, and a swipe there would otherwise leave "Next" stale.
  const lastPage = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollX.value = event.contentOffset.x;
    const page = Math.round(event.contentOffset.x / Math.max(1, width));
    if (page !== lastPage.value) {
      lastPage.value = page;
      runOnJS(syncPage)(page);
    }
  });

  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    // The store is shared with the root layout's routing effect, so this must
    // land before navigating or the layout redirects straight back here.
    await complete();
    router.replace('/(auth)/login');
  };

  const goTo = (next: number) => {
    scrollRef.current?.scrollTo({ x: next * width, animated: true });
    syncPage(next);
  };

  const handleNext = () => {
    if (isLast) {
      void finish();
      return;
    }
    goTo(index + 1);
  };

  return (
    <View style={styles.container}>
      <AuroraBackground
        colors={
          isDark
            ? ['rgba(155, 126, 222, 0.10)', 'rgba(123, 95, 190, 0.08)', 'rgba(177, 153, 245, 0.06)']
            : ['rgba(139, 111, 199, 0.18)', 'rgba(107, 82, 163, 0.12)', 'rgba(181, 133, 222, 0.10)']
        }
      />

      <View style={[styles.header, { paddingTop: insets.top + spacing.lg }]}>
        <BrandMark size={26} underline={false} />
        <Pressable
          onPress={() => void finish()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Skip onboarding"
          style={styles.skip}
        >
          <Text variant="captionStrong" tone="secondary">
            Skip
          </Text>
        </Pressable>
      </View>

      <Animated.ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={styles.pager}
      >
        {SLIDES.map((slide, slideIndex) => (
          <SlideView key={slide.key} slide={slide} index={slideIndex} width={width} scrollX={scrollX} />
        ))}
      </Animated.ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.xl }]}>
        <View style={styles.dots}>
          {SLIDES.map((slide, dotIndex) => (
            <Pressable
              key={slide.key}
              onPress={() => goTo(dotIndex)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Go to page ${dotIndex + 1}`}
            >
              <Dot index={dotIndex} width={width} scrollX={scrollX} activeColor={colors.lime} idleColor={colors.borderStrong} />
            </Pressable>
          ))}
        </View>

        <Button
          label={isLast ? 'Get started' : 'Next'}
          onPress={handleNext}
          loading={finishing}
          icon={isLast ? 'rocket-outline' : 'arrow-forward'}
          iconPosition="right"
          size="lg"
        />
      </View>
    </View>
  );
}

/**
 * One page. Everything is driven by the scroll position rather than by the
 * page index, so it tracks the finger mid-swipe: the picture moves slower
 * than the page (parallax) and zooms a touch, and the words slide and fade.
 */
function SlideView({
  slide,
  index,
  width,
  scrollX,
}: {
  slide: Slide;
  index: number;
  width: number;
  scrollX: SharedValue<number>;
}) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const range = [(index - 1) * width, index * width, (index + 1) * width];
  const Art = slide.art;

  const pictureStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(scrollX.value, range, [width * 0.35, 0, -width * 0.35], Extrapolation.CLAMP) },
      { scale: interpolate(scrollX.value, range, [1.18, 1.04, 1.18], Extrapolation.CLAMP) },
    ],
  }));

  const frameStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(scrollX.value, range, [0.9, 1, 0.9], Extrapolation.CLAMP) }],
    opacity: interpolate(scrollX.value, range, [0.4, 1, 0.4], Extrapolation.CLAMP),
  }));

  const copyStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollX.value, range, [0, 1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(scrollX.value, range, [24, 0, 24], Extrapolation.CLAMP) }],
  }));

  return (
    <View style={[styles.slide, { width }]}>
      <Animated.View style={[styles.visual, frameStyle]}>
        {slide.image ? (
          <>
            <Animated.View style={[StyleSheet.absoluteFill, pictureStyle]}>
              <Image
                source={slide.image}
                style={[StyleSheet.absoluteFill, slide.cropBottom ? { bottom: -slide.cropBottom } : null]}
                contentFit="cover"
                contentPosition="top"
                transition={220}
              />
            </Animated.View>
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id={`slideShade-${slide.key}`} x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0.45" stopColor="#081C13" stopOpacity="0" />
                    <Stop offset="1" stopColor="#081C13" stopOpacity="0.75" />
                  </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill={`url(#slideShade-${slide.key})`} />
              </Svg>
            </View>
          </>
        ) : Art ? (
          <Animated.View style={pictureStyle}>
            <Art width={width * 0.78} height={width * 0.62} />
          </Animated.View>
        ) : null}

        <Floating style={styles.chipWrap} delay={index * 300}>
          <View style={styles.chip}>
            <View style={styles.chipIcon}>
              <Icon name={slide.chip.icon} size={14} color={colors.onPrimary} />
            </View>
            <Text variant="captionStrong" style={styles.chipText}>
              {slide.chip.label}
            </Text>
          </View>
        </Floating>
      </Animated.View>

      <Animated.View style={[styles.copy, copyStyle]}>
        <Text variant="micro" tone="accent" style={styles.eyebrow}>
          {slide.eyebrow}
        </Text>
        <Text variant="title">{slide.title}</Text>
        <Text variant="body" tone="secondary">
          {slide.body}
        </Text>
      </Animated.View>
    </View>
  );
}

/** A page dot that stretches into a pill as its page scrolls into view. */
function Dot({
  index,
  width,
  scrollX,
  activeColor,
  idleColor,
}: {
  index: number;
  width: number;
  scrollX: SharedValue<number>;
  activeColor: string;
  idleColor: string;
}) {
  const range = [(index - 1) * width, index * width, (index + 1) * width];

  const style = useAnimatedStyle(() => {
    const progress = interpolate(scrollX.value, range, [0, 1, 0], Extrapolation.CLAMP);
    return {
      width: 8 + progress * 22,
      opacity: 0.45 + progress * 0.55,
      backgroundColor: progress > 0.5 ? activeColor : idleColor,
    };
  });

  return <Animated.View style={[dotStyles.dot, style]} />;
}

const dotStyles = StyleSheet.create({
  dot: { height: 8, borderRadius: 4 },
});

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.md,
    },
    skip: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radii.pill,
      backgroundColor: colors.glass,
      borderWidth: 1,
      borderColor: colors.border,
    },
    pager: { flex: 1 },
    slide: { flex: 1, paddingHorizontal: spacing.xl, gap: spacing.xxl },
    visual: {
      flex: 1,
      maxHeight: 380,
      borderRadius: radii.xl,
      borderCurve: 'continuous',
      overflow: 'hidden',
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipWrap: { position: 'absolute', left: spacing.lg, bottom: spacing.lg },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingLeft: 5,
      paddingRight: spacing.md,
      paddingVertical: 5,
      borderRadius: radii.pill,
      backgroundColor: 'rgba(255, 255, 255, 0.94)',
      boxShadow: '0 6px 18px rgba(8, 28, 19, 0.25)',
    },
    chipIcon: {
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    chipText: { color: '#18251F' },
    copy: { gap: spacing.md, paddingBottom: spacing.xxl },
    eyebrow: { letterSpacing: 1.4 },
    footer: { paddingHorizontal: spacing.xl, gap: spacing.xl },
    dots: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'center', alignItems: 'center' },
  });
