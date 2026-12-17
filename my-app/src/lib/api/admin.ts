import { supabase } from '@/lib/supabase/client';
import type {
  AppFeatureRow,
  FinanceSummary,
  Json,
  PaymentMethod,
  PaymentStatus,
  PlatformRole,
  PlatformStats,
  ReportReason,
  ReportStatus,
  ReportTarget,
  SupportPriority,
  SupportStatus,
  SupportTicketRow,
  VerificationStatus,
} from '@/types/database';

import { toAppError } from './errors';

/**
 * Administrator operations.
 *
 * Every call is guarded server-side as well: the RPCs check `is_admin()`
 * themselves and the tables carry admin-only RLS. Hiding the console in the app
 * is convenience, not security.
 *
 * Roles change only through `admin_set_role` (patch 006): full admins only,
 * never on their own account, never the last admin. Any other role change
 * arriving through the API is rejected by a trigger — see patch 002.
 */

export type AdminReport = {
  id: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  target_type: ReportTarget;
  target_id: string;
  target_label: string | null;
  reporter_id: string;
  reporter_name: string | null;
  created_at: string;
};

export type AdminUser = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  role: 'user' | 'moderator' | 'admin';
  verification_status: VerificationStatus;
  is_suspended: boolean;
  suspended_reason: string | null;
  rating_avg: number;
  rating_count: number;
  errands_posted: number;
  jobs_completed: number;
  open_reports: number;
  created_at: string;
};

export type AdminVerification = {
  id: string;
  user_id: string;
  full_name: string;
  document_type: string;
  document_path: string;
  selfie_path: string | null;
  status: VerificationStatus;
  created_at: string;
};

export type ResolveAction = 'dismiss' | 'warn' | 'remove_errand' | 'suspend_user';

export type AdminPayment = {
  id: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  method: PaymentMethod;
  provider: string;
  purpose: string;
  transaction_reference: string | null;
  failure_reason: string | null;
  client_id: string;
  client_name: string | null;
  worker_id: string | null;
  worker_name: string | null;
  job_id: string | null;
  order_id: string | null;
  created_at: string;
  updated_at: string;
};

export type AdminTicket = SupportTicketRow & {
  user_name: string | null;
  user_email: string | null;
  assignee_name: string | null;
  message_count: number;
};

export type AdminAction = {
  id: string;
  kind: string;
  actor_id: string | null;
  actor_name: string | null;
  target_id: string | null;
  note: string | null;
  metadata: Record<string, Json>;
  created_at: string;
};

export type BroadcastAudience = 'all' | 'workers' | 'clients' | 'staff';

