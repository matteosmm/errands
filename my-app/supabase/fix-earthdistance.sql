-- Standalone fix script for earthdistance extension issue
-- This can be run directly against your Supabase database to fix the geospatial index issue
-- 
-- To run this script:
-- 1. Via Supabase Dashboard: SQL Editor > paste this script > Run
-- 2. Via CLI: supabase db execute --file supabase/fix-earthdistance.sql
-- 3. Via psql: psql <connection_string> -f supabase/fix-earthdistance.sql

BEGIN;

-- Step 1: Enable required extensions
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS cube;
  RAISE NOTICE '✓ Extension "cube" enabled';
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '✗ Failed to enable "cube" extension: %', SQLERRM;
END $$;

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS earthdistance;
  RAISE NOTICE '✓ Extension "earthdistance" enabled';
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '✗ Failed to enable "earthdistance" extension: %', SQLERRM;
END $$;

-- Step 2: Drop the problematic index if it exists
DO $$
BEGIN
  DROP INDEX IF EXISTS idx_laundry_orders_location;
  RAISE NOTICE '✓ Dropped old index (if it existed)';
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '✗ Failed to drop index: %', SQLERRM;
END $$;

-- Step 3: Recreate the index with proper type casting
DO $$
BEGIN
  CREATE INDEX idx_laundry_orders_location ON laundry_orders USING gist(
    ll_to_earth(pickup_latitude::double precision, pickup_longitude::double precision)
  );
  RAISE NOTICE '✓ Created geospatial index with proper type casting';
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '✗ Failed to create index: %', SQLERRM;
END $$;

-- Step 4: Verify the fix
DO $$
DECLARE
  index_exists BOOLEAN;
  extension_cube_exists BOOLEAN;
  extension_earth_exists BOOLEAN;
BEGIN
  -- Check if extensions are enabled
  SELECT EXISTS (
    SELECT 1 FROM pg_extension WHERE extname = 'cube'
  ) INTO extension_cube_exists;
  
  SELECT EXISTS (
    SELECT 1 FROM pg_extension WHERE extname = 'earthdistance'
  ) INTO extension_earth_exists;
  
  -- Check if index exists
  SELECT EXISTS (
    SELECT 1 
    FROM pg_indexes 
    WHERE schemaname = 'public' 
    AND tablename = 'laundry_orders' 
    AND indexname = 'idx_laundry_orders_location'
  ) INTO index_exists;
  
  -- Report status
  RAISE NOTICE '----------------------------------------';
  RAISE NOTICE 'Fix Script Verification Results:';
  RAISE NOTICE '----------------------------------------';
  
  IF extension_cube_exists THEN
    RAISE NOTICE '✓ Extension "cube" is enabled';
  ELSE
    RAISE WARNING '✗ Extension "cube" is NOT enabled';
  END IF;
  
  IF extension_earth_exists THEN
    RAISE NOTICE '✓ Extension "earthdistance" is enabled';
  ELSE
    RAISE WARNING '✗ Extension "earthdistance" is NOT enabled';
  END IF;
  
  IF index_exists THEN
    RAISE NOTICE '✓ Index "idx_laundry_orders_location" exists';
  ELSE
    RAISE WARNING '✗ Index "idx_laundry_orders_location" does NOT exist';
  END IF;
  
  RAISE NOTICE '----------------------------------------';
  
  IF extension_cube_exists AND extension_earth_exists AND index_exists THEN
    RAISE NOTICE '✓ All fixes applied successfully!';
  ELSE
    RAISE WARNING '✗ Some fixes failed - please check the warnings above';
  END IF;
END $$;

COMMIT;
