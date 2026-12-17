import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { AdminScaffold } from '@/components/admin/AdminScaffold';
import { VehicleIcon } from '@/components/delivery/DeliveryOptions';
import { Appear } from '@/components/motion';
import { Button, Chip, ChipGroup, EmptyState, ErrorState, Icon, Input, ListSkeleton, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import {
  useDeleteDeliveryTown,
  useDeliverySettings,
  useDeliveryTowns,
  useDeliveryVehicles,
  useUpdateDeliverySettings,
  useUpdateDeliveryVehicle,
  useUpsertDeliveryTown,
} from '@/hooks/useDelivery';
import { SERVICE_META } from '@/lib/api/delivery';
import { perKmRates, priceDelivery } from '@/lib/delivery/formula';
import { useUIStore } from '@/store/uiStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { DeliveryService, DeliverySettingsRow, DeliveryTownRow, DeliveryVehicleRateRow } from '@/types/database';
import { confirmAction } from '@/utils/confirm';
import { formatMoney } from '@/utils/format';

type Form = Record<string, string>;

const num = (value: string) => Number(value.replace(',', '.'));
const isNum = (value: string) => value.trim() !== '' && Number.isFinite(num(value));
const percent = (fraction: number) => String(Math.round(fraction * 1000) / 10);

const SETTINGS_FIELDS: { key: keyof DeliverySettingsRow; label: string; unit: 'K' | '%' | '×' | 'min'; hint?: string }[] = [
  { key: 'booking_fee', label: 'Booking fee', unit: 'K', hint: 'Added to every delivery' },
  { key: 'commission_rate', label: 'Commission', unit: '%', hint: 'Platform share of the trip fare' },
  { key: 'busy_cap', label: 'Busy cap', unit: '×', hint: 'Prices never go above this' },
  { key: 'peak_factor', label: 'Rush-hour factor', unit: '×', hint: 'Weekdays 06:30–08:30, 16:30–18:30' },
  { key: 'pamodzi_discount', label: 'Pamodzi saving', unit: '%' },
  { key: 'scheduled_discount', label: '“Within 3 h” saving', unit: '%' },
  { key: 'extra_stop_fee', label: 'Extra stop', unit: 'K' },
  { key: 'free_wait_minutes', label: 'Free waiting', unit: 'min' },
  { key: 'quote_ttl_minutes', label: 'Price held for', unit: 'min' },
];

const VEHICLE_FIELDS: { key: keyof DeliveryVehicleRateRow; label: string; fuelOnly?: boolean }[] = [
  { key: 'base_fare', label: 'Base fare (K)' },
  { key: 'minimum_fare', label: 'Minimum fare (K)' },
  { key: 'per_minute', label: 'Per minute (K)' },
  { key: 'wait_per_minute', label: 'Waiting per minute (K)' },
  { key: 'allowance_short', label: 'Allowance, first 5 km (K/km)' },
  { key: 'allowance_mid', label: 'Allowance, 5–15 km (K/km)' },
  { key: 'allowance_long', label: 'Allowance, beyond 15 km (K/km)' },
  { key: 'km_per_litre', label: 'Km per litre', fuelOnly: true },
  { key: 'max_km', label: 'Longest trip (km, blank = any)' },
];

/**
 * The delivery rate card. Changes apply to the next price anyone asks for;
 * prices already shown to customers stay as quoted until they expire.
 */
export default function AdminDeliveryPricingScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const settingsQuery = useDeliverySettings();
  const vehiclesQuery = useDeliveryVehicles();
  const townsQuery = useDeliveryTowns();
  const settings = settingsQuery.data;
  const vehicles = vehiclesQuery.data ?? [];

  const [fuel, setFuel] = useState<Form>({ petrol_price: '', diesel_price: '' });
  const [fees, setFees] = useState<Form>({});
  const [vehicleForms, setVehicleForms] = useState<Record<string, Form>>({});

  useEffect(() => {
    if (!settings) return;
    setFuel({ petrol_price: String(settings.petrol_price), diesel_price: String(settings.diesel_price) });
    const next: Form = {};
    for (const field of SETTINGS_FIELDS) {
      const value = Number(settings[field.key]);
      next[field.key] = field.unit === '%' ? percent(value) : String(value);
    }
    setFees(next);
  }, [settings]);

  useEffect(() => {
    const next: Record<string, Form> = {};
    for (const vehicle of vehiclesQuery.data ?? []) {
      const form: Form = {};
      for (const field of VEHICLE_FIELDS) {
        const value = vehicle[field.key];
        form[field.key] = value == null ? '' : String(value);
      }
      next[vehicle.vehicle] = form;
    }
    setVehicleForms(next);
  }, [vehiclesQuery.data]);

  /** The rate card as it would be with the unsaved edits — for the preview. */
  const draftSettings = useMemo(() => {
    if (!settings) return null;
    const read = (key: keyof DeliverySettingsRow, unit: string) => {
      const raw = fees[key];
      if (raw == null || !isNum(raw)) return Number(settings[key]);
      return unit === '%' ? num(raw) / 100 : num(raw);
    };
    const draft: DeliverySettingsRow = { ...settings };
    for (const field of SETTINGS_FIELDS) (draft as Record<string, unknown>)[field.key] = read(field.key, field.unit);
    if (isNum(fuel.petrol_price)) draft.petrol_price = num(fuel.petrol_price);
    if (isNum(fuel.diesel_price)) draft.diesel_price = num(fuel.diesel_price);
    return draft;
  }, [settings, fees, fuel]);

  const draftVehicles = useMemo(
    () =>
      vehicles.map((vehicle) => {
        const form = vehicleForms[vehicle.vehicle] ?? {};
        const draft = { ...vehicle };
        for (const field of VEHICLE_FIELDS) {
          const raw = form[field.key];
          if (raw != null && isNum(raw)) (draft as Record<string, unknown>)[field.key] = num(raw);
        }
        return draft;
      }),
    [vehicles, vehicleForms],
  );

  const loading = settingsQuery.isPending || vehiclesQuery.isPending;
  const error = settingsQuery.error ?? vehiclesQuery.error;

  return (
    <AdminScaffold title="Delivery pricing" subtitle="Fuel, rates, towns and rush hours" adminOnly>
      {loading ? (
        <View style={styles.padded}>
          <ListSkeleton count={4} />
        </View>
      ) : error ? (
        <ErrorState error={error} onRetry={() => void settingsQuery.refetch()} />
      ) : !settings || !draftSettings ? (
        <EmptyState
          icon="construct-outline"
          title="Not set up yet"
          message="Run supabase/patches/010_delivery_pricing.sql in the Supabase SQL editor to turn on delivery pricing."
        />
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={settingsQuery.isRefetching || vehiclesQuery.isRefetching}
              onRefresh={() => {
                void settingsQuery.refetch();
                void vehiclesQuery.refetch();
                void townsQuery.refetch();
              }}
              tintColor={colors.lime}
            />
          }
        >
          <FormulaCard />
          <FuelSection settings={settings} fuel={fuel} setFuel={setFuel} />
          <FeesSection fees={fees} setFees={setFees} />
          {draftVehicles.map((vehicle, index) => (
            <VehicleSection
              key={vehicle.vehicle}
              index={index}
              vehicle={vehicles.find((entry) => entry.vehicle === vehicle.vehicle)!}
              draft={vehicle}
              settings={draftSettings}
              form={vehicleForms[vehicle.vehicle] ?? {}}
              setForm={(form) => setVehicleForms((current) => ({ ...current, [vehicle.vehicle]: form }))}
            />
          ))}
          <TownsSection towns={townsQuery.data ?? []} defaultFactor={settings.default_town_factor} />
          <PreviewSection settings={draftSettings} vehicles={draftVehicles} />
        </ScrollView>
      )}
    </AdminScaffold>
  );
}

