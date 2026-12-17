import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, SegmentedControl, Text } from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useAuthStore } from '@/store/authStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

type Doc = 'terms' | 'privacy';

const TERMS: { heading: string; body: string }[] = [
  {
    heading: '1. What Errands is',
    body: 'Errands is a marketplace that connects people who need tasks done with people willing to do them. Errands is not the employer of any worker and is not a party to the agreement between a client and a worker.',
  },
  {
    heading: '2. Your account',
    body: 'You must give accurate information, keep your login details secure, and be at least 18 years old. One person, one account. You are responsible for everything done through your account.',
  },
  {
    heading: '3. Posting errands',
    body: 'Describe the work honestly, set a fair budget in Kwacha, and do not post anything illegal, unsafe or misleading. Errands may remove any posting that breaks these rules.',
  },
  {
    heading: '4. Doing work',
    body: 'Only apply for work you are able and legally allowed to do. Turn up when you said you would, and communicate through the app if anything changes.',
  },
  {
    heading: '5. Payments',
    body: 'Prices are agreed between the client and the worker. Payments made through the app are processed by third-party providers. Errands never stores your card number, PIN or mobile money password.',
  },
  {
    heading: '6. Ratings and reviews',
    body: 'Ratings must reflect your genuine experience of a completed job. Fake, paid or retaliatory reviews may be removed and the account suspended.',
  },
  {
    heading: '7. Suspension',
    body: 'Accounts involved in fraud, harassment, or repeated no-shows may be suspended or removed. We will tell you why where we can.',
  },
  {
    heading: '8. Liability',
    body: 'Errands provides the platform, not the work itself. Agree the details clearly and take reasonable safety precautions when meeting anyone in person.',
  },
];

const PRIVACY: { heading: string; body: string }[] = [
  {
    heading: 'What we collect',
    body: 'Your name, contact details, profile photo, approximate location, the errands you post or apply for, your messages, and your ratings.',
  },
  {
    heading: 'Why we collect it',
    body: 'To match you with nearby work, let people contact you about a job, calculate distances, keep the platform safe, and settle payments.',
  },
  {
    heading: 'Who can see what',
    body: 'Your name, photo, rating, city and reviews are public to signed-in users. Your phone number and email are only released to people you share a conversation or a job with. Verification documents are private to our review team.',
  },
  {
    heading: 'Location',
    body: 'Location is used to show nearby errands and workers. You can refuse the permission and pick your area by hand — the app keeps working. Your exact pin is not shown publicly.',
  },
  {
    heading: 'Payments',
    body: 'Payment providers handle card and mobile money details directly. We store only the amount, status and a transaction reference.',
  },
  {
    heading: 'Keeping your data',
    body: 'We keep your data while your account is open. When you delete your account we remove your profile, errands and messages, except where we must keep records for legal or fraud-prevention reasons.',
  },
  {
    heading: 'Your choices',
    body: 'You can edit or delete your profile, turn off notification categories, hide yourself from worker search, and request deletion of your account at any time from Settings.',
  },
];

export default function LegalScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  // Also opened from sign-up, before the reader has an account (see _layout).
  const signedIn = useAuthStore((state) => state.session != null);
  const goBack = useGoBack(signedIn ? '/settings' : '/(auth)/register');
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ doc?: string }>();
  const [doc, setDoc] = useState<Doc>(params.doc === 'privacy' ? 'privacy' : 'terms');

  const sections = doc === 'terms' ? TERMS : PRIVACY;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Legal</Text>
      </View>

      <View style={styles.switcher}>
        <SegmentedControl<Doc>
          value={doc}
          onChange={setDoc}
          segments={[
            { value: 'terms', label: 'Terms' },
            { value: 'privacy', label: 'Privacy' },
          ]}
        />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text variant="caption" tone="muted">
          Last updated 12 August 2026 · Errands, Lusaka, Zambia
        </Text>

        {sections.map((section) => (
          <View key={section.heading} style={styles.section}>
            <Text variant="subheading">{section.heading}</Text>
            <Text variant="body" tone="secondary">
              {section.body}
            </Text>
          </View>
        ))}

        <Text variant="caption" tone="muted">
          This is a plain-language summary written for the app. Have it reviewed by a Zambian lawyer
          before you launch publicly.
        </Text>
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
  switcher: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.lg },
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.xl },
  section: { gap: spacing.sm },
});
