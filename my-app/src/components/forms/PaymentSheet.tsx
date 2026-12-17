import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { radii, spacing } from '@/constants/theme';
import { availablePaymentMethods, getPaymentProvider, paymentsApi } from '@/lib/payments';
import { useUIStore } from '@/store/uiStore';
import type { PaymentMethod, PaymentRow } from '@/types/database';
import { formatMoney } from '@/utils/format';

import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Chip, ChipGroup } from '../ui/Chip';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';
import { Text } from '../ui/Text';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

const METHOD_LABELS: Record<PaymentMethod, string> = {
  mobile_money: 'Mobile money',
  bank_transfer: 'Bank transfer',
  card: 'Card',
  cash: 'Cash on completion',
};

export type PaymentSheetProps = {
  visible: boolean;
  onClose: () => void;
  jobId: string;
  amount: number;
  currency: string;
};

/**
 * The UI knows nothing about which gateway is configured — it renders whatever
 * methods the active provider advertises and reports back exactly what the
 * provider said happened.
 */
export function PaymentSheet({ visible, onClose, jobId, amount, currency }: PaymentSheetProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showError = useUIStore((state) => state.showError);
  const provider = getPaymentProvider();
  const methods = availablePaymentMethods();

  const [method, setMethod] = useState<PaymentMethod>(methods[0] ?? 'mobile_money');
  const [account, setAccount] = useState('');
  const [payment, setPayment] = useState<PaymentRow | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) return;
    setPayment(null);
    setMessage(null);
    setAccount('');
  }, [visible]);

  // Poll while the provider has the payment in flight.
  useEffect(() => {
    if (!payment || payment.status !== 'processing' || !payment.transaction_reference) return;

    const timer = setInterval(async () => {
      try {
        const updated = await paymentsApi.poll(payment.id, payment.transaction_reference as string);
        setPayment(updated);
        if (updated.status !== 'processing') {
          setMessage(
            updated.status === 'successful'
              ? 'Payment received.'
              : (updated.failure_reason ?? 'The payment did not go through.'),
          );
        }
      } catch (error) {
        console.warn('[errands] payment poll failed', error);
      }
    }, 3000);

    return () => clearInterval(timer);
  }, [payment]);

  const handlePay = async () => {
    if (method === 'mobile_money' && account.trim().length < 9) {
      setMessage('Enter the mobile money number to charge.');
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      const result = await paymentsApi.pay({
        jobId,
        amount,
        currency,
        method,
        accountReference: account.trim() || undefined,
      });
      setPayment(result.payment);
      setMessage(result.result.message ?? null);
    } catch (error) {
      showError(error, 'The payment could not be started.');
    } finally {
      setBusy(false);
    }
  };

  const status = payment?.status;
  const settled = status === 'successful' || status === 'failed' || status === 'refunded';

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Pay for this job" height={0.72}>
      <View style={styles.amountBox}>
        <Text variant="caption" tone="secondary">
          Amount due
        </Text>
        <Text variant="display" tone="accent">
          {formatMoney(amount, currency)}
        </Text>
        <Text variant="micro" tone="muted">
          via {provider.label}
        </Text>
      </View>

      {status === 'successful' ? (
        <View style={styles.resultBox}>
          <Icon name="checkmark-circle" size={30} color={colors.success} />
          <Text variant="subheading" center>
            Payment successful
          </Text>
          <Text variant="caption" tone="muted" center>
            Reference {payment?.transaction_reference}
          </Text>
        </View>
      ) : status === 'failed' ? (
        <View style={styles.resultBox}>
          <Icon name="close-circle" size={30} color={colors.danger} />
          <Text variant="subheading" center>
            Payment failed
          </Text>
          <Text variant="caption" tone="muted" center>
            {payment?.failure_reason ?? message ?? 'Try a different method.'}
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.group}>
            <Text variant="captionStrong" tone="secondary">
              Method
            </Text>
            <ChipGroup scroll={false}>
              {methods.map((option) => (
                <Chip
                  key={option}
                  label={METHOD_LABELS[option]}
                  selected={method === option}
                  onPress={() => setMethod(option)}
                />
              ))}
            </ChipGroup>
          </View>

          {method === 'mobile_money' ? (
            <Input
              label="Mobile money number"
              value={account}
              onChangeText={setAccount}
              placeholder="0977 123 456"
              keyboardType="phone-pad"
              icon="phone-portrait-outline"
              hint="You will get a prompt on this number to approve the payment."
            />
          ) : null}

          {method === 'card' ? (
            <View style={styles.notice}>
              <Icon name="lock-closed-outline" size={16} color={colors.textMuted} />
              <Text variant="caption" tone="muted" style={styles.flex}>
                Card details are entered on the provider's secure page. Errands never sees or stores
                your card number.
              </Text>
            </View>
          ) : null}

          {message ? (
            <Text variant="caption" tone={status === 'processing' ? 'secondary' : 'danger'}>
              {message}
            </Text>
          ) : null}
        </>
      )}

      <View style={styles.actions}>
        <Button
          label={settled ? 'Done' : 'Cancel'}
          variant="secondary"
          style={styles.flex}
          onPress={onClose}
        />
        {!settled ? (
          <Button
            label={status === 'processing' ? 'Waiting…' : 'Pay now'}
            style={styles.flex}
            loading={busy || status === 'processing'}
            onPress={() => void handlePay()}
          />
        ) : null}
      </View>
    </BottomSheet>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  amountBox: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xl,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceRaised,
  },
  resultBox: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  group: { gap: spacing.md },
  notice: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceRaised,
  },
  actions: { flexDirection: 'row', gap: spacing.md, paddingTop: spacing.sm },
  flex: { flex: 1 },
});
