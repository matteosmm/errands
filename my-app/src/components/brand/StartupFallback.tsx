import Constants from 'expo-constants';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { config, isSupabaseConfigured } from '@/constants/config';
import { layout, radii, spacing } from '@/constants/theme';
import { useThemedStyles, type ThemeColors } from '@/theme';

import { BrandMark } from './BrandMark';

/**
 * Shown when the app cannot finish starting.
 *
 * Its reason for existing is that a release build has no console. Before this,
 * anything that stalled or threw during startup produced an identical symptom —
 * the splash screen, forever — with no way for anyone to tell a dead network
 * apart from a missing API key apart from a crash. This turns all of those into
 * something a person can read and report.
 *
 * The details block deliberately shows configuration *presence*, never values:
 * "is the key there" is the question that matters, and printing a key on a
 * screen someone will photograph and send to us is not worth the answer.
 */
export function StartupFallback({
  error,
  onRetry,
}: {
  error?: unknown;
  onRetry?: () => void;
}) {
  const styles = useThemedStyles(createStyles);

  const message =
    error instanceof Error ? error.message : error ? String(error) : 'Startup did not finish.';

  // expo-constants rather than expo-application: it is already a direct
  // dependency, and this needs no extra native module in the build.
  const facts = [
    `Version ${Constants.expoConfig?.version ?? '—'}`,
    `Supabase configured: ${isSupabaseConfigured ? 'yes' : 'NO — the build is missing its keys'}`,
    `Map provider: ${config.map.provider || 'unset'}`,
  ];

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <BrandMark size={44} />

        <Text variant="heading" center>
          Errands could not start
        </Text>

        <Text variant="body" tone="secondary" center>
          {isSupabaseConfigured
            ? 'This is usually a network problem. Check your connection and try again.'
            : 'This build was made without its Supabase keys, so it cannot reach the server. It needs to be rebuilt.'}
        </Text>

        {onRetry ? <Button label="Try again" onPress={onRetry} /> : null}

        <View style={styles.details}>
          {facts.map((fact) => (
            <Text key={fact} variant="micro" tone="muted">
              {fact}
            </Text>
          ))}
          <Text variant="micro" tone="muted" style={styles.message}>
            {message}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: {
      flexGrow: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.lg,
      padding: layout.screenPadding,
    },
    details: {
      alignSelf: 'stretch',
      gap: 2,
      padding: spacing.lg,
      borderRadius: radii.md,
      backgroundColor: colors.surfaceSunken,
    },
    message: { marginTop: spacing.sm },
  });
