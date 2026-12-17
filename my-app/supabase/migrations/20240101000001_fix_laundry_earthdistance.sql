-- Fix script for laundry orders geospatial index
-- Run this if the previous migration failed due to missing earthdistance extension

-- Enable required extensions for geospatial queries
CREATE EXTENSION IF NOT EXISTS cube;
CREATE EXTENSION IF NOT EXISTS earthdistance;

-- Drop the old index if it exists (in case of partial migration)
DROP INDEX IF EXISTS idx_laundry_orders_location;

-- Recreate the index with proper type casting
CREATE INDEX IF NOT EXISTS idx_laundry_orders_location ON laundry_orders USING gist(
  ll_to_earth(pickup_latitude::double precision, pickup_longitude::double precision)
);

-- Verify the index was created
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 
    FROM pg_indexes 
    WHERE schemaname = 'public' 
    AND tablename = 'laundry_orders' 
    AND indexname = 'idx_laundry_orders_location'
  ) THEN
    RAISE NOTICE 'Index idx_laundry_orders_location created successfully';
  ELSE
    RAISE WARNING 'Failed to create index idx_laundry_orders_location';
  END IF;
END $$;
