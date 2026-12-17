import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear, PressableScale } from '@/components/motion';
import { Badge, EmptyState, ErrorState, Icon, ListSkeleton, SegmentedControl, Text } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useGoBack } from '@/hooks/useGoBack';
import { useMyListings, useMyOrders } from '@/hooks/useMarketplace';
import { ORDER_STATUS_LABEL, ORDER_STATUS_TONE, type Order } from '@/lib/api/marketplace';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { formatMoney, formatRelativeTime } from '@/utils/format';

type Tab = 'buying' | 'selling' | 'listings';

const LIVE = new Set(['pending', 'confirmed', 'ready', 'shipped']);

/** Everything the member has bought, sold and listed. Each order opens its live tracker. */
export default function MarketOrdersScreen() {
  const router = useRouter();
  const goBack = useGoBack('/market');
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  const [tab, setTab] = useState<Tab>('buying');
  const buying = useMyOrders('buying');
  const selling = useMyOrders('selling');
  const listings = useMyListings();
  const query = tab === 'buying' ? buying : tab === 'selling' ? selling : listings;

  const orders = ((tab === 'buying' ? buying.data : selling.data) ?? []) as Order[];
  const live = orders.filter((order) => LIVE.has(order.status));
  const past = orders.filter((order) => !LIVE.has(order.status));

  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing.sm }]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
          <Icon name="chevron-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text variant="heading">My orders</Text>
      </View>

      <View style={styles.filter}>
        <SegmentedControl<Tab>
          value={tab}
          onChange={setTab}
          segments={[
            { value: 'buying', label: 'Buying', badge: buying.data?.filter((o) => LIVE.has(o.status)).length || undefined },
            { value: 'selling', label: 'Selling', badge: selling.data?.filter((o) => o.status === 'pending').length || undefined },
            { value: 'listings', label: 'Listings' },
          ]}
        />
      </View>

      {query.isPending ? (
        <View style={styles.padded}>
          <ListSkeleton count={3} />
        </View>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.huge }]}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={colors.lime} />}
        >
          {tab === 'listings' ? (
            (listings.data ?? []).length === 0 ? (
              <EmptyState
                icon="pricetags-outline"
                title="Nothing listed"
                message="Quick sell something and it appears here."
                actionLabel="Quick sell"
                onAction={() => router.push('/market/new?quick=1' as never)}
              />
            ) : (
              (listings.data ?? []).map((item, index) => {
                const cover = [...((item as unknown as { images?: { public_url: string; position: number }[] }).images ?? [])].sort(
                  (a, b) => a.position - b.position,
                )[0]?.public_url;
                const quick = (item as unknown as { listing_type?: string }).listing_type === 'quick_sale';
                return (
                  <Appear key={item.id} index={index}>
                    <PressableScale onPress={() => router.push(`/market/${item.id}`)} style={styles.row} accessibilityRole="button">
                      <Thumb uri={cover} />
                      <View style={styles.flex}>
                        <Text variant="bodyStrong" numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text variant="micro" tone="muted">
                          {item.quantity} left · {item.views_count} views · {formatRelativeTime(item.created_at)}
                        </Text>
                        <View style={styles.badges}>
                          {quick ? <Badge label="Quick sale" tone="warning" icon="flash" /> : null}
                          <Badge label={item.status} tone={item.status === 'active' ? 'success' : 'neutral'} />
                        </View>
                      </View>
                      <Text variant="bodyStrong" tone="accent">
                        {formatMoney(item.price, item.currency)}
                      </Text>
                    </PressableScale>
                  </Appear>
                );
              })
            )
          ) : orders.length === 0 ? (
            <EmptyState
              icon="receipt-outline"
              title={tab === 'buying' ? 'Nothing bought yet' : 'No sales yet'}
              message={tab === 'buying' ? 'Orders you place appear here, with live tracking.' : 'Orders from customers appear here.'}
              actionLabel="Browse Smart Market"
              onAction={() => router.push('/market')}
            />
          ) : (
            <>
              {live.length > 0 ? <SectionLabel text="In progress" /> : null}
              {live.map((order, index) => (
                <OrderRow key={order.id} order={order} index={index} onPress={() => router.push(`/market/orders/${order.id}` as never)} />
              ))}
              {past.length > 0 ? <SectionLabel text="Past orders" /> : null}
              {past.map((order, index) => (
                <OrderRow key={order.id} order={order} index={live.length + index} onPress={() => router.push(`/market/orders/${order.id}` as never)} />
              ))}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function OrderRow({ order, index, onPress }: { order: Order; index: number; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const pickup = order.fulfilment === 'pickup';
  const tracking = order.status === 'shipped' && !pickup;

  return (
    <Appear index={index}>
      <PressableScale onPress={onPress} style={[styles.row, tracking && styles.rowLive]} accessibilityRole="button">
        <Thumb uri={order.product?.cover} />
        <View style={styles.flex}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {order.product?.title ?? 'Listing removed'}
          </Text>
          <View style={styles.meta}>
            <Icon name={pickup ? 'bag-handle-outline' : 'bicycle-outline'} size={12} color={colors.textMuted} />
            <Text variant="micro" tone="muted">
              {pickup ? 'Pickup' : 'Delivery'} · ×{order.quantity} · {formatRelativeTime(order.created_at)}
            </Text>
          </View>
          <View style={styles.badges}>
            <Badge label={ORDER_STATUS_LABEL[order.status]} tone={ORDER_STATUS_TONE[order.status]} />
            {tracking ? <Badge label="Track live" tone="info" icon="radio-outline" /> : null}
          </View>
        </View>
        <View style={styles.right}>
          <Text variant="bodyStrong" tone="accent">
            {formatMoney(Number(order.total), order.currency)}
          </Text>
          <Icon name="chevron-forward" size={16} color={colors.textMuted} />
        </View>
      </PressableScale>
    </Appear>
  );
}

function Thumb({ uri }: { uri?: string | null }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.thumb}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Icon name="cube-outline" size={20} color={colors.textMuted} />}
    </View>
  );
}

function SectionLabel({ text }: { text: string }) {
  return (
    <Text variant="micro" tone="muted" style={{ marginTop: spacing.sm }}>
      {text.toUpperCase()}
    </Text>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: layout.screenPadding, paddingBottom: spacing.lg },
    filter: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.lg },
    padded: { paddingHorizontal: layout.screenPadding },
    content: { paddingHorizontal: layout.screenPadding, gap: spacing.md, width: '100%', maxWidth: 760, alignSelf: 'center' },
    flex: { flex: 1, gap: 3 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    rowLive: { borderColor: colors.info },
    thumb: {
      width: 56,
      height: 56,
      borderRadius: radii.md,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
    },
    meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    right: { alignItems: 'flex-end', gap: spacing.sm },
  });
