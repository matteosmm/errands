import { useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  Input,
  ListSkeleton,
  Text,
} from '@/components/ui';
import { layout, spacing } from '@/constants/theme';
import { useAdminVerifications } from '@/hooks/useAdmin';
import { useGoBack } from '@/hooks/useGoBack';
import { adminApi } from '@/lib/api/admin';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatRelativeTime } from '@/utils/format';

export default function AdminVerificationsScreen() {
  const goBack = useGoBack('/admin');
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const query = useAdminVerifications('pending');
  const requests = query.data ?? [];

  const openDocument = async (path: string) => {
    try {
      // Private bucket: only admins can mint a link, and it expires in minutes.
      const url = await adminApi.documentUrl(path);
      await Linking.openURL(url);
    } catch (error) {
      showError(error, 'Could not open that document.');
    }
  };

  const review = async (id: string, approve: boolean) => {
    setBusy(id);
    try {
      await adminApi.reviewVerification(id, approve ? 'verified' : 'rejected', notes[id]);
      showToast(
        approve
          ? 'Account verified. If they asked to be a rider, their activation code has been sent.'
          : 'Request rejected.',
        'success',
        4500,
      );
      // Includes the Riders list, where a code may just have gone out.
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
    } catch (error) {
      showError(error, 'Could not update that request.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">Verifications</Text>
      </View>

      {query.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => void query.refetch()}
              tintColor={colors.lime}
            />
          }
        >
          {requests.length === 0 ? (
            <EmptyState
              icon="shield-checkmark-outline"
              title="Nothing to review"
              message="New verification requests will appear here."
            />
          ) : (
            requests.map((request) => (
              <Card key={request.id}>
                <View style={styles.row}>
                  <Avatar name={request.full_name} size={44} />
                  <View style={styles.flex}>
                    <Text variant="bodyStrong">{request.full_name}</Text>
                    <Text variant="micro" tone="muted">
                      Submitted {formatRelativeTime(request.created_at)}
                    </Text>
                  </View>
                  <Badge label={request.document_type.toUpperCase()} tone="neutral" />
                </View>

                <View style={styles.docs}>
                  <Button
                    label="ID document"
                    variant="secondary"
                    size="sm"
                    icon="document-outline"
                    style={styles.flexBtn}
                    onPress={() => void openDocument(request.document_path)}
                  />
                  {request.selfie_path ? (
                    <Button
                      label="Selfie"
                      variant="secondary"
                      size="sm"
                      icon="person-outline"
                      style={styles.flexBtn}
                      onPress={() => void openDocument(request.selfie_path as string)}
                    />
                  ) : null}
                </View>

                <Input
                  value={notes[request.id] ?? ''}
                  onChangeText={(value) => setNotes((all) => ({ ...all, [request.id]: value }))}
                  placeholder="Reason, if rejecting"
                  containerStyle={styles.note}
                  maxLength={300}
                />

                <View style={styles.actions}>
                  <Button
                    label="Reject"
                    variant="outline"
                    size="sm"
                    style={styles.flexBtn}
                    loading={busy === request.id}
                    onPress={() => void review(request.id, false)}
                  />
                  <Button
                    label="Approve"
                    size="sm"
                    style={styles.flexBtn}
                    loading={busy === request.id}
                    onPress={() => void review(request.id, true)}
                  />
                </View>
              </Card>
            ))
          )}
        </ScrollView>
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
      paddingBottom: spacing.lg,
    },
    padded: { paddingHorizontal: layout.screenPadding },
    content: {
      paddingHorizontal: layout.screenPadding,
      paddingBottom: spacing.huge,
      gap: spacing.md,
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    flex: { flex: 1, gap: 2 },
    docs: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
    note: { marginTop: spacing.md },
    actions: {
      flexDirection: 'row',
      gap: spacing.md,
      marginTop: spacing.lg,
      paddingTop: spacing.lg,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    flexBtn: { flex: 1 },
  });
