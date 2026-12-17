import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProfileCompleteness } from '@/components/account/ProfileCompleteness';
import { Appear, PressableScale } from '@/components/motion';
import { Avatar, Badge, Button, Card, Icon, Input, Text, type IconName } from '@/components/ui';
import { layout, radii, spacing } from '@/constants/theme';
import { useImagePicker } from '@/hooks/useImagePicker';
import { authApi } from '@/lib/api/auth';
import { profilesApi } from '@/lib/api/profiles';
import { useAuthStore } from '@/store/authStore';
import { useLocationStore } from '@/store/locationStore';
import { useUIStore } from '@/store/uiStore';
import { confirmAction } from '@/utils/confirm';
import { isValidZambianPhone, normalizePhone } from '@/utils/format';
import { useGoBack } from '@/hooks/useGoBack';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';

type Panel = 'password' | 'email' | null;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Rough strength: length and variety. Enough to steer, not to lecture. */
function passwordStrength(password: string): { score: 0 | 1 | 2 | 3; label: string } {
  if (password.length < 8) return { score: 0, label: 'Too short' };
  let variety = 0;
  if (/[a-z]/.test(password)) variety += 1;
  if (/[A-Z]/.test(password)) variety += 1;
  if (/\d/.test(password)) variety += 1;
  if (/[^A-Za-z0-9]/.test(password)) variety += 1;
  if (password.length >= 12 && variety >= 3) return { score: 3, label: 'Strong' };
  if (variety >= 2) return { score: 2, label: 'Good' };
  return { score: 1, label: 'Weak' };
}

