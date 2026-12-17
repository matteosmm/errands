import type { Session, User } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase/client';

import { AppError, toAppError } from './errors';

export type SignUpInput = {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
};

export type SignInInput = {
  email: string;
  password: string;
};

export const authApi = {
  async getSession(): Promise<Session | null> {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw toAppError(error, 'Could not restore your session.');
    return data.session;
  },

  onAuthStateChange(handler: (session: Session | null) => void) {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => handler(session));
    return () => data.subscription.unsubscribe();
  },

  async signUp({ email, password, fullName, phone }: SignUpInput): Promise<{
    user: User | null;
    session: Session | null;
    needsEmailConfirmation: boolean;
  }> {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: { full_name: fullName.trim(), phone: phone?.trim() ?? null },
      },
    });
    if (error) {
      // The profile row is created inside the sign-up transaction, so a refusal
      // there (the "New sign-ups" switch, patch 006) arrives as GoTrue's generic
      // database error. Say what it almost certainly means.
      if (/database error saving new user/i.test(error.message)) {
        throw new AppError(
          'New sign-ups are paused right now. Please try again a little later.',
          'server',
          { cause: error },
        );
      }
      throw toAppError(error, 'Could not create your account.');
    }

    return {
      user: data.user,
      session: data.session,
      // Supabase returns a user with no session when email confirmation is on.
      needsEmailConfirmation: Boolean(data.user) && !data.session,
    };
  },

  /**
   * Registers a staff account: a normal sign-up, then the account promotes
   * itself with the code.
   *
   * The promotion is a separate step on purpose — the code is checked in the
   * database against a hash, and `claim_admin_role` can only ever act on the
   * caller, so a leaked code cannot be used to promote anyone else.
   */
  async signUpAdmin(input: SignUpInput & { adminCode: string }): Promise<{
    needsEmailConfirmation: boolean;
    promoted: boolean;
    /** The account exists but the code was refused; why, in words for the user. */
    claimError?: string;
  }> {
    const result = await authApi.signUp(input);

    // With email confirmation on there is no session yet, so the code cannot be
    // redeemed until they sign in. Say so rather than silently doing nothing.
    if (!result.session) {
      return { needsEmailConfirmation: true, promoted: false };
    }

    // The account now exists whatever happens next, so a refused code is not a
    // failed sign-up: report it and let them retry from Settings → Staff access.
    try {
      await authApi.claimAdminRole(input.adminCode);
    } catch (error) {
      return { needsEmailConfirmation: false, promoted: false, claimError: toAppError(error).message };
    }
    return { needsEmailConfirmation: false, promoted: true };
  },

  /** Promotes the signed-in account with a staff code. Only ever acts on the caller. */
  async claimAdminRole(adminCode: string): Promise<void> {
    const { error } = await supabase.rpc('claim_admin_role', { p_code: adminCode.trim() });
    if (!error) return;

    // The function's own messages are written for people ("That staff code is
    // not valid.") but share generic error codes the app would otherwise
    // replace with "You do not have permission to do that.".
    if (error.code === '42883') {
      // digest() not found — the bug patch 014 fixes.
      throw new AppError(
        'Staff sign-up is not working on the server yet. Ask the platform owner to run database patch 014.',
        'server',
        { code: error.code, cause: error },
      );
    }
    if (error.code === 'PGRST202') {
      throw new AppError('Staff sign-up is not set up on the server yet (patch 003).', 'server', {
        code: error.code,
        cause: error,
      });
    }
    if (error.message && !/^permission denied/i.test(error.message)) {
      throw new AppError(error.message, 'validation', { code: error.code, cause: error });
    }
    throw toAppError(error, 'That staff code is not valid.');
  },

  async signIn({ email, password }: SignInInput): Promise<Session> {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) {
      if (error.message.toLowerCase().includes('invalid login')) {
        throw new AppError('Wrong email or password.', 'auth', { cause: error });
      }
      if (error.message.toLowerCase().includes('email not confirmed')) {
        throw new AppError('Please confirm your email address first.', 'auth', { cause: error });
      }
      throw toAppError(error, 'Could not sign you in.');
    }
    if (!data.session) throw new AppError('Could not sign you in.', 'auth');
    return data.session;
  },

  /** Phone sign-in. Requires an SMS provider configured on the Supabase project. */
  async signInWithPhone(phone: string): Promise<void> {
    const { error } = await supabase.auth.signInWithOtp({ phone: phone.trim() });
    if (error) throw toAppError(error, 'Could not send the verification code.');
  },

  async verifyPhoneOtp(phone: string, token: string): Promise<Session> {
    const { data, error } = await supabase.auth.verifyOtp({
      phone: phone.trim(),
      token: token.trim(),
      type: 'sms',
    });
    if (error) throw toAppError(error, 'That code was not accepted.');
    if (!data.session) throw new AppError('That code was not accepted.', 'auth');
    return data.session;
  },

  async resetPassword(email: string): Promise<void> {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: 'errands://reset-password',
    });
    if (error) throw toAppError(error, 'Could not start the password reset.');
  },

  async updatePassword(password: string): Promise<void> {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw toAppError(error, 'Could not update your password.');
  },

  /**
   * Starts an email change. Supabase emails a confirmation link to the new
   * address (and, with secure email change on, the old one too); nothing
   * changes until it is followed. Patch 006 then mirrors the confirmed address
   * onto the profile.
   */
  async changeEmail(email: string): Promise<void> {
    const { error } = await supabase.auth.updateUser(
      { email: email.trim().toLowerCase() },
      { emailRedirectTo: 'errands://' },
    );
    if (error) throw toAppError(error, 'Could not change your email.');
  },

  async resendConfirmation(email: string): Promise<void> {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim().toLowerCase(),
    });
    if (error) throw toAppError(error, 'Could not resend the confirmation email.');
  },

  /** `global` also revokes every other device's session — for a lost phone. */
  async signOut(scope: 'local' | 'global' = 'local'): Promise<void> {
    const { error } = await supabase.auth.signOut({ scope });
    // A stale token that the server already rejected still means "signed out"
    // locally, so this is not worth failing the UI over.
    if (error && error.status !== 401 && error.status !== 403) {
      throw toAppError(error, 'Could not sign you out.');
    }
  },

  /**
   * Deleting an auth user requires the service role, so this asks the
   * `delete-account` Edge Function to do it and then clears the local session.
   */
  async deleteAccount(): Promise<void> {
    const { error } = await supabase.functions.invoke('delete-account');
    if (error) throw toAppError(error, 'Could not delete your account.');
    await supabase.auth.signOut();
  },
};
