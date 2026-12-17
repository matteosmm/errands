import { supabase } from '@/lib/supabase/client';
import type { ReportReason, ReportRow, ReportTarget } from '@/types/database';

import { toAppError, unwrap } from './errors';

export const REPORT_REASONS: { value: ReportReason; label: string; hint: string }[] = [
  { value: 'scam', label: 'Scam', hint: 'Trying to trick people out of money' },
  { value: 'fraud', label: 'Fraud', hint: 'Fake job, fake payment or identity theft' },
  { value: 'harassment', label: 'Harassment', hint: 'Threats, abuse or unwanted contact' },
  {
    value: 'inappropriate_content',
    label: 'Inappropriate content',
    hint: 'Explicit, violent or offensive material',
  },
  { value: 'spam', label: 'Spam', hint: 'Repeated or irrelevant postings' },
  { value: 'fake_account', label: 'Fake account', hint: 'Impersonation or a bot account' },
  { value: 'other', label: 'Something else', hint: 'Tell us what happened' },
];

export const reportsApi = {
  async submit(params: {
    reporterId: string;
    targetType: ReportTarget;
    targetId: string;
    reason: ReportReason;
    details?: string;
  }): Promise<ReportRow> {
    const result = await supabase
      .from('reports')
      .insert({
        reporter_id: params.reporterId,
        target_type: params.targetType,
        target_id: params.targetId,
        reason: params.reason,
        details: params.details?.trim() || null,
      })
      .select('*')
      .single();
    return unwrap(result, 'Could not submit your report.');
  },

  async listMine(reporterId: string): Promise<ReportRow[]> {
    const { data, error } = await supabase
      .from('reports')
      .select('*')
      .eq('reporter_id', reporterId)
      .order('created_at', { ascending: false });
    if (error) throw toAppError(error, 'Could not load your reports.');
    return data ?? [];
  },
};
