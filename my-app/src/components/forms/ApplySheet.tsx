import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { radii, spacing } from '@/constants/theme';
import { useApplyToErrand } from '@/hooks/queries';
import { useAccessStatus, useRequireAccess, useTrialDaysLeft } from '@/hooks/useSubscription';
import { toAppError } from '@/lib/api/errors';
import { canPickDocuments, formatFileSize, pickCv } from '@/lib/documents/picker';
import { useAuthStore } from '@/store/authStore';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import type { PickedDocument } from '@/types/models';
import { formatMoney } from '@/utils/format';

import { Badge } from '../ui/Badge';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Input } from '../ui/Input';
import { Text } from '../ui/Text';

/** What a professional job asks applicants for (patch 013). */
export type ProfessionalRequirements = {
  requiresCv: boolean;
  qualifications: string | null;
  minExperienceYears: number | null;
  requiresVerifiedWorker: boolean;
};

export type ApplySheetProps = {
  visible: boolean;
  onClose: () => void;
  errandId: string;
  errandTitle: string;
  suggestedPrice: number | null;
  currency: string;
  /** Set for professional jobs: the sheet then asks for a CV and qualifications. */
  professional?: ProfessionalRequirements | null;
};

export function ApplySheet({
  visible,
  onClose,
  errandId,
  errandTitle,
  suggestedPrice,
  currency,
  professional,
}: ApplySheetProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const apply = useApplyToErrand();
  const requireAccess = useRequireAccess();
  const { data: access } = useAccessStatus();
  const trialDaysLeft = useTrialDaysLeft();
  const verified = useAuthStore((state) => state.profile?.verification_status === 'verified');

  const [message, setMessage] = useState('');
  const [price, setPrice] = useState(suggestedPrice != null ? String(suggestedPrice) : '');
  const [qualifications, setQualifications] = useState('');
  const [years, setYears] = useState('');
  const [cv, setCv] = useState<PickedDocument | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chooseCv = async () => {
    setPicking(true);
    setError(null);
    try {
      const picked = await pickCv();
      if (picked) setCv(picked);
    } catch (caught) {
      setError(toAppError(caught).message);
    } finally {
      setPicking(false);
    }
  };

  const handleSubmit = async () => {
    // Explained before they write a pitch, not after the insert is rejected.
    if (!requireAccess('apply for errands and jobs')) {
      onClose();
      return;
    }

    const trimmed = message.trim();
    if (trimmed.length < 10) {
      setError('Tell the client why you are a good fit (at least 10 characters).');
      return;
    }

    const parsed = price.trim() ? Number(price.replace(/[^\d.]/g, '')) : null;
    if (parsed != null && (Number.isNaN(parsed) || parsed < 0)) {
      setError('Enter a valid price.');
      return;
    }

    const yearsValue = years.trim() ? Number.parseInt(years.replace(/[^\d]/g, ''), 10) : null;
    if (professional) {
      if (professional.requiresVerifiedWorker && !verified) {
        setError('This job is open to verified workers only. Verify your ID in Settings first.');
        return;
      }
      if (qualifications.trim().length < 3) {
        setError('List your qualifications — certificates, diplomas, licences or training.');
        return;
      }
      if (professional.minExperienceYears != null && (yearsValue ?? 0) < professional.minExperienceYears) {
        setError(
          `This job needs at least ${professional.minExperienceYears} year${professional.minExperienceYears === 1 ? '' : 's'} of experience.`,
        );
        return;
      }
      if (professional.requiresCv && !cv) {
        setError('This job asks for your CV. Attach it to apply.');
        return;
      }
    }

    setError(null);
    try {
      await apply.mutateAsync({
        errandId,
        message: trimmed,
        proposedPrice: parsed,
        ...(professional ? { qualifications: qualifications.trim(), yearsExperience: yearsValue, cv } : {}),
      });
    } catch {
      return; // The mutation already showed what went wrong.
    }
    setMessage('');
    setQualifications('');
    setYears('');
    setCv(null);
    onClose();
  };

  const passLabel = !access
    ? null
    : access.in_trial && trialDaysLeft != null
      ? `Free trial · ${trialDaysLeft} day${trialDaysLeft === 1 ? '' : 's'} of applying left`
      : access.has_access
        ? 'Job Seeker Pass active'
        : null;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={professional ? 'Apply for this job' : 'Apply for this errand'}
      height={professional ? 0.92 : 0.75}
    >
      <Text variant="caption" tone="secondary">
        {errandTitle}
      </Text>
      {passLabel ? <Badge label={passLabel} tone="accent" icon="briefcase-outline" /> : null}

      {professional ? (
        <View style={styles.requirements}>
          <Text variant="captionStrong">What this job asks for</Text>
          {professional.qualifications ? (
            <Requirement icon="school-outline" text={professional.qualifications} />
          ) : null}
          {professional.minExperienceYears != null ? (
            <Requirement
              icon="time-outline"
              text={`At least ${professional.minExperienceYears} year${professional.minExperienceYears === 1 ? '' : 's'} of experience`}
            />
          ) : null}
          {professional.requiresCv ? <Requirement icon="document-text-outline" text="A CV (PDF or Word)" /> : null}
          {professional.requiresVerifiedWorker ? (
            <Requirement icon="shield-checkmark-outline" text="A verified ID" done={verified} />
          ) : null}
        </View>
      ) : null}

      <Input
        label={professional ? 'Cover message' : 'Your message'}
        value={message}
        onChangeText={setMessage}
        placeholder={
          professional
            ? 'Why you are right for this job: similar work you have done, and when you can start.'
            : 'Explain how you would do this, and when you are free.'
        }
        multiline
        maxLength={1000}
        hint={`${message.length}/1000`}
      />

      {professional ? (
        <>
          <Input
            label="Your qualifications"
            value={qualifications}
            onChangeText={setQualifications}
            placeholder="e.g. Diploma in Electrical Engineering (NORTEC), ERB licence, 2020"
            multiline
            maxLength={1500}
            hint="Certificates, diplomas, licences and training."
          />
          <Input
            label="Years of experience"
            value={years}
            onChangeText={setYears}
            placeholder="0"
            keyboardType="number-pad"
            icon="time-outline"
          />

          <View style={styles.cvBlock}>
            <Text variant="captionStrong" tone="secondary">
              CV {professional.requiresCv ? '(required)' : '(optional)'}
            </Text>
            {cv ? (
              <View style={styles.cvFile}>
                <View style={styles.cvIcon}>
                  <Icon name="document-text" size={20} color={colors.accent} />
                </View>
                <View style={styles.flex}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {cv.name}
                  </Text>
                  <Text variant="micro" tone="muted">
                    {formatFileSize(cv.size) || 'Ready to send'} · only the poster can open it
                  </Text>
                </View>
                <Pressable onPress={() => setCv(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Remove CV">
                  <Icon name="close-circle" size={20} color={colors.textMuted} />
                </Pressable>
              </View>
            ) : (
              <Button
                label={canPickDocuments() ? 'Attach your CV' : 'Update the app to attach a CV'}
                variant="secondary"
                icon="attach-outline"
                loading={picking}
                disabled={!canPickDocuments()}
                onPress={() => void chooseCv()}
              />
            )}
          </View>
        </>
      ) : null}

      <Input
        label="Your price"
        value={price}
        onChangeText={setPrice}
        placeholder={suggestedPrice != null ? String(suggestedPrice) : 'Your quote'}
        keyboardType="numeric"
        prefix="K"
        hint={
          suggestedPrice != null
            ? `Client's budget is ${formatMoney(suggestedPrice, currency)}. Leave as is to accept it.`
            : 'The client did not set a fixed budget.'
        }
      />

      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}

      <View style={styles.actions}>
        <Button label="Cancel" variant="secondary" onPress={onClose} style={styles.flex} />
        <Button
          label="Send application"
          icon={professional && cv ? 'paper-plane-outline' : undefined}
          onPress={() => void handleSubmit()}
          loading={apply.isPending}
          style={styles.flex}
        />
      </View>
    </BottomSheet>
  );
}

function Requirement({ icon, text, done }: { icon: Parameters<typeof Icon>[0]['name']; text: string; done?: boolean }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.requirement}>
      <Icon name={done ? 'checkmark-circle' : icon} size={16} color={done ? colors.success : colors.accent} />
      <Text variant="caption" style={styles.flex}>
        {text}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    actions: { flexDirection: 'row', gap: spacing.md, paddingTop: spacing.sm },
    flex: { flex: 1, minWidth: 0 },
    requirements: {
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radii.md,
      backgroundColor: colors.limeSoft,
    },
    requirement: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    cvBlock: { gap: spacing.sm },
    cvFile: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cvIcon: {
      width: 40,
      height: 40,
      borderRadius: radii.sm,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeSoft,
    },
  });