/* -------------------------------------------------------------------------- */
/* Sections                                                                    */
/* -------------------------------------------------------------------------- */

function FormulaCard() {
  const styles = useThemedStyles(createStyles);
  return (
    <Appear>
      <View style={[styles.section, styles.formula]}>
        <Text variant="captionStrong">The formula</Text>
        <Text variant="caption" tone="secondary">
          Trip fare = base + distance + time{'\n'}× town × busy (capped) × saver discount{'\n'}= at least the minimum,
          rounded to K1{'\n'}Total = trip fare + extra stops + booking fee
        </Text>
        <Text variant="micro" tone="muted">
          Per-km rate = pump price ÷ km per litre + allowance, in three distance bands so long trips cost less per km.
        </Text>
      </View>
    </Appear>
  );
}

function FuelSection({
  settings,
  fuel,
  setFuel,
}: {
  settings: DeliverySettingsRow;
  fuel: Form;
  setFuel: (form: Form) => void;
}) {
  const styles = useThemedStyles(createStyles);
  const save = useUpdateDeliverySettings();
  const showToast = useUIStore((state) => state.showToast);
  const month = new Date(settings.fuel_price_month).toLocaleDateString('en-ZM', { month: 'long', year: 'numeric' });

  const submit = () => {
    if (!isNum(fuel.petrol_price) || !isNum(fuel.diesel_price) || num(fuel.petrol_price) <= 0 || num(fuel.diesel_price) <= 0) {
      return showToast('Enter both pump prices.', 'error');
    }
    save.mutate({ petrol_price: num(fuel.petrol_price), diesel_price: num(fuel.diesel_price) });
  };

  return (
    <Section icon="water-outline" title="Fuel prices (ERB)" hint={`Set for ${month}. Enter the new pump prices each month.`} index={1}>
      <View style={styles.grid}>
        <Field label="Petrol (K/litre)" value={fuel.petrol_price} onChange={(value) => setFuel({ ...fuel, petrol_price: value })} />
        <Field label="Diesel (K/litre)" value={fuel.diesel_price} onChange={(value) => setFuel({ ...fuel, diesel_price: value })} />
      </View>
      <Button label="Save fuel prices" size="sm" icon="checkmark" loading={save.isPending} onPress={submit} />
    </Section>
  );
}