export const adminApi = {
  async isAdmin(): Promise<boolean> {
    const { data, error } = await supabase.rpc('is_admin', {});
    if (error) return false;
    return Boolean(data);
  },

  async stats(): Promise<PlatformStats> {
    const { data, error } = await supabase.rpc('admin_platform_stats', {});
    if (error) throw toAppError(error, 'Could not load platform statistics.');
    return data as PlatformStats;
  },

  /* ---------------------------------------------------------------- reports */

  async listReports(status: ReportStatus = 'open', limit = 50): Promise<AdminReport[]> {
    const { data, error } = await supabase.rpc('admin_list_reports', {
      p_status: status,
      p_limit: limit,
    });
    if (error) throw toAppError(error, 'Could not load complaints.');
    return (data ?? []) as AdminReport[];
  },

  /** Resolves the complaint and performs the decision in one transaction. */
  async resolveReport(reportId: string, action: ResolveAction, note?: string): Promise<void> {
    const { error } = await supabase.rpc('admin_resolve_report', {
      p_report_id: reportId,
      p_action: action,
      p_note: note?.trim() || null,
    });
    if (error) throw toAppError(error, 'Could not resolve that complaint.');
  },

  /* ------------------------------------------------------------------ users */

  async listUsers(search?: string, limit = 50): Promise<AdminUser[]> {
    const { data, error } = await supabase.rpc('admin_list_users', {
      p_search: search?.trim() || null,
      p_limit: limit,
    });
    if (error) throw toAppError(error, 'Could not load users.');
    return (data ?? []) as AdminUser[];
  },

  async setSuspended(userId: string, suspended: boolean, reason?: string): Promise<void> {
    const { error } = await supabase.rpc('admin_set_suspended', {
      p_user_id: userId,
      p_suspended: suspended,
      p_reason: reason?.trim() || null,
    });
    if (error) throw toAppError(error, 'Could not update that account.');
  },

  /* ---------------------------------------------------------- verifications */

  async listVerifications(status: VerificationStatus = 'pending'): Promise<AdminVerification[]> {
    const { data, error } = await supabase.rpc('admin_list_verifications', { p_status: status });
    if (error) throw toAppError(error, 'Could not load verification requests.');
    return (data ?? []) as AdminVerification[];
  },

  async reviewVerification(
    requestId: string,
    status: VerificationStatus,
    notes?: string,
  ): Promise<void> {
    const { error } = await supabase.rpc('admin_review_verification', {
      p_request_id: requestId,
      p_status: status,
      p_notes: notes?.trim() || null,
    });
    if (error) throw toAppError(error, 'Could not update that request.');
  },

  /** Signed link to a private verification document, valid for a few minutes. */
  async documentUrl(path: string): Promise<string> {
    const { data, error } = await supabase.storage.from('verification').createSignedUrl(path, 300);
    if (error) throw toAppError(error, 'Could not open that document.');
    return data.signedUrl;
  },

  /*
   * Everything below needs supabase/patches/006_admin_operations.sql. Money,
   * switches, roles, broadcasts and the audit log check `is_full_admin()`
   * server-side, so a moderator calling them gets a permission error.
   */

  /* ---------------------------------------------------------------- finance */

  async finance(days = 30): Promise<FinanceSummary> {
    const { data, error } = await supabase.rpc('admin_finance_summary', { p_days: days });
    if (error) throw toAppError(error, 'Could not load finances.');
    return data as FinanceSummary;
  },

  async listPayments(status: PaymentStatus | null, search?: string, limit = 60): Promise<AdminPayment[]> {
    const { data, error } = await supabase.rpc('admin_list_payments', {
      p_status: status,
      p_search: search?.trim() || null,
      p_limit: limit,
    });
    if (error) throw toAppError(error, 'Could not load payments.');
    return (data ?? []) as AdminPayment[];
  },

  async updatePayment(paymentId: string, status: PaymentStatus, note?: string): Promise<void> {
    const { error } = await supabase.rpc('admin_update_payment', {
      p_payment_id: paymentId,
      p_status: status,
      p_note: note?.trim() || null,
    });
    if (error) throw toAppError(error, 'Could not update that payment.');
  },

  async grantAccess(userId: string, days: number, note?: string): Promise<string> {
    const { data, error } = await supabase.rpc('admin_grant_access', {
      p_user_id: userId,
      p_days: days,
      p_note: note?.trim() || null,
    });
    if (error) throw toAppError(error, 'Could not grant access.');
    return data as string;
  },

  async updatePlan(amount: number, trialDays?: number | null): Promise<void> {
    const { error } = await supabase.rpc('admin_update_plan', {
      p_amount: amount,
      p_trial_days: trialDays ?? null,
    });
    if (error) throw toAppError(error, 'Could not update pricing.');
  },

  /* ---------------------------------------------------------------- support */

  async listTickets(status: SupportStatus | 'active' = 'active'): Promise<AdminTicket[]> {
    const { data, error } = await supabase.rpc('admin_list_tickets', { p_status: status, p_limit: 100 });
    if (error) throw toAppError(error, 'Could not load support requests.');
    return (data ?? []) as AdminTicket[];
  },

  async updateTicket(
    ticketId: string,
    patch: { status?: SupportStatus; priority?: SupportPriority; assignToMe?: boolean },
  ): Promise<void> {
    const { error } = await supabase.rpc('admin_update_ticket', {
      p_ticket_id: ticketId,
      p_status: patch.status ?? null,
      p_priority: patch.priority ?? null,
      p_assign_to_me: patch.assignToMe ?? null,
    });
    if (error) throw toAppError(error, 'Could not update that request.');
  },

  /* --------------------------------------------------------------- platform */

  async setFeature(key: string, enabled: boolean, value?: Record<string, Json>): Promise<AppFeatureRow> {
    const { data, error } = await supabase.rpc('admin_set_feature', {
      p_key: key,
      p_enabled: enabled,
      p_value: value ?? null,
    });
    if (error) throw toAppError(error, 'Could not change that setting.');
    return data as AppFeatureRow;
  },

  async setRole(userId: string, role: PlatformRole): Promise<void> {
    const { error } = await supabase.rpc('admin_set_role', { p_user_id: userId, p_role: role });
    if (error) throw toAppError(error, 'Could not change that role.');
  },

  async broadcast(title: string, body: string, audience: BroadcastAudience): Promise<number> {
    const { data, error } = await supabase.rpc('admin_broadcast', {
      p_title: title.trim(),
      p_body: body.trim(),
      p_audience: audience,
    });
    if (error) throw toAppError(error, 'Could not send the broadcast.');
    return Number(data ?? 0);
  },

  async listActions(limit = 100): Promise<AdminAction[]> {
    const { data, error } = await supabase.rpc('admin_list_actions', { p_limit: limit });
    if (error) throw toAppError(error, 'Could not load the audit log.');
    return (data ?? []) as AdminAction[];
  },
};
