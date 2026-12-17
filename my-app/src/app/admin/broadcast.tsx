import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { AdminScaffold } from '@/components/admin/AdminScaffold';
import { Appear } from '@/components/motion';
import { BrandMark } from '@/components/brand/BrandMark';
import { Button, Input, SegmentedControl, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { adminApi, type BroadcastAudience } from '@/lib/api/admin';
import { useUIStore } from '@/store/uiStore';
import { useThemedStyles, type ThemeColors } from '@/theme';
import { confirmAction } from '@/utils/confirm';

const AUDIENCE_COPY: Record<BroadcastAudience, string> = {
  all: 'every member',
  workers: 'every member with an active worker profile',
  clients: 'members who are not workers',
  staff: 'admins and moderators only',
};

export default function AdminBroadcastScreen() {
  const styles = useThemedStyles(createStyles);
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const [audience, setAudience] = useState<BroadcastAudience>('all');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  const valid = title.trim().length >= 3 && body.trim().length >= 3;

  const send = async () => {
    if (!valid) {
      showToast('Add a title and a message.', 'error');
      return;
    }
    const ok = await confirmAction({
      title: 'Send this broadcast?',
      message: `It goes to ${AUDIENCE_COPY[audience]} as a notification and a push. This cannot be recalled.`,
      confirmLabel: 'Send',
    });
    if (!ok) return;

    setSending(true);
    try {
      const sent = await adminApi.broadcast(title, body, audience);
      showToast(`Sent to ${sent.toLocaleString()} member${sent === 1 ? '' : 's'}.`, 'success', 4000);
      setTitle('');
      setBody('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'actions'] });
    } catch (error) {
      showError(error, 'Could not send the broadcast.');
    } finally {
      setSending(false);
    }
  };

  return (
    <AdminScaffold title="Broadcast" subtitle="One message, every phone" adminOnly>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.section}>
            <Text variant="micro" tone="muted">
              WHO RECEIVES IT
            </Text>
            <SegmentedControl<BroadcastAudience>
              segments={[
                { value: 'all', label: 'Everyone' },
                { value: 'workers', label: 'Workers' },
                { value: 'clients', label: 'Clients' },
                { value: 'staff', label: 'Staff' },
              ]}
              value={audience}
              onChange={setAudience}
            />
            <Text variant="caption" tone="muted">
              Goes to {AUDIENCE_COPY[audience]}. Suspended accounts are skipped.
            </Text>
          </View>

          <Input label="Title" value={title} onChangeText={setTitle} maxLength={80} placeholder="New in Errands" />
          <Input
            label="Message"
            value={body}
            onChangeText={setBody}
            multiline
            maxLength={500}
            placeholder="Keep it short — this shows on the lock screen."
            hint={`${body.length}/500`}
          />

          {title.trim() || body.trim() ? (
            <Appear from="fade" style={styles.section}>
              <Text variant="micro" tone="muted">
                PREVIEW
              </Text>
              <View style={styles.preview}>
                <BrandMark size={22} />
                <View style={styles.flexText}>
                  <Text variant="captionStrong" numberOfLines={1}>
                    {title.trim() || 'Title'}
                  </Text>
                  <Text variant="caption" tone="secondary" numberOfLines={3}>
                    {body.trim() || 'Your message'}
                  </Text>
                </View>
                <Text variant="micro" tone="muted">
                  now
                </Text>
              </View>
            </Appear>
          ) : null}

          <Button
            label="Send broadcast"
            icon="megaphone-outline"
            disabled={!valid}
            loading={sending}
            onPress={() => void send()}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </AdminScaffold>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    flex: { flex: 1 },
    flexText: { flex: 1, gap: 2 },
    content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.xl },
    section: { gap: spacing.sm },
    preview: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
  });
