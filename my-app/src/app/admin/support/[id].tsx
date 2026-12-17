import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AdminScaffold } from '@/components/admin/AdminScaffold';
import { SupportThread } from '@/components/support/SupportThread';
import { Badge, Chip, ChipGroup, ErrorState, ListSkeleton, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useAuthStore } from '@/store/authStore';
import { useTicket } from '@/hooks/useSupport';
import { adminApi } from '@/lib/api/admin';
import { SUPPORT_CATEGORIES, SUPPORT_STATUS_META } from '@/lib/api/support';
import { useUIStore } from '@/store/uiStore';
import { useThemedStyles, type ThemeColors } from '@/theme';
import type { SupportPriority, SupportStatus } from '@/types/database';
import { formatDateTime } from '@/utils/format';

const PRIORITIES: SupportPriority[] = ['low', 'normal', 'high', 'urgent'];

export default function AdminTicketScreen() {
  const styles = useThemedStyles(createStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const myId = useAuthStore((state) => state.session?.user.id);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);
  const ticketQuery = useTicket(id);
  const ticket = ticketQuery.data;
  const [busy, setBusy] = useState(false);

  const update = async (patch: { status?: SupportStatus; priority?: SupportPriority; assignToMe?: boolean }) => {
    if (!ticket) return;
    setBusy(true);
    try {
      await adminApi.updateTicket(ticket.id, patch);
      void queryClient.invalidateQueries({ queryKey: ['support', 'ticket', ticket.id] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'tickets'] });
      if (patch.status === 'resolved') showToast('Marked resolved. The member has been told.', 'success');
    } catch (error) {
      showError(error, 'Could not update that request.');
    } finally {
      setBusy(false);
    }
  };

  if (!id) return null;

  const status = ticket ? SUPPORT_STATUS_META[ticket.status] : null;
  const category = SUPPORT_CATEGORIES.find((entry) => entry.value === ticket?.category)?.label;
  const finished = ticket?.status === 'resolved' || ticket?.status === 'closed';

  return (
    <AdminScaffold title={ticket?.subject ?? 'Support request'} subtitle={category}>
      {ticketQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={2} />
        </View>
      ) : ticketQuery.isError || !ticket ? (
        <ErrorState error={ticketQuery.error} onRetry={() => void ticketQuery.refetch()} />
      ) : (
        <SupportThread
          ticketId={ticket.id}
          perspective="staff"
          header={
            <View style={styles.panel}>
              <View style={styles.panelRow}>
                {status ? <Badge label={status.label} tone={status.tone} /> : null}
                <Text variant="micro" tone="muted" style={styles.flex}>
                  Opened {formatDateTime(ticket.created_at)}
                </Text>
              </View>

              <Text variant="micro" tone="muted">
                PRIORITY
              </Text>
              <ChipGroup>
                {PRIORITIES.map((priority) => (
                  <Chip
                    key={priority}
                    label={priority}
                    selected={ticket.priority === priority}
                    onPress={() => void update({ priority })}
                  />
                ))}
              </ChipGroup>

              <ChipGroup>
                {ticket.assigned_to === myId ? (
                  <Chip label="Assigned to you" icon="person" selected onPress={() => void update({ assignToMe: false })} />
                ) : (
                  <Chip label="Assign to me" icon="person-add-outline" onPress={() => void update({ assignToMe: true })} />
                )}
                {finished ? (
                  <Chip label="Reopen" icon="refresh-outline" onPress={() => void update({ status: 'open' })} />
                ) : (
                  <Chip
                    label="Mark resolved"
                    icon="checkmark-circle-outline"
                    onPress={() => void update({ status: 'resolved' })}
                  />
                )}
                {ticket.status !== 'closed' ? (
                  <Chip label="Close" icon="lock-closed-outline" onPress={() => void update({ status: 'closed' })} />
                ) : null}
              </ChipGroup>

              {busy ? (
                <Text variant="micro" tone="muted">
                  Saving…
                </Text>
              ) : null}
            </View>
          }
        />
      )}
    </AdminScaffold>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    padded: { paddingHorizontal: layout.screenPadding },
    flex: { flex: 1 },
    panel: {
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    panelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  });
