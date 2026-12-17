import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, PressableScale } from '@/components/motion';
import { Button, Card, Icon, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const FAQS = [
  {
    question: 'How do I get paid?',
    answer:
      'Once you mark a job completed and the client confirms it, they can pay through the app using mobile money, bank transfer or cash. The payment appears in your Wallet.',
  },
  {
    question: 'Why can I not see a client’s phone number?',
    answer:
      'Contact details are only shared once you are working together — either in a conversation or on an accepted job. This keeps everyone’s details private.',
  },
  {
    question: 'What does the verified badge mean?',
    answer:
      'It means our team has checked a government ID against the account. Nobody can mark themselves verified.',
  },
  {
    question: 'Can I be both a client and a worker?',
    answer:
      'Yes. One account does both — post errands when you need help, and set up a worker profile to start applying for jobs.',
  },
  {
    question: 'What if a job goes wrong?',
    answer:
      'Report the user or the errand from its page. Our team reviews every report and can suspend accounts that break the rules.',
  },
];

export default function HelpScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/settings');
  const insets = useSafeAreaInsets();

  const [expanded, setExpanded] = useState<number | null>(0);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Help</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.group}>
          <Text variant="subheading">Common questions</Text>
          {FAQS.map((faq, index) => (
            <Pressable
              key={faq.question}
              onPress={() => setExpanded(expanded === index ? null : index)}
              style={styles.faq}
              accessibilityRole="button"
            >
              <View style={styles.faqHeader}>
                <Text variant="bodyStrong" style={styles.flex}>
                  {faq.question}
                </Text>
                <Icon
                  name={expanded === index ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={colors.textMuted}
                />
              </View>
              {expanded === index ? (
                <Appear from="fade">
                  <Text variant="caption" tone="secondary" style={styles.faqBody}>
                    {faq.answer}
                  </Text>
                </Appear>
              ) : null}
            </Pressable>
          ))}
        </View>

        <PressableScale
          onPress={() => router.push('/settings/support?new=1' as never)}
          style={styles.supportCard}
          accessibilityRole="button"
        >
          <View style={styles.supportIcon}>
            <Icon name="chatbubbles" size={22} color={colors.textInverse} />
          </View>
          <View style={styles.flex}>
            <Text variant="bodyStrong">Contact support</Text>
            <Text variant="caption" tone="muted">
              Chat with our team about a problem, a payment or your account.
            </Text>
          </View>
          <Icon name="chevron-forward" size={18} color={colors.textMuted} />
        </PressableScale>

        <Button
          label="See my support requests"
          variant="secondary"
          icon="file-tray-full-outline"
          onPress={() => router.push('/settings/support' as never)}
        />

        <Card>
          <View style={styles.contactRow}>
            <Icon name="mail-outline" size={20} color={colors.lime} />
            <View style={styles.flex}>
              <Text variant="bodyStrong">Still stuck?</Text>
              <Text variant="caption" tone="muted">
                Email support and we will get back to you.
              </Text>
            </View>
            <Button
              label="Email"
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={() => void Linking.openURL('mailto:support@errands.zm')}
            />
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: layout.screenPadding,
    paddingBottom: spacing.lg,
  },
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.xl },
  group: { gap: spacing.md },
  faq: {
    padding: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  faqHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  faqBody: { marginTop: spacing.md },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  supportCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  supportIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.lime,
  },
  flex: { flex: 1, gap: 2 },
});
