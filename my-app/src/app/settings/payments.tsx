import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge, Card, Icon, Text } from '@/components/ui';
import { SettingsGroup, SettingsLink } from '@/components/ui/SettingsRow';
import { layout, radii, spacing } from '@/constants/theme';
import { availablePaymentMethods, getPaymentProvider } from '@/lib/payments';
import type { PaymentMethod } from '@/types/database';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const METHOD_META: Record<PaymentMethod, { label: string; hint: string; icon: string }> = {
  mobile_money: { label: 'Mobile money', hint: 'Airtel Money, MTN MoMo, Zamtel Kwacha', icon: 'phone-portrait-outline' },
  bank_transfer: { label: 'Bank transfer', hint: 'Direct transfer to a Zambian bank account', icon: 'business-outline' },
  card: { label: 'Card', hint: 'Entered on the provider’s secure page', icon: 'card-outline' },
  cash: { label: 'Cash', hint: 'Settled in person on completion', icon: 'cash-outline' },
};

export default function PaymentSettingsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const goBack = useGoBack('/settings');
  const insets = useSafeAreaInsets();

  const provider = getPaymentProvider();
  const methods = availablePaymentMethods();

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Payment settings</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card>
          <View style={styles.providerRow}>
            <View style={styles.flex}>
              <Text variant="captionStrong" tone="secondary">
                Active provider
              </Text>
              <Text variant="subheading">{provider.label}</Text>
            </View>
            <Badge
              label={provider.id === 'mock' ? 'Test mode' : 'Live'}
              tone={provider.id === 'mock' ? 'warning' : 'success'}
            />
          </View>
        </Card>

        {provider.id === 'mock' ? (
          <View style={styles.notice}>
            <Icon name="information-circle-outline" size={16} color={colors.info} />
            <Text variant="caption" tone="secondary" style={styles.flex}>
              No real money moves in test mode. Payments are recorded so the whole flow can be tried
              end to end before a live provider is connected.
            </Text>
          </View>
        ) : null}

        <View style={styles.group}>
          <Text variant="captionStrong" tone="secondary">
            Available methods
          </Text>
          <SettingsGroup>
            {methods.map((method) => {
              const meta = METHOD_META[method];
              return (
                <SettingsLink
                  key={method}
                  icon={meta.icon as never}
                  label={meta.label}
                  hint={meta.hint}
                  onPress={() => undefined}
                />
              );
            })}
          </SettingsGroup>
        </View>

        <View style={styles.security}>
          <Icon name="lock-closed-outline" size={18} color={colors.lime} />
          <Text variant="caption" tone="secondary" style={styles.flex}>
            Errands never stores card numbers, PINs or mobile money passwords. Only a transaction
            reference from the provider is kept, so a payment can be traced without exposing your
            account.
          </Text>
        </View>

        <SettingsGroup>
          <SettingsLink
            icon="receipt-outline"
            label="Transaction history"
            onPress={() => router.push('/wallet')}
          />
        </SettingsGroup>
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
  content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.lg },
  providerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  group: { gap: spacing.sm },
  notice: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: 'rgba(79, 169, 245, 0.12)',
  },
  security: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  flex: { flex: 1, gap: 2 },
});
