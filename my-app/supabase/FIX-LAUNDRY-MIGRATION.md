# Laundry Migration Fix

## Problem
The laundry tables migration failed with this error:
```
ERROR: 42883: function ll_to_earth(numeric, numeric) does not exist
HINT: No function matches the given name and argument types. You might need to add explicit type casts.
```

## Root Cause
The `ll_to_earth()` function requires:
1. The PostgreSQL `cube` extension
2. The PostgreSQL `earthdistance` extension  
3. Arguments as `double precision` type (not `numeric`)

## Solution

### Option 1: Run Fix Script via Supabase Dashboard (Recommended)

1. Open your Supabase project dashboard
2. Navigate to **SQL Editor**
3. Copy the contents of `supabase/fix-earthdistance.sql`
4. Paste into the SQL Editor
5. Click **Run**
6. Check the output for success messages (look for ✓ symbols)

### Option 2: Run Fix Script via Supabase CLI

```bash
# Make sure you're in the project directory
cd my-app

# Run the fix script
supabase db execute --file supabase/fix-earthdistance.sql
```

### Option 3: Apply as New Migration

```bash
# The migration file is already created at:
# supabase/migrations/20240101000001_fix_laundry_earthdistance.sql

# Push migrations to remote database
supabase db push

# Or reset local database and rerun all migrations
supabase db reset
```

## Verification

After running the fix, verify it worked:

```sql
-- Check if extensions are enabled
SELECT extname, extversion 
FROM pg_extension 
WHERE extname IN ('cube', 'earthdistance');

-- Should return 2 rows:
-- cube        | 1.x
-- earthdistance | 1.x

-- Check if index exists
SELECT indexname, indexdef 
FROM pg_indexes 
WHERE tablename = 'laundry_orders' 
AND indexname = 'idx_laundry_orders_location';

-- Should return 1 row with the GIST index definition
```

## What the Fix Does

1. **Enables `cube` extension** - Required dependency for earthdistance
2. **Enables `earthdistance` extension** - Provides `ll_to_earth()` function for geographic calculations
3. **Drops old index** (if partially created) - Cleans up any failed attempts
4. **Creates proper index** - With explicit type casting to `double precision`

## Files Involved

- **`supabase/migrations/20240101000000_create_laundry_tables.sql`** - Updated with extension enablement
- **`supabase/migrations/20240101000001_fix_laundry_earthdistance.sql`** - Migration fix (idempotent)
- **`supabase/fix-earthdistance.sql`** - Standalone fix script with verification

## Need Help?

If the fix script fails:

1. Check your PostgreSQL version (earthdistance requires PostgreSQL 9.1+)
2. Verify you have permissions to create extensions
3. Check Supabase logs for detailed error messages
4. Contact support with the full error output

## Prevention

The main migration file (`20240101000000_create_laundry_tables.sql`) has been updated to include:
```sql
CREATE EXTENSION IF NOT EXISTS cube;
CREATE EXTENSION IF NOT EXISTS earthdistance;
```

Future deployments should not encounter this issue.
