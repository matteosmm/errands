import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { AdminScaffold } from '@/components/admin/AdminScaffold';
import { Appear } from '@/components/motion';
import { Button, EmptyState, ErrorState, Icon, Input, ListSkeleton, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useFeatureFlags } from '@/hooks/useFeatures';
import { adminApi } from '@/lib/api/admin';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { AppFeatureRow } from '@/types/database';
import { confirmAction } from '@/utils/confirm';
import { formatRelativeTime } from '@/utils/format';

const CATEGORY_META: Record<string, { title: string; icon: IconName }> = {
  platform: { title: 'Platform', icon: 'planet-outline' },
  marketplace: { title: 'Smart Market', icon: 'storefront-outline' },
  finance: { title: 'Money', icon: 'wallet-outline' },
  communication: { title: 'Communication', icon: 'chatbubbles-outline' },
};

/** Switches that carry a message the admin writes. */
const WITH_MESSAGE = new Set(['maintenance_mode', 'announcement']);

/** Turning these on (or off, for the rest) affects everyone instantly — confirm first. */
const DANGEROUS_ON = new Set(['maintenance_mode']);

export default function AdminFeaturesScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const featuresQuery = useFeatureFlags();
  const features = featuresQuery.data ?? [];

  const groups = useMemo(() => {
    const byCategory = new Map<string, AppFeatureRow[]>();
    for (const feature of features) {
      const list = byCategory.get(feature.category) ?? [];
      list.push(feature);
      byCategory.set(feature.category, list);
    }
    return Array.from(byCategory.entries());
  }, [features]);

  return (
    <AdminScaffold title="Feature controls" subtitle="Changes reach every phone within seconds" adminOnly>
      {featuresQuery.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={4} />
        </View>
      ) : featuresQuery.isError ? (
        <ErrorState error={featuresQuery.error} onRetry={() => void featuresQuery.refetch()} />
      ) : features.length === 0 ? (
        <EmptyState
          icon="construct-outline"
          title="Not set up yet"
          message="Run supabase/patches/006_admin_operations.sql in the Supabase SQL editor to enable feature controls."
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={featuresQuery.isRefetching}
              onRefresh={() => void featuresQuery.refetch()}
              tintColor={colors.lime}
            />
          }
        >
          {groups.map(([category, rows], groupIndex) => {
            const meta = CATEGORY_META[category] ?? { title: category, icon: 'options-outline' as IconName };
            return (
              <Appear key={category} index={groupIndex} style={styles.group}>
                <View style={styles.groupHeader}>
                  <Icon name={meta.icon} size={16} color={colors.textMuted} />
                  <Text variant="micro" tone="muted">
                    {meta.title.toUpperCase()}
                  </Text>
                </View>
                <View style={styles.card}>
                  {rows.map((feature, index) => (
                    <FeatureRow key={feature.key} feature={feature} last={index === rows.length - 1} />
                  ))}
                </View>
              </Appear>
            );
          })}

          <View style={styles.note}>
            <Icon name="shield-checkmark-outline" size={16} color={colors.textMuted} />
            <Text variant="caption" tone="muted" style={styles.flex}>
              Switches are enforced by the database as well as hidden in the app, so older versions of the app
              cannot get around them. Staff accounts are never blocked, so you can still test a feature while it is
              off.
            </Text>
          </View>
        </ScrollView>
      )}
    </AdminScaffold>
  );
}

function FeatureRow({ feature, last }: { feature: AppFeatureRow; last: boolean }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const queryClient = useQueryClient();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const [enabled, setEnabled] = useState(feature.enabled);
  const [message, setMessage] = useState(feature.value?.message ?? '');
  const [saving, setSaving] = useState(false);
  const hasMessage = WITH_MESSAGE.has(feature.key);

  // Another admin (or this one, on another phone) may change it underneath us.
  useEffect(() => {
    setEnabled(feature.enabled);
    setMessage(feature.value?.message ?? '');
  }, [feature.enabled, feature.value?.message]);

  const save = async (nextEnabled: boolean, nextMessage = message) => {
    const risky = DANGEROUS_ON.has(feature.key) ? nextEnabled : !nextEnabled && !hasMessage;
    if (risky) {
      const ok = await confirmAction({
        title: `${nextEnabled ? 'Turn on' : 'Turn off'} ${feature.label.toLowerCase()}?`,
        message:
          feature.key === 'maintenance_mode'
            ? 'Every member will see the maintenance screen until you turn it off. Staff are unaffected.'
            : `This takes effect for every member straight away.`,
        confirmLabel: nextEnabled ? 'Turn on' : 'Turn off',
        destructive: true,
      });
      if (!ok) return;
    }
    if (hasMessage && nextEnabled && !nextMessage.trim()) {
      showToast('Write the message members should see first.', 'error');
      return;
    }

    setEnabled(nextEnabled);
    setSaving(true);
    try {
      await adminApi.setFeature(
        feature.key,
        nextEnabled,
        hasMessage ? { ...feature.value, message: nextMessage.trim() } : undefined,
      );
      void queryClient.invalidateQueries({ queryKey: ['features'] });
      showToast(`${feature.label} ${nextEnabled ? 'on' : 'off'}.`, 'success');
    } catch (error) {
      setEnabled(feature.enabled);
      showError(error, 'Could not change that setting.');
    } finally {
      setSaving(false);
    }
  };

  const messageChanged = hasMessage && message.trim() !== (feature.value?.message ?? '').trim();

  return (
    <View style={[styles.row, !last && styles.rowBorder]}>
      <View style={styles.rowTop}>
        <View style={styles.flex}>
          <Text variant="bodyStrong">{feature.label}</Text>
          {feature.description ? (
            <Text variant="caption" tone="muted">
              {feature.description}
            </Text>
          ) : null}
          <Text variant="micro" tone="muted">
            Changed {formatRelativeTime(feature.updated_at)}
          </Text>
        </View>
        <Switch
          value={enabled}
          disabled={saving}
          onValueChange={(next) => void save(next)}
          trackColor={{ true: feature.key === 'maintenance_mode' ? colors.danger : colors.lime, false: colors.borderStrong }}
          thumbColor="#FFFFFF"
          accessibilityLabel={feature.label}
        />
      </View>

      {hasMessage ? (
        <View style={styles.messageBox}>
          <Input
            value={message}
            onChangeText={setMessage}
            placeholder={
              feature.key === 'maintenance_mode' ? 'We will be back shortly…' : 'What should members see?'
            }
            multiline
            maxLength={240}
          />
          {messageChanged ? (
            <Button
              label="Save message"
              size="sm"
              variant="secondary"
              loading={saving}
              onPress={() => void save(enabled, message)}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    padded: { paddingHorizontal: layout.screenPadding },
    content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.xl },
    flex: { flex: 1, gap: 2 },
    group: { gap: spacing.sm },
    groupHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginLeft: spacing.xs },
    card: {
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    row: { padding: spacing.lg, gap: spacing.md },
    rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
    rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    messageBox: { gap: spacing.sm },
    note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  });
