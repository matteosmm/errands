/**
 * Chapa Express Laundry Service Types
 * 
 * A specialized service for students to order laundry pickup, cleaning, and delivery.
 */

export type LaundryServiceType = 'wash_fold' | 'wash_iron' | 'dry_clean' | 'iron_only';

export type LaundryItemType = 
  | 'shirt' 
  | 'pants' 
  | 'dress' 
  | 'jacket' 
  | 'underwear' 
  | 'socks' 
  | 'bedsheet' 
  | 'towel' 
  | 'blanket'
  | 'other';

export type LaundryOrderStatus = 
  | 'pending'           // Order created, waiting for pickup
  | 'assigned'          // Driver assigned for pickup
  | 'picked_up'         // Clothes picked up from student
  | 'in_cleaning'       // At laundry facility being cleaned
  | 'cleaned'           // Cleaning complete, ready for delivery
  | 'out_for_delivery'  // Driver on the way to deliver
  | 'delivered'         // Delivered to student
  | 'completed'         // Student confirmed receipt
  | 'cancelled';        // Order cancelled

export type LaundryOrderItem = {
  item_type: LaundryItemType;
  quantity: number;
  service_type: LaundryServiceType;
  special_instructions?: string;
  price_per_item: number;
};

export type LaundryPricing = {
  [K in LaundryServiceType]: {
    [I in LaundryItemType]: number;
  };
};

/**
 * Default pricing in ZMW (Zambian Kwacha)
 * Prices are per item
 */
export const DEFAULT_LAUNDRY_PRICING: LaundryPricing = {
  wash_fold: {
    shirt: 15,
    pants: 20,
    dress: 25,
    jacket: 30,
    underwear: 8,
    socks: 5,
    bedsheet: 35,
    towel: 12,
    blanket: 40,
    other: 15,
  },
  wash_iron: {
    shirt: 20,
    pants: 25,
    dress: 35,
    jacket: 40,
    underwear: 10,
    socks: 8,
    bedsheet: 45,
    towel: 15,
    blanket: 50,
    other: 20,
  },
  dry_clean: {
    shirt: 35,
    pants: 40,
    dress: 55,
    jacket: 65,
    underwear: 15,
    socks: 12,
    bedsheet: 60,
    towel: 25,
    blanket: 80,
    other: 35,
  },
  iron_only: {
    shirt: 10,
    pants: 12,
    dress: 15,
    jacket: 18,
    underwear: 5,
    socks: 3,
    bedsheet: 20,
    towel: 8,
    blanket: 25,
    other: 10,
  },
};

export type LaundryOrder = {
  id: string;
  student_id: string;
  pickup_driver_id: string | null;
  delivery_driver_id: string | null;
  status: LaundryOrderStatus;
  items: LaundryOrderItem[];
  total_items: number;
  subtotal: number;
  pickup_fee: number;
  delivery_fee: number;
  total_amount: number;
  currency: string;
  
  // Pickup details
  pickup_address: string;
  pickup_latitude: number;
  pickup_longitude: number;
  pickup_phone: string;
  pickup_notes: string | null;
  preferred_pickup_time: string | null;
  actual_pickup_time: string | null;
  
  // Delivery details
  delivery_address: string | null;
  delivery_latitude: number | null;
  delivery_longitude: number | null;
  delivery_phone: string | null;
  delivery_notes: string | null;
  preferred_delivery_time: string | null;
  actual_delivery_time: string | null;
  
  // Tracking
  special_instructions: string | null;
  images_before: string[];
  images_after: string[];
  student_rating: number | null;
  student_review: string | null;
  
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
  cancelled_reason: string | null;
};

export type LaundryOrderEvent = {
  id: string;
  order_id: string;
  actor_id: string | null;
  from_status: LaundryOrderStatus | null;
  to_status: LaundryOrderStatus;
  note: string | null;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
};

// UI-friendly labels
export const LAUNDRY_SERVICE_LABELS: Record<LaundryServiceType, string> = {
  wash_fold: 'Wash & Fold',
  wash_iron: 'Wash & Iron',
  dry_clean: 'Dry Clean',
  iron_only: 'Iron Only',
};

export const LAUNDRY_ITEM_LABELS: Record<LaundryItemType, string> = {
  shirt: 'Shirt/Top',
  pants: 'Pants/Trousers',
  dress: 'Dress/Skirt',
  jacket: 'Jacket/Coat',
  underwear: 'Underwear',
  socks: 'Socks',
  bedsheet: 'Bedsheet',
  towel: 'Towel',
  blanket: 'Blanket',
  other: 'Other',
};

export const LAUNDRY_STATUS_LABELS: Record<LaundryOrderStatus, string> = {
  pending: 'Pending Pickup',
  assigned: 'Driver Assigned',
  picked_up: 'Picked Up',
  in_cleaning: 'Being Cleaned',
  cleaned: 'Cleaned',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const LAUNDRY_STATUS_COLORS: Record<LaundryOrderStatus, string> = {
  pending: '#FFA500',      // Orange
  assigned: '#4169E1',     // Royal Blue
  picked_up: '#9370DB',    // Medium Purple
  in_cleaning: '#20B2AA',  // Light Sea Green
  cleaned: '#32CD32',      // Lime Green
  out_for_delivery: '#FF69B4', // Hot Pink
  delivered: '#00CED1',    // Dark Turquoise
  completed: '#228B22',    // Forest Green
  cancelled: '#DC143C',    // Crimson
};
