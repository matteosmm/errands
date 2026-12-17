import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { spacing } from '@/constants/theme';
import { feedDefaults, workerDefaults } from '@/hooks/queries';
import type { AvailabilityStatus, ErrandFilters, WorkerFilters } from '@/types/models';

import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Chip, ChipGroup } from '../ui/Chip';
import { Input } from '../ui/Input';
import { Text } from '../ui/Text';

const RADIUS_OPTIONS = [5, 10, 25, 50, 100];
const RATING_OPTIONS = [3, 4, 4.5];
const AVAILABILITY_OPTIONS: { value: AvailabilityStatus; label: string }[] = [
  { value: 'available', label: 'Available now' },
  { value: 'busy', label: 'Busy' },
];

export type FiltersSheetProps = {
  visible: boolean;
  onClose: () => void;
  mode: 'errands' | 'workers';
  errandFilters: ErrandFilters;
  workerFilters: WorkerFilters;
  onApplyErrands: (filters: ErrandFilters) => void;
  onApplyWorkers: (filters: WorkerFilters) => void;
};

/**
 * Edits happen on a local draft so closing the sheet without pressing Apply
 * leaves the list untouched.
 */
export function FiltersSheet({
  visible,
  onClose,
  mode,
  errandFilters,
  workerFilters,
  onApplyErrands,
  onApplyWorkers,
}: FiltersSheetProps) {
  const [errandDraft, setErrandDraft] = useState(errandFilters);
  const [workerDraft, setWorkerDraft] = useState(workerFilters);

  useEffect(() => {
    if (!visible) return;
    setErrandDraft(errandFilters);
    setWorkerDraft(workerFilters);
  }, [visible, errandFilters, workerFilters]);

  const apply = () => {
    if (mode === 'errands') onApplyErrands(errandDraft);
    else onApplyWorkers(workerDraft);
    onClose();
  };

  const reset = () => {
    if (mode === 'errands') setErrandDraft({ ...feedDefaults });
    else setWorkerDraft({ ...workerDefaults });
  };

  const radius = mode === 'errands' ? errandDraft.radiusKm : workerDraft.radiusKm;
  const setRadius = (value: number) => {
    if (mode === 'errands') setErrandDraft((draft) => ({ ...draft, radiusKm: value }));
    else setWorkerDraft((draft) => ({ ...draft, radiusKm: value }));
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Filters" height={0.8}>
      <View style={styles.group}>
        <Text variant="captionStrong" tone="secondary">
          Distance
        </Text>
        <ChipGroup scroll={false}>
          {RADIUS_OPTIONS.map((option) => (
            <Chip
              key={option}
              label={`${option} km`}
              selected={radius === option}
              onPress={() => setRadius(option)}
            />
          ))}
        </ChipGroup>
      </View>

      {mode === 'errands' ? (
        <View style={styles.group}>
          <Text variant="captionStrong" tone="secondary">
            Budget (ZMW)
          </Text>
          <View style={styles.row}>
            <Input
              containerStyle={styles.flex}
              placeholder="Min"
              keyboardType="numeric"
              prefix="K"
              value={errandDraft.minBudget?.toString() ?? ''}
              onChangeText={(value) =>
                setErrandDraft((draft) => ({
                  ...draft,
                  minBudget: value.trim() ? Number(value.replace(/[^\d.]/g, '')) : null,
                }))
              }
            />
            <Input
              containerStyle={styles.flex}
              placeholder="Max"
              keyboardType="numeric"
              prefix="K"
              value={errandDraft.maxBudget?.toString() ?? ''}
              onChangeText={(value) =>
                setErrandDraft((draft) => ({
                  ...draft,
                  maxBudget: value.trim() ? Number(value.replace(/[^\d.]/g, '')) : null,
                }))
              }
            />
          </View>
        </View>
      ) : (
        <>
          <View style={styles.group}>
            <Text variant="captionStrong" tone="secondary">
              Minimum rating
            </Text>
            <ChipGroup scroll={false}>
              {RATING_OPTIONS.map((option) => (
                <Chip
                  key={option}
                  label={`${option}+ stars`}
                  selected={workerDraft.minRating === option}
                  onPress={() =>
                    setWorkerDraft((draft) => ({
                      ...draft,
                      minRating: draft.minRating === option ? null : option,
                    }))
                  }
                />
              ))}
            </ChipGroup>
          </View>

          <View style={styles.group}>
            <Text variant="captionStrong" tone="secondary">
              Availability
            </Text>
            <ChipGroup scroll={false}>
              {AVAILABILITY_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  selected={workerDraft.availability === option.value}
                  onPress={() =>
                    setWorkerDraft((draft) => ({
                      ...draft,
                      availability: draft.availability === option.value ? null : option.value,
                    }))
                  }
                />
              ))}
              <Chip
                label="Verified only"
                icon="shield-checkmark-outline"
                selected={workerDraft.verifiedOnly}
                onPress={() =>
                  setWorkerDraft((draft) => ({ ...draft, verifiedOnly: !draft.verifiedOnly }))
                }
              />
            </ChipGroup>
          </View>
        </>
      )}

      <View style={styles.actions}>
        <Button label="Reset" variant="secondary" onPress={reset} style={styles.flex} />
        <Button label="Apply" onPress={apply} style={styles.flex} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', gap: spacing.md, paddingTop: spacing.sm },
});
