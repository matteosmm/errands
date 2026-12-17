import { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Switch, View } from 'react-native';

import { Card, Icon, Text } from '@/components/ui';
import { radii, spacing } from '@/constants/theme';
import { getSpeechModule } from '@/lib/voice/wakeWord';
import { useVoiceWakeStore } from '@/store/voiceWakeStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

/**
 * The switch for hands-free voice search ("say Errand").
 *
 * Asks for the microphone and speech permissions the moment it is turned on,
 * so the listener never pops a permission dialog over some unrelated screen.
 */
export function HandsFreeToggle() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const handsFree = useVoiceWakeStore((state) => state.handsFree);
  const hydrate = useVoiceWakeStore((state) => state.hydrate);
  const setHandsFree = useVoiceWakeStore((state) => state.setHandsFree);
  const [problem, setProblem] = useState<'denied' | 'unavailable' | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const speech = useMemo(() => getSpeechModule(), []);
  const available = useMemo(() => {
    try {
      return Boolean(speech?.isRecognitionAvailable());
    } catch {
      return false;
    }
  }, [speech]);

  const toggle = async (on: boolean) => {
    setProblem(null);
    if (!on) {
      setHandsFree(false);
      return;
    }
    if (!speech || !available) {
      setProblem('unavailable');
      return;
    }
    setBusy(true);
    try {
      // The browser asks for the microphone itself once listening starts.
      if (Platform.OS !== 'web') {
        const permission = await speech.requestPermissionsAsync();
        if (!permission.granted) {
          setProblem('denied');
          return;
        }
      }
      setHandsFree(true);
    } catch {
      setProblem('unavailable');
    } finally {
      setBusy(false);
    }
  };

  const detail =
    problem === 'denied'
      ? 'Allow the microphone and speech recognition for Errands in your settings, then try again.'
      : problem === 'unavailable' || !available
        ? Platform.OS === 'web'
          ? 'This browser has no speech recognition. Chrome, Edge and Safari do.'
          : 'Not available on this phone or in this version of the app.'
        : handsFree
          ? 'On. Leave this screen and say “Errand” — voice search opens, ready to listen.'
          : 'Say “Errand” on any screen to start voice search, without tapping.';

  return (
    <Card style={styles.card}>
      <View style={styles.icon}>
        <Icon name="ear-outline" size={20} color={colors.accent} />
      </View>
      <View style={styles.text}>
        <Text variant="bodyStrong">Hands-free</Text>
        <Text variant="caption" tone="secondary">{detail}</Text>
        {handsFree && available && !problem ? (
          <Text variant="micro" tone="muted">
            The phone listens only while Errands is open, using its own speech service.
          </Text>
        ) : null}
      </View>
      <Switch
        value={handsFree}
        onValueChange={(value) => void toggle(value)}
        disabled={busy}
        trackColor={{ true: colors.lime, false: colors.borderStrong }}
        thumbColor={colors.textPrimary}
        accessibilityLabel="Hands-free: say Errand to start voice search"
      />
    </Card>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    icon: {
      width: 40,
      height: 40,
      borderRadius: radii.sm,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },
    text: { flex: 1, minWidth: 0, gap: 2 },
  });