function FeesSection({ fees, setFees }: { fees: Form; setFees: (form: Form) => void }) {
  const styles = useThemedStyles(createStyles);
  const save = useUpdateDeliverySettings();
  const showToast = useUIStore((state) => state.showToast);

  const submit = () => {
    const patch: Record<string, number> = {};
    for (const field of SETTINGS_FIELDS) {
      const raw = fees[field.key];
      if (raw == null || !isNum(raw)) return showToast(`Check “${field.label}”.`, 'error');
      patch[field.key] = field.unit === '%' ? num(raw) / 100 : field.unit === 'min' ? Math.round(num(raw)) : num(raw);
    }
    if (patch.busy_cap < 1 || patch.busy_cap > 2) return showToast('The busy cap must be between ×1 and ×2.', 'error');
    if (patch.peak_factor > patch.busy_cap) return showToast('The rush-hour factor cannot exceed the busy cap.', 'error');
    save.mutate(patch as Partial<DeliverySettingsRow>);
  };

  return (
    <Section icon="options-outline" title="Fees and limits" index={2}>
      <View style={styles.grid}>
        {SETTINGS_FIELDS.map((field) => (
          <Field
            key={field.key}
            label={`${field.label} (${field.unit})`}
            hint={field.hint}
            value={fees[field.key] ?? ''}
            onChange={(value) => setFees({ ...fees, [field.key]: value })}
          />
        ))}
      </View>
      <Button label="Save fees and limits" size="sm" icon="checkmark" loading={save.isPending} onPress={submit} />
    </Section>
  );
}

