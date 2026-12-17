import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { JobAlertsCard } from '@/components/account/JobAlertsCard';
import { BrandMark } from '@/components/brand/BrandMark';
import { ErrandCard } from '@/components/cards/ErrandCard';
import { Appear, KenBurns, PressableScale, PulseDot } from '@/components/motion';
import {
  AccessBanner,
  AnnouncementBanner,
  Button,
  Avatar,
  Badge,
  Card,
  categoryIcon,
  EmptyState,
  ErrorState,
  Icon,
  ListSkeleton,
  OfflineBanner,
  SearchBar,
  Text,
  type IconName,
} from '@/components/ui';
import { assets } from '@/constants/assets';
import { layout, radii, spacing } from '@/constants/theme';
import {
  feedDefaults,
  useActiveJobs,
  useCategories,
  useConversations,
  useErrandFeed,
  useSavedIds,
  useToggleSaved,
  useUnreadNotificationCount,
} from '@/hooks/queries';
import { useFeatureCheck } from '@/hooks/useFeatures';
import { useVoiceWakeStore } from '@/store/voiceWakeStore';
import { useTabBarAutoHide } from '@/hooks/useTabBarAutoHide';
import type { AppFeatureKey } from '@/types/database';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { firstName, formatMoney, formatRelativeTime } from '@/utils/format';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';


/** The hero photo's own size, and where its subject (the map pin) sits in it. */
const HOME_HERO = { width: 896, height: 1344 };
const HOME_HERO_FOCUS = { x: 0.69, y: 0.55 };
/** Where the pin should land in the card: the open, ungraded top of the hero. */
const HOME_HERO_TARGET = { x: 0.64, y: 0.25 };

/**
 * Cover-fits the hero photo, then slides it so the map pin sits in the visible
 * top of the card instead of under the headline and buttons. Plain "cover"
 * cannot do this on a phone: the card and the photo share almost the same
 * shape, so there is nothing left to crop. The strip this uncovers at the
 * bottom sits under the darkest part of the gradient, on a matching colour.
 */
function focalCover(cardWidth: number, cardHeight: number) {
  const scale = Math.max(cardWidth / HOME_HERO.width, cardHeight / HOME_HERO.height);
  const width = HOME_HERO.width * scale;
  const height = HOME_HERO.height * scale;

  let left = HOME_HERO_TARGET.x * cardWidth - HOME_HERO_FOCUS.x * width;
  left = Math.min(0, Math.max(cardWidth - width, left));
  const top = Math.min(0, HOME_HERO_TARGET.y * cardHeight - HOME_HERO_FOCUS.y * height);

  return { position: 'absolute' as const, left, top, width, height };
}

type QuickAction = {
  icon: IconName;
  title: string;
  subtitle: string;
  date?: string;
  href: string;
  image: any; // Image asset
  /** Hidden while an admin has this switched off. */
  feature?: AppFeatureKey;
};

const QUICK_ACTIONS: QuickAction[] = [
  { 
    icon: 'storefront-outline', 
    title: 'Smart Market', 
    subtitle: 'Stores, deals and quick sales nearby', 
    date: 'Shop Local',
    href: '/market', 
    image: assets.smartMarketImage,
    feature: 'marketplace' 
  },
  { 
    icon: 'ribbon-outline', 
    title: 'Professional Jobs', 
    subtitle: 'Skilled, higher-value contracts', 
    date: 'Premium Work',
    href: '/jobs/professional', 
    image: assets.professionalJobs,
    feature: 'professional_jobs' 
  },
  { 
    icon: 'shirt-outline', 
    title: 'Chapa Express', 
    subtitle: 'Laundry pickup & delivery', 
    date: 'Same Day Service',
    href: '/laundry', 
    image: assets.chapaexpress,
    feature: 'laundry' 
  },
  { 
    icon: 'cube-outline', 
    title: 'Send Parcel', 
    subtitle: 'Fair prices by bike, car or van', 
    date: 'Available Now',
    href: '/delivery', 
    image: assets.deliverParcel,
    feature: 'delivery' 
  },
  { 
    icon: 'briefcase-outline', 
    title: 'My Jobs', 
    subtitle: 'Jobs you applied for or posted', 
    date: 'Your Activity',
    href: '/jobs',
    image: assets.myJobs,
  },
  { 
    icon: 'wallet-outline', 
    title: 'Wallet', 
    subtitle: 'Balance and transactions', 
    date: 'Manage Funds',
    href: '/wallet',
    image: assets.wallet,
  },
];


