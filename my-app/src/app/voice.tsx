import { FlashList } from '@shopify/flash-list';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErrandCard } from '@/components/cards/ErrandCard';
import { Appear, PressableScale } from '@/components/motion';
import {
  Badge,
  Button,
  Card,
  categoryIcon,
  Chip,
  ChipGroup,
  EmptyState,
  ErrorState,
  Icon,
  ListSkeleton,
  SearchBar,
  SegmentedControl,
  Text,
} from '@/components/ui';
import { FeatureGate } from '@/components/ui/FeatureGate';
import { HandsFreeToggle } from '@/components/voice/HandsFreeToggle';
import { VoiceOrb, type VoiceOrbState } from '@/components/voice/VoiceOrb';
import { VoiceResultsMap } from '@/components/voice/VoiceResultsMap';
import { VoiceWaveform } from '@/components/voice/VoiceWaveform';
import { layout, radii, spacing } from '@/constants/theme';
import { useCategories, useSavedIds, useToggleSaved } from '@/hooks/queries';
import { useGoBack } from '@/hooks/useGoBack';
import { useVoiceCapture, useVoiceMatches, useVoiceUnderstand, type VoiceCapture } from '@/hooks/useVoiceSearch';
import {
  filtersFromUnderstanding,
  type VoiceFilters,
  type VoiceInput,
  type VoiceLanguage,
  type VoiceUnderstanding,
} from '@/lib/api/voice';
import { useCreateErrandStore } from '@/store/createErrandStore';
import { useLocationStore } from '@/store/locationStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatBudgetRange } from '@/utils/format';

/** Tapping one runs it as if it had been spoken — also handy for a first try. */
const EXAMPLES: { text: string; language: VoiceLanguage; label: string }[] = [
  { text: 'Ndefwaya incito ya kucapa ifyakufwala ku Kabwata', language: 'bem', label: 'Icibemba' },
  { text: 'Ndefwaya piece work ya construction ku Chilenje, lelo', language: 'auto', label: 'Mixed' },
  { text: 'Delivery jobs near Matero, around K200, today', language: 'en', label: 'English' },
];

const LANGUAGE_LABEL: Record<VoiceUnderstanding['language'], string> = {
  bem: 'Icibemba',
  en: 'English',
  mixed: 'Icibemba + English',
  other: 'Other language',
};

const RADIUS_STEPS = [5, 10, 25, 50, 100];

function formatClock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function VoiceSearchRoute() {
  return (
    <FeatureGate feature="voice_search" title="Voice search">
      <VoiceSearchScreen />
    </FeatureGate>
  );
}

function VoiceSearchScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/(tabs)/explore');
  const insets = useSafeAreaInsets();

  const [language, setLanguage] = useState<VoiceLanguage>('auto');
  const [typed, setTyped] = useState('');
  const [understanding, setUnderstanding] = useState<VoiceUnderstanding | null>(null);
  const [filters, setFilters] = useState<VoiceFilters | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'map'>('list');
  const params = useLocalSearchParams<{ autostart?: string }>();

  const understand = useVoiceUnderstand();
  const matches = useVoiceMatches(filters);
  const categoriesQuery = useCategories();
  const location = useLocationStore((state) => state.location);
  const savedIds = useSavedIds();
  const toggleSaved = useToggleSaved();
  /** What the phone heard, shown while the request is being understood. */
  const [heardLive, setHeardLive] = useState('');

  const run = useCallback(
    (input: Omit<VoiceInput, 'categories'>) => {
      setNotice(null);
      understand.mutate(
        {
          ...input,
          categories: categoriesQuery.data ?? [],
          // The AI is shown the errands near here. The Lusaka fallback is not
          // "here", so without a real fix it gets the newest ones anywhere.
          location: location.isFallback ? null : location.coords,
        },
        {
          onSuccess: (result) => {
            setView('list');
            setUnderstanding(result);
            setFilters(filtersFromUnderstanding(result));
          },
        },
      );
    },
    [understand, categoriesQuery.data, location.isFallback, location.coords],
  );

  // Called when someone stops talking — by tapping, pausing, or the time limit.
  const handleCaptured = useCallback(
    (capture: VoiceCapture) => {
      if (!capture.text && !capture.recording) {
        setNotice("We didn't catch that. Tap the microphone and speak for a few seconds.");
        return;
      }
      setHeardLive(capture.text);
      run({ recording: capture.recording, text: capture.text, spoken: capture.engine === 'device', language });
    },
    [run, language],
  );

  const capture = useVoiceCapture(handleCaptured);

  const listening = capture.status === 'recording' || capture.status === 'starting';
  const orbState: VoiceOrbState = understand.isPending ? 'thinking' : listening ? 'listening' : 'idle';
  const showResults = understanding !== null && !understand.isPending && !listening;

  const startListening = useCallback(() => {
    setNotice(null);
    setHeardLive('');
    understand.reset();
    void capture.start();
  }, [capture, understand]);

  // Opened by saying "Errand": start recording straight away. The short wait
  // lets the wake-word recogniser hand the microphone over first.
  const autostarted = useRef(false);
  const startListeningRef = useRef(startListening);
  startListeningRef.current = startListening;
  useEffect(() => {
    if (params.autostart !== '1' || autostarted.current) return;
    autostarted.current = true;
    const timer = setTimeout(() => startListeningRef.current(), 450);
    return () => clearTimeout(timer);
  }, [params.autostart]);

  const onOrbPress = () => {
    if (listening) void capture.stop();
    else startListening();
  };

  const startOver = () => {
    understand.reset();
    setView('list');
    setUnderstanding(null);
    setFilters(null);
    setNotice(null);
    setHeardLive('');
  };

  const speakAgain = () => {
    startOver();
    void capture.start();
  };

  const submitTyped = (text: string, hint: VoiceLanguage = language) => {
    const trimmed = text.trim();
    if (trimmed.length < 2) return;
    setHeardLive('');
    run({ text: trimmed, language: hint });
  };

  /** "I need someone to…" — hand the request to the post-an-errand flow instead. */
  const postInstead = () => {
    if (!understanding) return;
    const draft = useCreateErrandStore.getState();
    draft.reset();
    draft.setField('title', understanding.summary);
    draft.setField(
      'description',
      understanding.language === 'en' ? understanding.english : `${understanding.english}\n\n“${understanding.transcript}”`,
    );
    draft.setField('categoryId', understanding.categoryIds[0] ?? null);
    if (understanding.budgetMin != null && understanding.budgetMax != null) {
      draft.setField('budgetMin', understanding.budgetMin);
      draft.setField('budgetMax', understanding.budgetMax);
    } else if (understanding.budgetMin != null || understanding.budgetMax != null) {
      draft.setField('budgetAmount', understanding.budgetMax ?? understanding.budgetMin);
    }
    draft.setField('isUrgent', understanding.urgency === 'now' || understanding.urgency === 'today');
    router.push('/(tabs)/create');
  };

  const items = useMemo(() => matches.data?.pages.flatMap((page) => page.items) ?? [], [matches.data]);
  const placedCount = useMemo(
    () => items.filter((item) => item.latitude != null && item.longitude != null).length,
    [items],
  );

  // Jobs found: pop the map up straight away — once per search, so closing it
  // to read the list sticks while filters are tweaked.
  const poppedFor = useRef<VoiceUnderstanding | null>(null);
  useEffect(() => {
    if (!understanding || matches.isPending || poppedFor.current === understanding) return;
    poppedFor.current = understanding;
    if (placedCount > 0) setView('map');
  }, [understanding, matches.isPending, placedCount]);
  const categoryById = useMemo(
    () => new Map((categoriesQuery.data ?? []).map((category) => [category.id, category])),
    [categoriesQuery.data],
  );

  // Editing a filter drops the AI's picks: they answered the request as
  // spoken, and the filters now say something different.
  const update = (change: Partial<VoiceFilters>) =>
    setFilters((current) => (current ? { ...current, ...change, aiMatches: [] } : current));

  /* ------------------------------------------------------------------------ */
  /* Header (always visible)                                                   */
  /* ------------------------------------------------------------------------ */

  const header = (
    <View style={styles.topBar}>
      <Pressable onPress={() => goBack()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Go back" style={styles.roundButton}>
        <Icon name="chevron-back" size={20} />
      </Pressable>
      <View style={styles.flex}>
        <Text variant="subheading">Smart voice search</Text>
        <Text variant="micro" tone="muted">Icibemba · English</Text>
      </View>
      {showResults ? (
        <View style={styles.headerActions}>
          {placedCount > 0 ? (
            <Pressable
              onPress={() => setView(view === 'map' ? 'list' : 'map')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={view === 'map' ? 'Show the list' : 'Show on the map'}
              style={styles.roundButton}
            >
              <Icon name={view === 'map' ? 'list' : 'map-outline'} size={19} />
            </Pressable>
          ) : null}
          {view === 'map' ? (
            <Pressable onPress={speakAgain} hitSlop={10} accessibilityRole="button" accessibilityLabel="Speak again" style={styles.roundButton}>
              <Icon name="mic" size={19} />
            </Pressable>
          ) : (
            <Pressable onPress={startOver} hitSlop={10} accessibilityRole="button" accessibilityLabel="New search" style={styles.roundButton}>
              <Icon name="refresh" size={19} />
            </Pressable>
          )}
        </View>
      ) : null}
    </View>
  );

  /* ------------------------------------------------------------------------ */
  /* Results                                                                   */
  /* ------------------------------------------------------------------------ */

  if (showResults && understanding && filters && view === 'map' && placedCount > 0) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
        {header}
        <View style={[styles.mapArea, { paddingBottom: insets.bottom + spacing.md }]}>
          <VoiceResultsMap
            errands={items}
            summary={understanding.summary}
            backdrop={colors.background}
            onClose={() => setView('list')}
            onOpen={(id) => router.push(`/errands/${id}`)}
          />
        </View>
      </View>
    );
  }

  if (showResults && understanding && filters) {
    const radiusIndex = RADIUS_STEPS.indexOf(filters.radiusKm);
    const nextRadius = RADIUS_STEPS[(radiusIndex + 1) % RADIUS_STEPS.length] ?? RADIUS_STEPS[0];
    const hasBudget = filters.minBudget != null || filters.maxBudget != null;

    const resultsHeader = (
      <View style={styles.resultsHeader}>
        <Appear>
          <Card style={styles.heardCard}>
            <View style={styles.heardTop}>
              <Badge label={LANGUAGE_LABEL[understanding.language]} tone="accent" icon="language-outline" />
              {understanding.confidence === 'low' ? <Badge label="Not sure" tone="warning" icon="help-circle-outline" /> : null}
              {understanding.engine === 'device' ? (
                <Badge label="Quick match on your phone" tone="neutral" icon="phone-portrait-outline" />
              ) : null}
            </View>
            <Text variant="micro" tone="muted">WE HEARD</Text>
            <Text variant="body" style={styles.quote}>“{understanding.transcript}”</Text>
            {understanding.language !== 'en' && understanding.english ? (
              <Text variant="caption" tone="secondary">In English: {understanding.english}</Text>
            ) : null}
            <View style={styles.summaryRow}>
              <Icon name="sparkles" size={16} color={colors.accent} />
              <Text variant="bodyStrong" style={styles.flex}>{understanding.summary}</Text>
            </View>
            {understanding.followUp ? (
              <View style={styles.followUp}>
                <Text variant="caption" style={styles.flex}>{understanding.followUp}</Text>
                <Button label="Say more" size="sm" variant="outline" icon="mic" fullWidth={false} onPress={speakAgain} />
              </View>
            ) : null}
          </Card>
        </Appear>

        <Appear index={1}>
          <View style={styles.filtersBlock}>
            <Text variant="captionStrong" tone="secondary">Filters · tap one to remove it</Text>
            <ChipGroup scroll={false}>
              {filters.categoryIds.map((id) => {
                const category = categoryById.get(id);
                return (
                  <Chip
                    key={id}
                    label={category?.name ?? 'Category'}
                    icon={category ? categoryIcon(category.icon) : 'pricetag-outline'}
                    selected
                    onPress={() => update({ categoryIds: filters.categoryIds.filter((value) => value !== id) })}
                  />
                );
              })}
              {filters.keywords.map((keyword) => (
                <Chip
                  key={keyword}
                  label={keyword}
                  icon="search-outline"
                  selected
                  onPress={() => update({ keywords: filters.keywords.filter((value) => value !== keyword) })}
                />
              ))}
              {filters.area ? <Chip label={filters.area} icon="location-outline" selected onPress={() => update({ area: null })} /> : null}
              {hasBudget ? (
                <Chip
                  label={formatBudgetRange(null, filters.minBudget, filters.maxBudget)}
                  icon="cash-outline"
                  selected
                  onPress={() => update({ minBudget: null, maxBudget: null })}
                />
              ) : null}
              <Chip
                label="Urgent only"
                icon="flash-outline"
                selected={filters.urgentOnly}
                onPress={() => update({ urgentOnly: !filters.urgentOnly })}
              />
              <Chip label={`Within ${filters.radiusKm} km`} icon="navigate-outline" onPress={() => update({ radiusKm: nextRadius })} />
            </ChipGroup>
          </View>
        </Appear>

        {understanding.intent === 'hire_help' ? (
          <Appear index={2}>
            <PressableScale onPress={postInstead} haptic="selection" style={styles.hireBanner} accessibilityRole="button">
              <View style={styles.hireIcon}>
                <Icon name="add" size={20} color={colors.onPrimary} />
              </View>
              <View style={styles.flex}>
                <Text variant="bodyStrong">Need someone to do this for you?</Text>
                <Text variant="caption" tone="secondary">Post it as an errand — we'll fill in the details.</Text>
              </View>
              <Icon name="chevron-forward" size={18} color={colors.textMuted} />
            </PressableScale>
          </Appear>
        ) : null}

        {!matches.isPending && !matches.isError ? (
          <View style={styles.countRow}>
            <Text variant="captionStrong" tone="secondary" style={styles.flex}>
              {items.length === 0
                ? 'No matches yet'
                : `${items.length}${matches.hasNextPage ? '+' : ''} matching errand${items.length === 1 ? '' : 's'}`}
            </Text>
            {placedCount > 0 ? <Chip label="Map" icon="map-outline" onPress={() => setView('map')} /> : null}
          </View>
        ) : null}
      </View>
    );

    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
        {header}
        {matches.isPending ? (
          <ScrollView contentContainerStyle={styles.listContent}>
            {resultsHeader}
            <ListSkeleton count={3} />
          </ScrollView>
        ) : matches.isError ? (
          <ScrollView contentContainerStyle={styles.listContent}>
            {resultsHeader}
            <ErrorState error={matches.error} onRetry={() => void matches.refetch()} />
          </ScrollView>
        ) : (
          <FlashList
            data={items}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            ListHeaderComponent={resultsHeader}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            showsVerticalScrollIndicator={false}
            onEndReachedThreshold={0.6}
            onEndReached={() => {
              if (matches.hasNextPage && !matches.isFetchingNextPage) void matches.fetchNextPage();
            }}
            ListEmptyComponent={
              <EmptyState
                icon="search-outline"
                title="No open errands match that yet"
                message="Remove a filter or widen the distance. New errands are posted every day."
                actionLabel={filters.radiusKm < 100 ? 'Search up to 100 km' : 'Clear filters'}
                onAction={() =>
                  filters.radiusKm < 100
                    ? update({ radiusKm: 100 })
                    : update({ categoryIds: [], keywords: [], area: null, minBudget: null, maxBudget: null, urgentOnly: false })
                }
              />
            }
            renderItem={({ item, index }) => (
              <Appear index={index}>
                <ErrandCard
                  errand={item}
                  onPress={(id) => router.push(`/errands/${id}`)}
                  isSaved={savedIds.data?.has(item.id) ?? false}
                  onToggleSave={(id) => toggleSaved.mutate({ errandId: id, saved: savedIds.data?.has(id) ?? false })}
                />
              </Appear>
            )}
          />
        )}

        <View style={[styles.speakAgain, { bottom: insets.bottom + spacing.lg }]} pointerEvents="box-none">
          <Button
            label="Speak again"
            icon="mic"
            fullWidth={false}
            onPress={speakAgain}
          />
        </View>
      </View>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* Ready / listening / thinking                                              */
  /* ------------------------------------------------------------------------ */

  const error = understand.error;
  const status = understand.isPending
    ? { title: 'Understanding…', detail: 'Matching what you said to errands near you.' }
    : listening
      ? {
          title: `Listening  ${formatClock(capture.durationMs)}`,
          detail: capture.live
            ? 'Speak naturally — we search as soon as you pause, or tap to finish.'
            : 'Tap the button when you have finished.',
        }
      : { title: 'Tap and speak', detail: 'Say the kind of work you want, where, and roughly what it should pay.' };
  const liveText = listening ? capture.transcript : understand.isPending ? heardLive : '';

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      {header}
      <ScrollView
        contentContainerStyle={[styles.readyContent, { paddingBottom: insets.bottom + spacing.huge }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.intro}>
          <Text variant="heading" center>What work are you looking for?</Text>
          <Text variant="body" tone="secondary" center>
            Speak in Icibemba or English — or both. We'll find matching errands nearby.
          </Text>
        </View>

        <SegmentedControl<VoiceLanguage>
          value={language}
          onChange={setLanguage}
          segments={[
            { value: 'auto', label: 'Auto' },
            { value: 'bem', label: 'Icibemba' },
            { value: 'en', label: 'English' },
          ]}
        />

        <View style={styles.orbArea}>
          <VoiceOrb state={orbState} level={capture.level} onPress={onOrbPress} />
          <VoiceWaveform active={listening} level={capture.level} color={colors.limeDeep} />
          <Text variant="subheading" center style={styles.statusTitle}>{status.title}</Text>
          <Text variant="caption" tone="secondary" center style={styles.statusDetail}>{status.detail}</Text>
          {listening && capture.live ? (
            <Appear from="fade" style={styles.liveCaption}>
              <View style={styles.liveDot} />
              <Text variant="body" style={styles.flex} numberOfLines={4}>
                {liveText || <Text variant="body" tone="muted">Start speaking…</Text>}
              </Text>
            </Appear>
          ) : understand.isPending && liveText ? (
            <Appear from="fade" style={styles.liveCaption}>
              <Icon name="chatbubble-ellipses-outline" size={16} color={colors.accent} />
              <Text variant="body" style={[styles.flex, styles.quote]} numberOfLines={4}>“{liveText}”</Text>
            </Appear>
          ) : null}
          {listening ? (
            <Button label="Cancel" variant="ghost" size="sm" fullWidth={false} onPress={() => void capture.cancel()} />
          ) : null}
        </View>

        {capture.fellBack && !listening ? (
          <Card style={styles.problem}>
            <Icon name="recording-outline" size={20} color={colors.info} />
            <Text variant="caption" style={styles.flex}>
              Live captions aren't available here, so we record your voice instead and transcribe it on our server.
            </Text>
          </Card>
        ) : null}

        {capture.status === 'denied' ? (
          <Card style={styles.problem}>
            <Icon name="mic-off-outline" size={20} color={colors.warning} />
            <View style={styles.flex}>
              <Text variant="bodyStrong">Microphone access is off</Text>
              <Text variant="caption" tone="secondary">
                Allow the microphone in your settings, or type what you are looking for below.
              </Text>
            </View>
            {Platform.OS !== 'web' ? (
              <Button label="Settings" size="sm" variant="outline" fullWidth={false} onPress={() => void Linking.openSettings()} />
            ) : null}
          </Card>
        ) : capture.status === 'error' ? (
          <Card style={styles.problem}>
            <Icon name="alert-circle-outline" size={20} color={colors.warning} />
            <Text variant="caption" style={styles.flex}>
              We couldn't start the microphone. Try again, or type what you are looking for below.
            </Text>
          </Card>
        ) : null}

        {notice || error ? (
          <Appear from="fade">
            <Card style={styles.problem}>
              <Icon name="information-circle-outline" size={20} color={colors.warning} />
              <Text variant="caption" style={styles.flex}>{notice ?? error?.message}</Text>
            </Card>
          </Appear>
        ) : null}

        <HandsFreeToggle />

        <View style={styles.typeBlock}>
          <Text variant="captionStrong" tone="secondary">Prefer to type?</Text>
          <SearchBar
            value={typed}
            onChangeText={setTyped}
            placeholder="Type it in Icibemba or English"
            onSubmit={() => submitTyped(typed)}
            editable={!understand.isPending && !listening}
          />
          {typed.trim().length >= 2 ? (
            <Button label="Find errands" icon="arrow-forward" iconPosition="right" loading={understand.isPending} onPress={() => submitTyped(typed)} />
          ) : null}
        </View>

        <View style={styles.examples}>
          <Text variant="captionStrong" tone="secondary">Try saying</Text>
          {EXAMPLES.map((example, index) => (
            <Appear key={example.text} index={index}>
              <PressableScale
                onPress={() => {
                  setTyped(example.text);
                  submitTyped(example.text, example.language);
                }}
                disabled={understand.isPending || listening}
                style={styles.example}
                accessibilityRole="button"
                accessibilityLabel={`Search for: ${example.text}`}
              >
                <Icon name="chatbubble-ellipses-outline" size={18} color={colors.accent} />
                <View style={styles.flex}>
                  <Text variant="body">“{example.text}”</Text>
                  <Text variant="micro" tone="muted">{example.label}</Text>
                </View>
              </PressableScale>
            </Appear>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    flex: { flex: 1, minWidth: 0 },
    topBar: {
      width: '100%',
      maxWidth: 760,
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.md,
    },
    headerActions: { flexDirection: 'row', gap: spacing.sm },
    mapArea: { flex: 1, width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: spacing.md },
    roundButton: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    readyContent: {
      width: '100%',
      maxWidth: 560,
      alignSelf: 'center',
      paddingHorizontal: layout.screenPadding,
      gap: spacing.xl,
    },
    intro: { gap: spacing.sm, paddingTop: spacing.md },
    orbArea: { alignItems: 'center', gap: spacing.xs },
    statusTitle: { marginTop: spacing.sm },
    statusDetail: { maxWidth: 320 },
    liveCaption: {
      alignSelf: 'stretch',
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      marginTop: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    liveDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      marginTop: 8,
      backgroundColor: colors.danger,
    },
    problem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    typeBlock: { gap: spacing.sm },
    examples: { gap: spacing.sm },
    example: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    listContent: {
      width: '100%',
      maxWidth: 760,
      alignSelf: 'center',
      paddingHorizontal: layout.screenPadding,
      paddingBottom: layout.tabBarClearance,
    },
    resultsHeader: { gap: spacing.lg, paddingBottom: spacing.md },
    heardCard: { gap: spacing.sm },
    heardTop: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.xs },
    quote: { fontStyle: 'italic' },
    summaryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
    followUp: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginTop: spacing.sm,
      padding: spacing.md,
      borderRadius: radii.sm,
      backgroundColor: colors.surfaceRaised,
    },
    filtersBlock: { gap: spacing.sm },
    hireBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.md,
      backgroundColor: colors.limeSoft,
      borderWidth: 1,
      borderColor: colors.border,
    },
    hireIcon: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
    },
    countRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.xs },
    separator: { height: spacing.md },
    speakAgain: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  });