export default function AccountSettingsScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const goBack = useGoBack('/settings');
  const insets = useSafeAreaInsets();
  const { pickFromLibrary, isPicking } = useImagePicker();
  const showToast = useUIStore((state) => state.showToast);
  const showError = useUIStore((state) => state.showError);

  const profile = useAuthStore((state) => state.profile);
  const sessionEmail = useAuthStore((state) => state.session?.user.email ?? null);
  const pendingEmail = useAuthStore((state) => state.session?.user.new_email ?? null);
  const setProfile = useAuthStore((state) => state.setProfile);
  const signOut = useAuthStore((state) => state.signOut);
  const requestPrecise = useLocationStore((state) => state.requestPrecise);

  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [city, setCity] = useState(profile?.city ?? '');
  const [avatarUri, setAvatarUri] = useState<string | null>(profile?.avatar_url ?? null);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [panel, setPanel] = useState<Panel>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [securityBusy, setSecurityBusy] = useState<'password' | 'email' | 'reset' | 'everywhere' | null>(null);

  const email = sessionEmail ?? profile?.email ?? null;
  const strength = passwordStrength(newPassword);

  const handlePickAvatar = async () => {
    const [uri] = await pickFromLibrary({ aspect: [1, 1] });
    if (uri) setAvatarUri(uri);
  };

  const handleSave = async () => {
    const nextErrors: Record<string, string> = {};
    if (fullName.trim().length < 2) nextErrors.fullName = 'Tell us your name.';
    if (phone.trim() && !isValidZambianPhone(phone)) {
      nextErrors.phone = 'Use a Zambian number, e.g. 0977 123 456.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !profile?.id) return;

    setSaving(true);
    try {
      let avatarUrl = profile.avatar_url;
      if (avatarUri && avatarUri !== profile.avatar_url) {
        avatarUrl = await profilesApi.setAvatar(profile.id, avatarUri);
      }

      const updated = await profilesApi.updateProfile(profile.id, {
        full_name: fullName.trim(),
        phone: phone.trim() ? normalizePhone(phone) : null,
        bio: bio.trim() || null,
        city: city.trim() || null,
        avatar_url: avatarUrl,
      });

      setProfile(updated);
      showToast('Profile updated.', 'success');
      goBack();
    } catch (error) {
      showError(error, 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateLocation = async () => {
    if (!profile?.id) return;
    setLocating(true);
    try {
      const resolved = await requestPrecise();
      const updated = await profilesApi.updateProfile(profile.id, {
        latitude: resolved.coords.latitude,
        longitude: resolved.coords.longitude,
        city: resolved.city,
        area: resolved.label,
      });
      setProfile(updated);
      setCity(resolved.city ?? '');
      showToast(
        resolved.isFallback ? 'Location is off — saved Lusaka as your area.' : 'Location updated.',
        resolved.isFallback ? 'info' : 'success',
      );
    } catch (error) {
      showError(error, 'Could not update your location.');
    } finally {
      setLocating(false);
    }
  };

  const handleChangePassword = async () => {
    if (strength.score < 2) {
      showToast('Use at least 8 characters with a mix of letters and numbers.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('The two passwords do not match.', 'error');
      return;
    }
    setSecurityBusy('password');
    try {
      await authApi.updatePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPanel(null);
      showToast('Password changed.', 'success');
    } catch (error) {
      showError(error, 'Could not change your password.');
    } finally {
      setSecurityBusy(null);
    }
  };

  const handlePasswordReset = async () => {
    if (!email) {
      showToast('Add an email address first.', 'error');
      return;
    }
    setSecurityBusy('reset');
    try {
      await authApi.resetPassword(email);
      showToast('Password reset link sent to your email.', 'success', 4000);
    } catch (error) {
      showError(error, 'Could not send the reset link.');
    } finally {
      setSecurityBusy(null);
    }
  };

  const handleChangeEmail = async () => {
    const next = newEmail.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(next)) {
      showToast('Enter a valid email address.', 'error');
      return;
    }
    if (next === email?.toLowerCase()) {
      showToast('That is already your email.', 'info');
      return;
    }
    setSecurityBusy('email');
    try {
      await authApi.changeEmail(next);
      setNewEmail('');
      setPanel(null);
      showToast(`Check ${next} for a confirmation link. Nothing changes until you tap it.`, 'success', 6000);
    } catch (error) {
      showError(error, 'Could not change your email.');
    } finally {
      setSecurityBusy(null);
    }
  };

  const handleSignOutEverywhere = async () => {
    const ok = await confirmAction({
      title: 'Sign out on every device?',
      message: 'Use this if you lost a phone or signed in somewhere you no longer trust. You will need to sign in again here too.',
      confirmLabel: 'Sign out everywhere',
      destructive: true,
    });
    if (!ok) return;
    setSecurityBusy('everywhere');
    try {
      await signOut({ everywhere: true });
    } catch (error) {
      showError(error, 'Could not sign out of your other devices.');
      setSecurityBusy(null);
    }
  };

  const memberSince = profile?.created_at
    ? new Date(profile.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : null;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.sm }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Pressable onPress={() => goBack()} hitSlop={12} accessibilityLabel="Back">
            <Icon name="chevron-back" size={24} color={colors.textPrimary} />
          </Pressable>
          <Text variant="heading">Account settings</Text>
        </View>

        <Appear from="scale" style={styles.identity}>
          <PressableScale onPress={handlePickAvatar} style={styles.avatarPicker} accessibilityRole="button" accessibilityLabel="Change photo">
            <Avatar uri={avatarUri} name={fullName} size={88} ring />
            <View style={styles.avatarBadge}>
              {isPicking ? (
                <ActivityIndicator size="small" color={colors.textInverse} />
              ) : (
                <Icon name="camera" size={15} color={colors.textInverse} />
              )}
            </View>
          </PressableScale>
          <View style={styles.identityMeta}>
            {profile?.role && profile.role !== 'user' ? (
              <Badge label={profile.role === 'admin' ? 'Administrator' : 'Moderator'} tone="accent" icon="shield-half-outline" />
            ) : null}
            {memberSince ? (
              <Text variant="micro" tone="muted">
                Member since {memberSince}
              </Text>
            ) : null}
          </View>
        </Appear>

        <ProfileCompleteness />

        <SectionTitle icon="person-outline" title="Profile" />

        <Input
          label="Full name"
          value={fullName}
          onChangeText={setFullName}
          icon="person-outline"
          error={errors.fullName}
        />

        <Input
          label="Phone number"
          value={phone}
          onChangeText={setPhone}
          placeholder="0977 123 456"
          keyboardType="phone-pad"
          icon="call-outline"
          error={errors.phone}
          hint="Only shared with people you work with."
        />

        <Input label="City" value={city} onChangeText={setCity} icon="business-outline" />

        <Input
          label="About you"
          value={bio}
          onChangeText={setBio}
          multiline
          maxLength={600}
          hint={`${bio.length}/600`}
        />

        <Card>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text variant="bodyStrong">Saved location</Text>
              <Text variant="caption" tone="muted">
                {profile?.area ?? profile?.city ?? 'Not set'}
              </Text>
            </View>
            <Button
              label="Update"
              variant="secondary"
              size="sm"
              fullWidth={false}
              loading={locating}
              onPress={() => void handleUpdateLocation()}
            />
          </View>
        </Card>

        <Button label="Save changes" loading={saving} onPress={() => void handleSave()} />

        <SectionTitle icon="lock-closed-outline" title="Sign-in & security" />

        <Card padded={false}>
          {/* Email */}
          <SecurityRow
            icon="mail-outline"
            title="Email"
            detail={pendingEmail ? `${email ?? '—'} · changing to ${pendingEmail}` : email ?? 'Not set'}
            actionLabel={panel === 'email' ? 'Cancel' : 'Change'}
            onAction={() => setPanel(panel === 'email' ? null : 'email')}
          />
          {panel === 'email' ? (
            <Appear from="fade" style={styles.panel}>
              <Input
                label="New email"
                value={newEmail}
                onChangeText={setNewEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                icon="mail-outline"
                hint="We send a confirmation link. Your sign-in email changes once you tap it."
              />
              <Button
                label="Send confirmation link"
                size="sm"
                loading={securityBusy === 'email'}
                onPress={() => void handleChangeEmail()}
              />
            </Appear>
          ) : null}

          <View style={styles.divider} />

          {/* Password */}
          <SecurityRow
            icon="key-outline"
            title="Password"
            detail="Change it here, or get a reset link by email."
            actionLabel={panel === 'password' ? 'Cancel' : 'Change'}
            onAction={() => setPanel(panel === 'password' ? null : 'password')}
          />
          {panel === 'password' ? (
            <Appear from="fade" style={styles.panel}>
              <Input
                label="New password"
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                icon="lock-closed-outline"
              />
              {newPassword ? (
                <View style={styles.strength}>
                  {[1, 2, 3].map((level) => (
                    <View
                      key={level}
                      style={[
                        styles.strengthBar,
                        strength.score >= level && {
                          backgroundColor:
                            strength.score === 1 ? colors.danger : strength.score === 2 ? colors.warning : colors.success,
                        },
                      ]}
                    />
                  ))}
                  <Text variant="micro" tone="muted">
                    {strength.label}
                  </Text>
                </View>
              ) : null}
              <Input
                label="Confirm new password"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                icon="lock-closed-outline"
                error={confirmPassword && confirmPassword !== newPassword ? 'Does not match.' : undefined}
              />
              <Button
                label="Change password"
                size="sm"
                loading={securityBusy === 'password'}
                onPress={() => void handleChangePassword()}
              />
              <Button
                label="Email me a reset link instead"
                variant="ghost"
                size="sm"
                loading={securityBusy === 'reset'}
                onPress={() => void handlePasswordReset()}
              />
            </Appear>
          ) : null}

          <View style={styles.divider} />

          {/* Sessions */}
          <SecurityRow
            icon="phone-portrait-outline"
            title="Signed-in devices"
            detail="Lost a phone? End every session at once."
            actionLabel="Sign out all"
            danger
            busy={securityBusy === 'everywhere'}
            onAction={() => void handleSignOutEverywhere()}
          />
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function SectionTitle({ icon, title }: { icon: IconName; title: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.sectionTitle}>
      <Icon name={icon} size={15} color={colors.textMuted} />
      <Text variant="micro" tone="muted">
        {title.toUpperCase()}
      </Text>
    </View>
  );
}

function SecurityRow({
  icon,
  title,
  detail,
  actionLabel,
  onAction,
  danger = false,
  busy = false,
}: {
  icon: IconName;
  title: string;
  detail: string;
  actionLabel: string;
  onAction: () => void;
  danger?: boolean;
  busy?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <View style={styles.securityRow}>
      <View style={styles.securityIcon}>
        <Icon name={icon} size={17} color={danger ? colors.danger : colors.accent} />
      </View>
      <View style={styles.flex}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {detail}
        </Text>
      </View>
      <Button
        label={actionLabel}
        variant={danger ? 'outline' : 'secondary'}
        size="sm"
        fullWidth={false}
        loading={busy}
        onPress={onAction}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: layout.screenPadding, paddingBottom: spacing.huge, gap: spacing.lg },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    identity: { alignItems: 'center', gap: spacing.sm },
    identityMeta: { alignItems: 'center', gap: spacing.xs },
    avatarPicker: { alignSelf: 'center' },
    avatarBadge: {
      position: 'absolute',
      right: -2,
      bottom: -2,
      width: 30,
      height: 30,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.lime,
      borderWidth: 3,
      borderColor: colors.background,
    },
    sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.md },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    flex: { flex: 1, gap: 2 },

    securityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
    securityIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceRaised,
    },
    panel: { gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
    divider: { height: 1, backgroundColor: colors.border },
    strength: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    strengthBar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border },
  });
