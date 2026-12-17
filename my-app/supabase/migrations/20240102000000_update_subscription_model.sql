-- Update subscription model: 3 weeks free trial, posting errands is free
-- This migration updates the existing subscription system

-- Step 1: Update trial period to 21 days (3 weeks)
UPDATE public.subscription_plans 
SET trial_days = 21 
WHERE code = 'daily';

-- Step 2: Extend existing users' trials to 21 days if they haven't expired yet
UPDATE public.profiles p
SET trial_ends_at = p.created_at + INTERVAL '21 days'
WHERE trial_ends_at > NOW()
  AND trial_ends_at < p.created_at + INTERVAL '21 days';

-- Step 3: Remove subscription requirement for posting errands
DROP POLICY IF EXISTS errands_insert_own ON public.errands;
CREATE POLICY errands_insert_own ON public.errands
  FOR INSERT TO authenticated
  WITH CHECK (
    client_id = auth.uid()
    AND NOT EXISTS (
      SELECT 1 FROM public.profiles p 
      WHERE p.id = auth.uid() AND p.is_suspended
    )
  );

-- Verify changes
DO $$
DECLARE
  plan_trial_days INTEGER;
  policy_count INTEGER;
BEGIN
  -- Check trial days updated
  SELECT trial_days INTO plan_trial_days 
  FROM public.subscription_plans 
  WHERE code = 'daily';
  
  IF plan_trial_days = 21 THEN
    RAISE NOTICE '✓ Trial period updated to 21 days';
  ELSE
    RAISE WARNING '✗ Trial period not updated correctly (current: % days)', plan_trial_days;
  END IF;
  
  -- Check policy exists
  SELECT COUNT(*) INTO policy_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'errands'
    AND policyname = 'errands_insert_own';
    
  IF policy_count = 1 THEN
    RAISE NOTICE '✓ Errand posting policy updated (no subscription required)';
  ELSE
    RAISE WARNING '✗ Errand posting policy not found';
  END IF;
  
  RAISE NOTICE '----------------------------------------';
  RAISE NOTICE 'Subscription Model Updated:';
  RAISE NOTICE '  • Free trial: 21 days (3 weeks)';
  RAISE NOTICE '  • Posting errands: FREE (no subscription)';
  RAISE NOTICE '  • Applying to errands: Requires subscription';
  RAISE NOTICE '  • Marketplace: Requires subscription';
  RAISE NOTICE '----------------------------------------';
END $$;