function VehicleSection({
  vehicle,
  draft,
  settings,
  form,
  setForm,
  index,
}: {
  vehicle: DeliveryVehicleRateRow;
  draft: DeliveryVehicleRateRow;
  settings: DeliverySettingsRow;
  form: Form;
  setForm: (form: Form) => void;
  index: number;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const save = useUpdateDeliveryVehicle();
  const showToast = useUIStore((state) => state.showToast);
  const rates = perKmRates(draft, settings);

  const submit = () => {
    const patch: Record<string, number | null> = {};
    for (const field of VEHICLE_FIELDS) {
      if (field.fuelOnly && vehicle.fuel === 'none') continue;
      const raw = (form[field.key] ?? '').trim();
      if (field.key === 'max_km' && raw === '') {
        patch.max_km = null;
        continue;
      }
      if (!isNum(raw) || num(raw) < 0) return showToast(`Check “${field.label}”.`, 'error');
      patch[field.key] = num(raw);
    }
    save.mutate({ vehicle: vehicle.vehicle, patch: patch as Partial<DeliveryVehicleRateRow> });
  };

  return (
    <Appear index={3 + index}>
      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <View style={styles.vehicleIcon}>
            <VehicleIcon vehicle={vehicle.vehicle} size={20} />
          </View>
          <View style={styles.flex}>
            <Text variant="subheading">{vehicle.label}</Text>
            <Text variant="caption" tone="secondary">
              Per km now: {formatMoney(rates.short)} / {formatMoney(rates.mid)} / {formatMoney(rates.long)}
              {vehicle.fuel !== 'none' ? ` · ${vehicle.fuel}` : ' · no fuel'}
            </Text>
          </View>
          <Switch
            value={vehicle.is_active}
            onValueChange={(value) => save.mutate({ vehicle: vehicle.vehicle, patch: { is_active: value } })}
            trackColor={{ true: colors.lime, false: colors.borderStrong }}
            thumbColor={colors.textPrimary}
            accessibilityLabel={`Offer ${vehicle.label}`}
          />
        </View>
        <View style={styles.grid}>
          {VEHICLE_FIELDS.filter((field) => !(field.fuelOnly && vehicle.fuel === 'none')).map((field) => (
            <Field
              key={field.key}
              label={field.label}
              value={form[field.key] ?? ''}
              onChange={(value) => setForm({ ...form, [field.key]: value })}
            />
          ))}
        </View>
        <Button label={`Save ${vehicle.label.toLowerCase()} rates`} size="sm" variant="secondary" icon="checkmark" loading={save.isPending} onPress={submit} />
      </View>
    </Appear>
  );
}

function TownsSection({ towns, defaultFactor }: { towns: DeliveryTownRow[]; defaultFactor: number }) {
  const styles = useThemedStyles(createStyles);
  const upsert = useUpsertDeliveryTown();
  const remove = useDeleteDeliveryTown();
  const showToast = useUIStore((state) => state.showToast);
  const [edits, setEdits] = useState<Record<string, { factor: string; busy: string }>>({});
  const [newTown, setNewTown] = useState({ name: '', factor: '0.90' });

  const valueFor = (town: DeliveryTownRow) =>
    edits[town.town] ?? { factor: String(town.factor), busy: town.busy_override == null ? '' : String(town.busy_override) };

  const saveTown = (town: string, factorRaw: string, busyRaw: string) => {
    if (!isNum(factorRaw) || num(factorRaw) < 0.5 || num(factorRaw) > 1.5) {
      return showToast('Town level must be between 0.5 and 1.5.', 'error');
    }
    if (busyRaw.trim() !== '' && (!isNum(busyRaw) || num(busyRaw) < 1 || num(busyRaw) > 2)) {
      return showToast('Busy override must be between 1 and 2, or blank for automatic.', 'error');
    }
    upsert.mutate({ town, factor: num(factorRaw), busyOverride: busyRaw.trim() === '' ? null : num(busyRaw) });
  };

  return (
    <Section
      icon="business-outline"
      title="Towns"
      hint={`Price level by town (×). Busy override (1–2) replaces rush-hour pricing — blank is automatic. Towns not listed use ×${defaultFactor}.`}
      index={8}
    >
      {towns.map((town) => {
        const value = valueFor(town);
        return (
          <View key={town.town} style={styles.townRow}>
            <Text variant="bodyStrong" style={styles.townName}>{town.label}</Text>
            <View style={styles.townField}>
              <Field label="Level ×" value={value.factor} onChange={(factor) => setEdits({ ...edits, [town.town]: { ...value, factor } })} />
            </View>
            <View style={styles.townField}>
              <Field label="Busy ×" value={value.busy} onChange={(busy) => setEdits({ ...edits, [town.town]: { ...value, busy } })} />
            </View>
            <View style={styles.townActions}>
              <Button label="Save" size="sm" variant="secondary" fullWidth={false} onPress={() => saveTown(town.label, value.factor, value.busy)} />
              <Button
                label="Remove"
                size="sm"
                variant="ghost"
                fullWidth={false}
                onPress={async () => {
                  const ok = await confirmAction({
                    title: `Remove ${town.label}?`,
                    message: `Deliveries there will use the default level (×${defaultFactor}).`,
                    confirmLabel: 'Remove',
                    destructive: true,
                  });
                  if (ok) remove.mutate(town.town);
                }}
              />
            </View>
          </View>
        );
      })}
      <View style={styles.townRow}>
        <View style={styles.townName}>
          <Field label="New town" value={newTown.name} onChange={(name) => setNewTown({ ...newTown, name })} keyboardType="default" />
        </View>
        <View style={styles.townField}>
          <Field label="Level ×" value={newTown.factor} onChange={(factor) => setNewTown({ ...newTown, factor })} />
        </View>
        <Button
          label="Add"
          size="sm"
          icon="add"
          fullWidth={false}
          onPress={() => {
            if (newTown.name.trim().length < 2) return showToast('Enter the town name.', 'error');
            saveTown(newTown.name.trim(), newTown.factor, '');
            setNewTown({ name: '', factor: '0.90' });
          }}
        />
      </View>
    </Section>
  );
}

function PreviewSection({ settings, vehicles }: { settings: DeliverySettingsRow; vehicles: DeliveryVehicleRateRow[] }) {
  const styles = useThemedStyles(createStyles);
  const [distance, setDistance] = useState('7');
  const [minutes, setMinutes] = useState('20');
  const [service, setService] = useState<DeliveryService>('standard');
  const [busy, setBusy] = useState(false);

  const km = isNum(distance) ? Math.max(num(distance), 0.3) : 0;
  const mins = isNum(minutes) ? Math.max(num(minutes), 0) : 0;

  return (
    <Section icon="calculator-outline" title="Preview" hint="Uses the values above, saved or not. Lusaka level (×1)." index={9}>
      <View style={styles.grid}>
        <Field label="Distance (km)" value={distance} onChange={setDistance} />
        <Field label="Time (min)" value={minutes} onChange={setMinutes} />
      </View>
      <ChipGroup scroll={false}>
        {(['standard', 'pamodzi', 'scheduled'] as DeliveryService[]).map((value) => (
          <Chip key={value} label={SERVICE_META[value].label} selected={service === value} onPress={() => setService(value)} />
        ))}
        <Chip label="Rush hour" icon="time-outline" selected={busy} onPress={() => setBusy((current) => !current)} />
      </ChipGroup>
      <View style={styles.previewTable}>
        {vehicles
          .filter((vehicle) => vehicle.is_active)
          .map((vehicle) => {
            const tooFar = vehicle.max_km != null && km > vehicle.max_km;
            const result = priceDelivery(vehicle, settings, {
              distanceKm: km,
              minutes: vehicle.vehicle === 'bicycle' ? (km / vehicle.speed_kmh) * 60 : mins,
              service,
              busyFactor: busy ? settings.peak_factor : 1,
            });
            return (
              <View key={vehicle.vehicle} style={styles.previewRow}>
                <VehicleIcon vehicle={vehicle.vehicle} size={18} />
                <Text variant="bodyStrong" style={styles.flex}>{vehicle.label}</Text>
                {tooFar ? (
                  <Text variant="caption" tone="muted">Too far</Text>
                ) : (
                  <>
                    <Text variant="caption" tone="secondary">Rider {formatMoney(result.riderEarnings)}</Text>
                    <Text variant="subheading">{formatMoney(result.total)}</Text>
                  </>
                )}
              </View>
            );
          })}
      </View>
    </Section>
  );
}

/* -------------------------------------------------------------------------- */
/* Pieces                                                                      */
/* -------------------------------------------------------------------------- */

function Section({
  icon,
  title,
  hint,
  index,
  children,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  index: number;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <Appear index={index}>
      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <Icon name={icon} size={18} color={colors.accent} />
          <View style={styles.flex}>
            <Text variant="subheading">{title}</Text>
            {hint ? <Text variant="caption" tone="secondary">{hint}</Text> : null}
          </View>
        </View>
        {children}
      </View>
    </Appear>
  );
}

function Field({
  label,
  value,
  onChange,
  hint,
  keyboardType = 'decimal-pad',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  keyboardType?: 'decimal-pad' | 'default';
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.field}>
      <Input label={label} value={value} onChangeText={onChange} keyboardType={keyboardType} hint={hint} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    padded: { padding: layout.screenPadding },
    content: {
      width: '100%',
      maxWidth: 820,
      alignSelf: 'center',
      padding: layout.screenPadding,
      paddingBottom: spacing.huge * 2,
      gap: spacing.lg,
    },
    flex: { flex: 1, minWidth: 0 },
    section: {
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    formula: { backgroundColor: colors.limeSoft, borderColor: colors.lime },
    sectionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    vehicleIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
    },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    field: { flexGrow: 1, flexBasis: 150 },
    townRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: spacing.sm },
    townName: { flexGrow: 1, flexBasis: 120, paddingBottom: spacing.sm },
    townField: { flexBasis: 90, flexGrow: 0 },
    townActions: { flexDirection: 'row', gap: spacing.xs },
    previewTable: { gap: spacing.sm },
    previewRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
  });
