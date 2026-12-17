import { supabase } from '@/lib/supabase/client';
import type { Category } from '@/types/models';

import { toAppError } from './errors';

export const categoriesApi = {
  async list(): Promise<Category[]> {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    if (error) throw toAppError(error, 'Could not load categories.');
    return data ?? [];
  },

  async getBySlug(slug: string): Promise<Category | null> {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .eq('slug', slug)
      .maybeSingle();
    if (error) throw toAppError(error, 'Could not load that category.');
    return data;
  },
};
