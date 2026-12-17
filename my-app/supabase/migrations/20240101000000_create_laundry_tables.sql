-- Chapa Express Laundry Service Schema
-- Creates tables for laundry orders and order event tracking

-- Enable required extensions for geospatial queries
CREATE EXTENSION IF NOT EXISTS cube;
CREATE EXTENSION IF NOT EXISTS earthdistance;

-- Create enum types for laundry service
CREATE TYPE laundry_service_type AS ENUM (
  'wash_fold',
  'wash_iron',
  'dry_clean',
  'iron_only'
);

CREATE TYPE laundry_item_type AS ENUM (
  'shirt',
  'pants',
  'dress',
  'jacket',
  'underwear',
  'socks',
  'bedsheet',
  'towel',
  'blanket',
  'other'
);

CREATE TYPE laundry_order_status AS ENUM (
  'pending',
  'assigned',
  'picked_up',
  'in_cleaning',
  'cleaned',
  'out_for_delivery',
  'delivered',
  'completed',
  'cancelled'
);

-- Laundry orders table
CREATE TABLE laundry_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  pickup_driver_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  delivery_driver_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  
  status laundry_order_status NOT NULL DEFAULT 'pending',
  
  -- Items as JSONB array
  items JSONB NOT NULL,
  total_items INTEGER NOT NULL,
  
  -- Pricing
  subtotal NUMERIC(10, 2) NOT NULL,
  pickup_fee NUMERIC(10, 2) NOT NULL DEFAULT 20.00,
  delivery_fee NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(10, 2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'ZMW',
  
  -- Pickup details
  pickup_address TEXT NOT NULL,
  pickup_latitude NUMERIC(10, 7) NOT NULL,
  pickup_longitude NUMERIC(10, 7) NOT NULL,
  pickup_phone TEXT NOT NULL,
  pickup_notes TEXT,
  preferred_pickup_time TEXT,
  actual_pickup_time TIMESTAMPTZ,
  
  -- Delivery details (optional)
  delivery_address TEXT,
  delivery_latitude NUMERIC(10, 7),
  delivery_longitude NUMERIC(10, 7),
  delivery_phone TEXT,
  delivery_notes TEXT,
  preferred_delivery_time TEXT,
  actual_delivery_time TIMESTAMPTZ,
  
  -- Additional info
  special_instructions TEXT,
  images_before TEXT[] DEFAULT '{}',
  images_after TEXT[] DEFAULT '{}',
  
  -- Student feedback
  student_rating INTEGER CHECK (student_rating >= 1 AND student_rating <= 5),
  student_review TEXT,
  
  -- Timestamps
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancelled_reason TEXT,
  
  -- Constraints
  CONSTRAINT valid_delivery_when_provided CHECK (
    (delivery_address IS NULL AND delivery_latitude IS NULL AND delivery_longitude IS NULL)
    OR
    (delivery_address IS NOT NULL AND delivery_latitude IS NOT NULL AND delivery_longitude IS NOT NULL)
  )
);

-- Laundry order events table (tracking/audit log)
CREATE TABLE laundry_order_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES laundry_orders(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  
  from_status laundry_order_status,
  to_status laundry_order_status NOT NULL,
  note TEXT,
  
  -- Location when event occurred (optional)
  latitude NUMERIC(10, 7),
  longitude NUMERIC(10, 7),
  
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for performance
CREATE INDEX idx_laundry_orders_student ON laundry_orders(student_id);
CREATE INDEX idx_laundry_orders_pickup_driver ON laundry_orders(pickup_driver_id);
CREATE INDEX idx_laundry_orders_delivery_driver ON laundry_orders(delivery_driver_id);
CREATE INDEX idx_laundry_orders_status ON laundry_orders(status);
CREATE INDEX idx_laundry_orders_created ON laundry_orders(created_at DESC);
CREATE INDEX idx_laundry_orders_location ON laundry_orders USING gist(
  ll_to_earth(pickup_latitude::double precision, pickup_longitude::double precision)
);

CREATE INDEX idx_laundry_order_events_order ON laundry_order_events(order_id);
CREATE INDEX idx_laundry_order_events_created ON laundry_order_events(created_at);

-- Trigger to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_laundry_order_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER laundry_order_updated
  BEFORE UPDATE ON laundry_orders
  FOR EACH ROW
  EXECUTE FUNCTION update_laundry_order_timestamp();

-- Row Level Security (RLS) policies

-- Enable RLS
ALTER TABLE laundry_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE laundry_order_events ENABLE ROW LEVEL SECURITY;

-- Students can view their own orders
CREATE POLICY laundry_orders_select_own
  ON laundry_orders
  FOR SELECT
  USING (auth.uid() = student_id);

-- Students can create orders
CREATE POLICY laundry_orders_insert_own
  ON laundry_orders
  FOR INSERT
  WITH CHECK (auth.uid() = student_id);

-- Students can update their own pending/assigned orders (for cancellation)
CREATE POLICY laundry_orders_update_own
  ON laundry_orders
  FOR UPDATE
  USING (
    auth.uid() = student_id
    AND status IN ('pending', 'assigned', 'delivered')
  );

-- Drivers can view orders they're assigned to
CREATE POLICY laundry_orders_select_driver
  ON laundry_orders
  FOR SELECT
  USING (
    auth.uid() = pickup_driver_id
    OR auth.uid() = delivery_driver_id
  );

-- Drivers can view available orders (pending, no driver assigned)
CREATE POLICY laundry_orders_select_available
  ON laundry_orders
  FOR SELECT
  USING (
    status = 'pending'
    AND pickup_driver_id IS NULL
  );

-- Drivers can accept orders (update to assign themselves)
CREATE POLICY laundry_orders_accept
  ON laundry_orders
  FOR UPDATE
  USING (
    status = 'pending'
    AND pickup_driver_id IS NULL
  );

-- Drivers can update status of their assigned orders
CREATE POLICY laundry_orders_update_driver
  ON laundry_orders
  FOR UPDATE
  USING (
    auth.uid() = pickup_driver_id
    OR auth.uid() = delivery_driver_id
  );

-- Admins can view all orders
CREATE POLICY laundry_orders_select_admin
  ON laundry_orders
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE id = auth.uid()
      AND role IN ('admin', 'moderator')
    )
  );

-- Admins can update any order
CREATE POLICY laundry_orders_update_admin
  ON laundry_orders
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE id = auth.uid()
      AND role IN ('admin', 'moderator')
    )
  );

-- Order events: Users can view events for orders they're involved in
CREATE POLICY laundry_order_events_select
  ON laundry_order_events
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM laundry_orders
      WHERE id = order_id
      AND (
        student_id = auth.uid()
        OR pickup_driver_id = auth.uid()
        OR delivery_driver_id = auth.uid()
      )
    )
  );

-- Order events: Any authenticated user can insert (events are logged automatically)
CREATE POLICY laundry_order_events_insert
  ON laundry_order_events
  FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL);

-- Comments
COMMENT ON TABLE laundry_orders IS 'Chapa Express laundry service orders';
COMMENT ON TABLE laundry_order_events IS 'Audit log of laundry order status changes';

COMMENT ON COLUMN laundry_orders.items IS 'JSONB array of {item_type, quantity, service_type, price_per_item}';
COMMENT ON COLUMN laundry_orders.pickup_fee IS 'Fixed fee for pickup service (default K20)';
COMMENT ON COLUMN laundry_orders.delivery_fee IS 'Fee for delivery service (K20 if delivery requested, else 0)';
