import { useLocalSearchParams } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SupportThread } from '@/components/support/SupportThread';
import { Badge, ErrorState, Icon, ListSkeleton, Text } from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useTicket } from '@/hooks/useSupport';
import { SUPPORT_STATUS_META } from '@/lib/api/support';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

export default function SupportTicketScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const goBack = useGoBack('/settings/support');
  const insets = useSafeAreaInsets();
  const ticketQuery = useTicket(id);
  const ticket = ticketQuery.data;
  const status = ticket ? SUPPORT_STATUS_META[ticket.status] : null;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.flex}>
          <Text variant="subheading" numberOfLines={1}>
            {ticket?.subject ?? 'Support request'}
          </Text>
          {status ? (
            <View style={styles.status}>
              <Badge label={status.label} tone={status.tone} />
            </View>
          ) : null}
        </View>
      </View>

      {ticketQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={2} />
        </View>
      ) : ticketQuery.isError || !ticket || !id ? (
        <ErrorState error={ticketQuery.error} onRetry={() => void ticketQuery.refetch()} />
      ) : (
        <SupportThread ticketId={id} perspective="member" closed={ticket.status === 'closed'} />
      )}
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
      paddingBottom: spacing.md,
      marginBottom: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    flex: { flex: 1, gap: spacing.xs },
    status: { flexDirection: 'row' },
    padded: { paddingHorizontal: layout.screenPadding },
  });