export default function HomeScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const profile = useAuthStore((state) => state.profile);
  const locationLabel = useLocationStore((state) => state.location.label);
  const [search, setSearch] = useState('');
  const autoHide = useTabBarAutoHide();
  const categoriesQuery = useCategories();
  const feedQuery = useErrandFeed(feedDefaults);
  const activeJobsQuery = useActiveJobs();
  const conversationsQuery = useConversations();
  const savedIdsQuery = useSavedIds();
  const unreadQuery = useUnreadNotificationCount();
  const toggleSaved = useToggleSaved();
  const isOn = useFeatureCheck();
  const wakeListening = useVoiceWakeStore((state) => state.status === 'listening');
  const services = QUICK_ACTIONS.filter((action) => !action.feature || isOn(action.feature));
  const [heroSize, setHeroSize] = useState<{ width: number; height: number } | null>(null);
  
  // Carousel scroll position
  const scrollX = useSharedValue(0);
  const CARD_WIDTH = 240;
  const CARD_SPACING = 16;
  const CAROUSEL_ITEM_WIDTH = CARD_WIDTH + CARD_SPACING;

  const nearby = useMemo(
    () => feedQuery.data?.pages.flatMap((page) => page.items).slice(0, 5) ?? [],
    [feedQuery.data],
  );

  const recentMessages = useMemo(
    () => (conversationsQuery.data ?? []).slice(0, 2),
    [conversationsQuery.data],
  );

  const activeJobs = useMemo(() => (activeJobsQuery.data ?? []).slice(0, 2), [activeJobsQuery.data]);

  const refreshing =
    feedQuery.isRefetching || activeJobsQuery.isRefetching || conversationsQuery.isRefetching;

  const handleRefresh = () => {
    void feedQuery.refetch();
    void activeJobsQuery.refetch();
    void conversationsQuery.refetch();
    void categoriesQuery.refetch();
  };

  const onCarouselScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollX.value = event.contentOffset.x;
    },
  });


  return (
    <ScrollView
      {...autoHide}
      style={styles.screen}
      contentContainerStyle={[styles.content, {
        paddingTop: insets.top + spacing.lg,
        paddingBottom: layout.tabBarClearance + insets.bottom,
      }]}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.accent} />}
    >
      <View style={styles.topRow}>
        <BrandMark size={28} underline={false} />
        <View style={styles.headerActions}>
          <Pressable onPress={() => router.push('/notifications')} style={styles.iconButton}
            accessibilityRole="button" accessibilityLabel="Notifications">
            <Icon name="notifications-outline" size={21} color={colors.textPrimary} />
            {(unreadQuery.data ?? 0) > 0 ? <View style={styles.bellDot} /> : null}
          </Pressable>
          <Pressable onPress={() => router.push('/(tabs)/profile')}
            accessibilityRole="button" accessibilityLabel="Open your profile">
            <Avatar uri={profile?.avatar_url} name={profile?.full_name} size={44}
              verified={profile?.verification_status === 'verified'} />
          </Pressable>
        </View>
      </View>

      {/* Search Bar */}
      <Appear index={1}>
        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder="Search errands & services"
          leading="map"
          onLeadingPress={() => router.push('/map')}
          onPress={() => router.push('/search')}
          onVoicePress={isOn('voice_search') ? () => router.push('/voice') : undefined}
          voiceListening={wakeListening}
        />
      </Appear>

      <Appear style={styles.intro}>
        <Text variant="caption" tone="secondary">Hello, {firstName(profile?.full_name)}</Text>
        <Text variant="title">A little help. More time.</Text>
        <Pressable onPress={() => router.push('/map')} style={styles.locationRow}
          accessibilityRole="button" accessibilityLabel="View your area on the map">
          <PulseDot color={colors.lime} size={7} />
          <Text variant="caption" tone="secondary" numberOfLines={1} style={styles.locationText}>
            {locationLabel || 'Explore your neighbourhood'}
          </Text>
          <Icon name="chevron-down" size={13} color={colors.textMuted} />
        </Pressable>
      </Appear>

      {/* Smaller Hero Banner */}
      <Appear from="scale" index={2} style={styles.compactFeature}>
        <View
          style={StyleSheet.absoluteFill}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setHeroSize((current) =>
              current && current.width === width && current.height === height ? current : { width, height },
            );
          }}
        >
          <KenBurns>
            <Image
              source={assets.homeHero}
              style={heroSize ? focalCover(heroSize.width, heroSize.height) : StyleSheet.absoluteFill}
              contentFit="cover"
              contentPosition="center"
              accessible={false}
              alt=""
            />
          </KenBurns>
        </View>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id="homeHeroShade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#000000" stopOpacity="0" />
                <Stop offset="0.5" stopColor="#000000" stopOpacity="0.3" />
                <Stop offset="1" stopColor="#000000" stopOpacity="0.75" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#homeHeroShade)" />
          </Svg>
        </View>
        <View style={styles.compactFeatureContent}>
          <View style={styles.primaryActions}>
            <Button label="Post an errand" icon="add" fullWidth={false} style={styles.primaryButton}
              onPress={() => router.push('/(tabs)/create')} />
            <Pressable accessibilityRole="button" accessibilityLabel="Find work on the map"
              onPress={() => router.push('/map')}
              style={({ pressed }) => [styles.secondaryHeroButton, pressed && styles.pressed]}>
              <Text variant="bodyStrong" style={{ color: '#FFFFFF' }}>Find work</Text>
              <Icon name="arrow-forward" size={18} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>
      </Appear>

      <AnnouncementBanner />
      <JobAlertsCard />
      <AccessBanner audience="workers" />
      <OfflineBanner />

      {/* Feature Overview Carousel */}
      <Section title="Feature overview">
        <Animated.ScrollView 
          horizontal 
          showsHorizontalScrollIndicator={false} 
          contentContainerStyle={styles.featureCarouselContent}
          snapToInterval={CAROUSEL_ITEM_WIDTH}
          decelerationRate="fast"
          scrollEventThrottle={16}
          onScroll={onCarouselScroll}
        >
          {services.map((feature, index) => (
            <FeatureCard
              key={feature.title}
              feature={feature}
              index={index}
              scrollX={scrollX}
              cardWidth={CARD_WIDTH}
              itemWidth={CAROUSEL_ITEM_WIDTH}
              onPress={() => router.push(feature.href as never)}
            />
          ))}
        </Animated.ScrollView>
      </Section>

      <Section
        title="Browse by category"
        actionLabel="See all"
        onAction={() => router.push('/(tabs)/explore')}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
          {(categoriesQuery.data ?? []).slice(0, 8).map((category) => (
            <Pressable
              key={category.id}
              onPress={() => router.push(`/(tabs)/explore?category=${category.slug}`)}
              style={({ pressed }) => [styles.categoryChip, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <View style={[styles.categoryIcon, { backgroundColor: `${category.color}22` }]}>
                <Icon name={categoryIcon(category.icon)} size={22} color={category.color} />
              </View>
              <Text variant="micro" tone="secondary" numberOfLines={1}>
                {category.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </Section>

      {/* ---------------------------------------------------------------- */}
      {/* Ongoing jobs                                                      */}
      {/* ---------------------------------------------------------------- */}
      {activeJobs.length > 0 ? (
        <Section title="Ongoing jobs" actionLabel="See all" onAction={() => router.push('/jobs')}>
          <View style={styles.stack}>
            {activeJobs.map((job) => {
              const isClient = job.client_id === profile?.id;
              const counterparty = isClient ? job.worker : job.client;
              return (
                <Card key={job.id} onPress={() => router.push(`/jobs/${job.id}`)}>
                  <View style={styles.jobRow}>
                    <Avatar uri={counterparty?.avatar_url} name={counterparty?.full_name} size={40} />
                    <View style={styles.jobText}>
                      <Text variant="bodyStrong" numberOfLines={1}>
                        {job.errand?.title ?? 'Errand'}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {job.errand?.address_label ?? job.errand?.city ?? 'Location on request'}
                      </Text>
                      <Badge
                        label={job.status === 'in_progress' ? 'In progress' : 'Scheduled'}
                        tone={job.status === 'in_progress' ? 'info' : 'neutral'}
                        style={styles.jobBadge}
                      />
                    </View>
                    <View style={styles.jobPrice}>
                      <Text variant="subheading" tone="accent">
                        {formatMoney(job.agreed_price, job.currency)}
                      </Text>
                    </View>
                  </View>
                </Card>
              );
            })}
          </View>
        </Section>
      ) : null}

      {/* ---------------------------------------------------------------- */}
      {/* Nearby errands                                                    */}
      {/* ---------------------------------------------------------------- */}
      <Section
        title="Nearby errands"
        actionLabel="See all"
        onAction={() => router.push('/(tabs)/explore')}
      >
        {feedQuery.isPending ? (
          <ListSkeleton count={2} />
        ) : feedQuery.isError ? (
          <ErrorState error={feedQuery.error} onRetry={() => void feedQuery.refetch()} />
        ) : nearby.length === 0 ? (
          <EmptyState
            icon="compass-outline"
            title="Nothing nearby yet"
            message="Be the first to post an errand in your area."
            actionLabel="Post an errand"
            onAction={() => router.push('/(tabs)/create')}
          />
        ) : (
          <View style={styles.stack}>
            {nearby.map((errand, index) => (
              <Appear key={errand.id} index={index}>
                <ErrandCard
                  errand={errand}
                  onPress={(id) => router.push(`/errands/${id}`)}
                  isSaved={savedIdsQuery.data?.has(errand.id) ?? false}
                  onToggleSave={(id) =>
                    toggleSaved.mutate({ errandId: id, saved: savedIdsQuery.data?.has(id) ?? false })
                  }
                />
              </Appear>
            ))}
          </View>
        )}
      </Section>

      {/* ---------------------------------------------------------------- */}
      {/* Recent messages                                                   */}
      {/* ---------------------------------------------------------------- */}
      {recentMessages.length > 0 ? (
        <Section
          title="Recent messages"
          actionLabel="See all"
          onAction={() => router.push('/(tabs)/messages')}
        >
          <View style={styles.stack}>
            {recentMessages.map((conversation) => (
              <Card key={conversation.id} onPress={() => router.push(`/messages/${conversation.id}`)}>
                <View style={styles.messageRow}>
                  <Avatar
                    uri={conversation.other_user?.avatar_url}
                    name={conversation.other_user?.full_name}
                    size={40}
                  />
                  <View style={styles.jobText}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {conversation.other_user?.full_name ?? 'Errands user'}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {conversation.last_message_preview ?? 'Start the conversation'}
                    </Text>
                  </View>
                  <View style={styles.messageMeta}>
                    <Text variant="micro" tone="muted">
                      {formatRelativeTime(conversation.last_message_at)}
                    </Text>
                    {conversation.unread_count > 0 ? <View style={styles.unreadDot} /> : null}
                  </View>
                </View>
              </Card>
            ))}
          </View>
        </Section>
      ) : null}

    </ScrollView>
  );
}

function FeatureCard({
  feature,
  index,
  scrollX,
  cardWidth,
  itemWidth,
  onPress,
}: {
  feature: QuickAction;
  index: number;
  scrollX: Animated.SharedValue<number>;
  cardWidth: number;
  itemWidth: number;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const animatedStyle = useAnimatedStyle(() => {
    const inputRange = [
      (index - 1) * itemWidth,
      index * itemWidth,
      (index + 1) * itemWidth,
    ];

    const scale = interpolate(
      scrollX.value,
      inputRange,
      [0.85, 1, 0.85],
      Extrapolation.CLAMP
    );

    const opacity = interpolate(
      scrollX.value,
      inputRange,
      [0.6, 1, 0.6],
      Extrapolation.CLAMP
    );

    return {
      transform: [{ scale }],
      opacity,
    };
  });

  return (
    <Animated.View style={[styles.featureCardContainer, animatedStyle]}>
      <PressableScale
        onPress={onPress}
        style={styles.featureCard}
        accessibilityRole="button"
        accessibilityLabel={`${feature.title}. ${feature.subtitle}`}
        haptic="selection"
      >
        {/* Large Image */}
        <View style={styles.featureImageContainer}>
          <Image
            source={feature.image}
            style={styles.featureImage}
            contentFit="cover"
            transition={300}
          />
          <View style={styles.featureImageOverlay}>
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id={`featureShade-${index}`} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor="#000000" stopOpacity="0" />
                  <Stop offset="0.7" stopColor="#000000" stopOpacity="0.3" />
                  <Stop offset="1" stopColor="#000000" stopOpacity="0.75" />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={`url(#featureShade-${index})`} />
            </Svg>
          </View>
        </View>

        {/* Text Area */}
        <View style={styles.featureTextArea}>
          <View style={styles.featureMetaRow}>
            <View style={[styles.featureIconSmall, { backgroundColor: colors.limeSoft }]}>
              <Icon name={feature.icon} size={16} color={colors.accent} />
            </View>
            <Text variant="micro" tone="muted">{feature.date}</Text>
          </View>
          <Text variant="bodyStrong" numberOfLines={2} style={styles.featureTitle}>
            {feature.title}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={2}>
            {feature.subtitle}
          </Text>
        </View>
      </PressableScale>
    </Animated.View>
  );
}

function Section({
  title,
  actionLabel,
  onAction,
  children,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text variant="subheading">{title}</Text>
        {actionLabel && onAction ? (
          <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button">
            <Text variant="captionStrong" tone="accent">
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}


const createStyles = (colors: ThemeColors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: layout.screenPadding, gap: spacing.xxl, maxWidth: 760, width: '100%', alignSelf: 'center' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  iconButton: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  bellDot: { position: 'absolute', top: 10, right: 11, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent, borderWidth: 1, borderColor: colors.surface },
  intro: { gap: spacing.xs },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 36, alignSelf: 'flex-start', maxWidth: '100%' },
  locationText: { flexShrink: 1 },
  
  // Compact hero banner - clearer image with less overlay
  compactFeature: { backgroundColor: '#000000', borderRadius: radii.xl, minHeight: 280, justifyContent: 'flex-end', overflow: 'hidden', borderCurve: 'continuous' },
  compactFeatureContent: { padding: spacing.xl, paddingTop: spacing.lg, gap: spacing.md },
  
  // Original large feature (kept for reference if needed)
  feature: { backgroundColor: '#081C13', borderRadius: radii.xl, minHeight: 520, justifyContent: 'flex-end', overflow: 'hidden', borderCurve: 'continuous' },
  featureContent: { padding: spacing.xxl, paddingTop: 220, gap: spacing.lg },
  featureHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  featureIcon: { width: 38, height: 38, borderRadius: radii.sm, backgroundColor: '#2D513C', alignItems: 'center', justifyContent: 'center' },
  
  primaryActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  primaryButton: { flexGrow: 1, flexBasis: 140 },
  secondaryHeroButton: { flexGrow: 1, flexBasis: 140, minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.md, borderWidth: 1, borderColor: '#688773', backgroundColor: 'rgba(8, 28, 19, 0.6)', borderRadius: radii.md },
  
  // Feature carousel styles
  featureCarouselContent: { gap: spacing.lg, paddingRight: layout.screenPadding },
  featureCardContainer: { width: 240 },
  featureCard: { 
    width: 240, 
    height: 360, 
    borderRadius: radii.lg, 
    overflow: 'hidden', 
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    ...colors.elevation?.card,
  },
  featureImageContainer: { 
    width: '100%', 
    height: 240, 
    backgroundColor: colors.surfaceSunken 
  },
  featureImage: { 
    width: '100%', 
    height: '100%' 
  },
  featureImageOverlay: { 
    position: 'absolute', 
    top: 0, 
    left: 0, 
    right: 0, 
    bottom: 0 
  },
  featureTextArea: { 
    padding: spacing.lg, 
    gap: spacing.sm, 
    backgroundColor: colors.surface,
    flex: 1,
  },
  featureMetaRow: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    gap: spacing.sm 
  },
  featureIconSmall: { 
    width: 24, 
    height: 24, 
    borderRadius: radii.xs, 
    alignItems: 'center', 
    justifyContent: 'center' 
  },
  featureTitle: { 
    marginTop: spacing.xs 
  },
  
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  actionSlot: { flexBasis: 240, flexGrow: 1 },
  actionCard: { flexDirection: 'row', alignItems: 'center', padding: spacing.lg, gap: spacing.md, borderRadius: radii.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  actionIcon: { width: 40, height: 40, borderRadius: radii.sm, backgroundColor: colors.limeSoft, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs },
  pressed: { opacity: 0.75 },
  section: { gap: spacing.lg },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  stack: { gap: spacing.md },
  categoryRow: { gap: spacing.md, paddingRight: spacing.lg },
  categoryChip: { alignItems: 'center', gap: spacing.sm, width: 80 },
  categoryIcon: { width: 52, height: 52, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center' },
  jobRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  jobText: { flex: 1, minWidth: 0, gap: spacing.xs },
  jobBadge: { marginTop: spacing.xs },
  jobPrice: { alignItems: 'flex-end', flexShrink: 1 },
  messageRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  messageMeta: { alignItems: 'flex-end', gap: spacing.sm },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
});
