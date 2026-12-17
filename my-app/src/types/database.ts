/**
 * Hand-maintained mirror of supabase/migrations.
 *
 * `Insert`/`Update` shapes are derived from `Row` instead of being spelled out
 * three times per table — the only per-table decision is which columns the
 * database cannot default for you.
 *
 * Regenerate-and-diff with:
 *   npx supabase gen types typescript --project-id <id> --schema public
 */

type Insertable<R, Required extends keyof R = never> = Pick<R, Required> &
  Partial<Omit<R, Required>>;
type Updatable<R> = Partial<R>;

type Table<R, Required extends keyof R = never> = {
  Row: R;
  Insert: Insertable<R, Required>;
  Update: Updatable<R>;
  Relationships: [];
};

export type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

/* -------------------------------------------------------------------------- */
/* Enums                                                                       */
/* -------------------------------------------------------------------------- */

export type PlatformRole = 'user' | 'moderator' | 'admin';

export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

export type JobStatus =
  | 'posted'
  | 'applications'
  | 'worker_selected'
  | 'accepted'
  | 'in_progress'
  | 'completed'
  | 'confirmed'
  | 'rated'
  | 'cancelled'
  | 'expired';

export type ApplicationStatus = 'pending' | 'accepted' | 'rejected' | 'withdrawn';

export type AvailabilityStatus = 'available' | 'busy' | 'unavailable';

export type MessageType = 'text' | 'image' | 'system';

export type PaymentStatus = 'pending' | 'processing' | 'successful' | 'failed' | 'refunded';

export type PaymentMethod = 'mobile_money' | 'bank_transfer' | 'card' | 'cash';

export type ReportTarget = 'user' | 'errand' | 'message' | 'review';

export type ReportReason =
  | 'scam'
  | 'fraud'
  | 'harassment'
  | 'inappropriate_content'
  | 'spam'
  | 'fake_account'
  | 'other';

export type ReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export type RatingRole = 'client' | 'worker';

export type NotificationType =
  | 'application_received'
  | 'application_accepted'
  | 'application_rejected'
  | 'job_started'
  | 'job_completed'
  | 'job_confirmed'
  | 'message_received'
  | 'rating_received'
  | 'payment_update'
  | 'account_update'
  | 'system';

/* -------------------------------------------------------------------------- */
/* Row shapes                                                                  */
/* -------------------------------------------------------------------------- */

export type ProfileRow = {
  id: string;
  full_name: string;
  /** Not selectable for other users — column privileges hide it. */
  phone: string | null;
  /** Not selectable for other users — column privileges hide it. */
  email: string | null;
  avatar_url: string | null;
  bio: string | null;
  city: string | null;
  area: string | null;
  latitude: number | null;
  longitude: number | null;
  role: PlatformRole;
  verification_status: VerificationStatus;
  rating_avg: number;
  rating_count: number;
  errands_posted: number;
  jobs_completed: number;
  is_suspended: boolean;
  suspended_reason: string | null;
  onboarding_completed: boolean;
  /** Alerts for new jobs matching their skills nearby (patch 012). Absent before it runs. */
  job_alerts?: boolean;
  created_at: string;
  updated_at: string;
};

export type CategoryRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon: string;
  color: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
};

export type WorkerProfileRow = {
  id: string;
  user_id: string;
  headline: string | null;
  description: string | null;
  hourly_rate: number | null;
  min_price: number | null;
  currency: string;
  availability: AvailabilityStatus;
  service_radius_km: number;
  is_active: boolean;
  completed_jobs: number;
  response_rate: number;
  created_at: string;
  updated_at: string;
  /** Ratings received as a worker only (patch 013). Absent before it runs. */
  rating_avg?: number;
  rating_count?: number;
};

export type UserSkillRow = {
  id: string;
  user_id: string;
  category_id: string;
  years_experience: number;
  created_at: string;
};

export type ErrandRow = {
  id: string;
  client_id: string;
  category_id: string | null;
  title: string;
  description: string;
  status: JobStatus;
  budget_amount: number | null;
  budget_min: number | null;
  budget_max: number | null;
  currency: string;
  address_label: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  preferred_date: string | null;
  preferred_time: string | null;
  deadline: string | null;
  is_urgent: boolean;
  applications_count: number;
  views_count: number;
  published_at: string;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
  /* patch 010 — set on "Send a parcel" errands only, absent before it runs */
  dropoff_latitude?: number | null;
  dropoff_longitude?: number | null;
  dropoff_label?: string | null;
  parcel_size?: ParcelSize | null;
  delivery_vehicle?: DeliveryVehicle | null;
  delivery_service?: DeliveryService | null;
  delivery_quote_id?: string | null;
  /* patch 004 — quick errand or professional job */
  job_type?: JobKind;
  requires_verified_worker?: boolean;
  estimated_duration_hours?: number | null;
  /* patch 013 — what a professional job asks applicants for */
  requires_cv?: boolean;
  required_qualifications?: string | null;
  min_experience_years?: number | null;
};

export type ErrandImageRow = {
  id: string;
  errand_id: string;
  storage_path: string;
  public_url: string;
  width: number | null;
  height: number | null;
  position: number;
  created_at: string;
};

export type ApplicationRow = {
  id: string;
  errand_id: string;
  worker_id: string;
  message: string | null;
  proposed_price: number | null;
  currency: string;
  status: ApplicationStatus;
  created_at: string;
  updated_at: string;
  /* patch 013 — sent with professional applications */
  cv_path?: string | null;
  cv_file_name?: string | null;
  qualifications?: string | null;
  years_experience?: number | null;
};

export type JobRow = {
  id: string;
  errand_id: string;
  application_id: string | null;
  client_id: string;
  worker_id: string;
  status: JobStatus;
  agreed_price: number | null;
  currency: string;
  accepted_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  cancelled_reason: string | null;
  created_at: string;
  updated_at: string;
};

export type JobEventRow = {
  id: string;
  job_id: string;
  actor_id: string | null;
  from_status: JobStatus | null;
  to_status: JobStatus;
  note: string | null;
  created_at: string;
};

export type ConversationRow = {
  id: string;
  errand_id: string | null;
  job_id: string | null;
  created_by: string;
  last_message_at: string;
  last_message_preview: string | null;
  created_at: string;
};

export type ConversationMemberRow = {
  conversation_id: string;
  user_id: string;
  last_read_at: string;
  joined_at: string;
};

export type MessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string;
  type: MessageType;
  body: string | null;
  image_url: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
};

export type SavedErrandRow = {
  user_id: string;
  errand_id: string;
  created_at: string;
};

export type RatingRow = {
  id: string;
  job_id: string;
  rater_id: string;
  ratee_id: string;
  rated_as: RatingRole;
  stars: number;
  review: string | null;
  created_at: string;
};

export type NotificationRow = {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  data: Json;
  is_read: boolean;
  created_at: string;
};

export type PushTokenRow = {
  id: string;
  user_id: string;
  token: string;
  platform: string;
  device_id: string | null;
  created_at: string;
  updated_at: string;
};

export type PaymentRow = {
  id: string;
  job_id: string;
  client_id: string;
  worker_id: string;
  amount: number;
  currency: string;
  provider: string;
  method: PaymentMethod;
  transaction_reference: string | null;
  status: PaymentStatus;
  failure_reason: string | null;
  metadata: Json;
  created_at: string;
  updated_at: string;
};

export type ReportRow = {
  id: string;
  reporter_id: string;
  target_type: ReportTarget;
  target_id: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  created_at: string;
};

export type VerificationRequestRow = {
  id: string;
  user_id: string;
  document_type: string;
  document_path: string;
  selfie_path: string | null;
  status: VerificationStatus;
  reviewer_id: string | null;
  reviewed_at: string | null;
  notes: string | null;
  created_at: string;
};

/* -------------------------------------------------------------------------- */
/* Marketplace                                                                 */
/* -------------------------------------------------------------------------- */

export type ProductCategoryRow = {
  id: string;
  slug: string;
  name: string;
  icon: string;
  sort_order: number;
  is_active: boolean;
};

export type MarketStoreStatus = 'draft' | 'pending' | 'active' | 'suspended' | 'closed';

export type MarketStoreRow = {
  id: string;
  owner_id: string;
  slug: string;
  name: string;
  description: string;
  logo_url: string | null;
  cover_url: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  city: string | null;
  address_label: string | null;
  latitude: number | null;
  longitude: number | null;
  status: MarketStoreStatus;
  is_open: boolean;
  is_verified: boolean;
  business_hours: Json;
  /* patch 007 */
  business_type?: BusinessType;
  offers_pickup?: boolean;
  offers_delivery?: boolean;
  delivery_fee?: number;
  delivery_radius_km?: number;
  hours_summary?: string | null;
  created_at: string;
  updated_at: string;
};

export type BusinessType =
  | 'shop'
  | 'food'
  | 'services'
  | 'pharmacy'
  | 'hardware'
  | 'fashion'
  | 'electronics'
  | 'wholesale'
  | 'other';

export type ListingType = 'item' | 'quick_sale' | 'service';
export type Fulfilment = 'delivery' | 'pickup';

export type MarketOrderEventRow = {
  id: string;
  order_id: string;
  status: string;
  actor_id: string | null;
  note: string | null;
  created_at: string;
};

export type MarketStoreMemberRow = {
  store_id: string;
  user_id: string;
  role: 'manager' | 'staff';
  created_at: string;
};

export type ProductRow = {
  id: string;
  seller_id: string;
  store_id: string | null;
  category_id: string | null;
  title: string;
  description: string;
  price: number;
  currency: string;
  condition: 'new' | 'like_new' | 'good' | 'fair' | 'for_parts';
  status: 'draft' | 'active' | 'reserved' | 'sold' | 'removed';
  quantity: number;
  is_negotiable: boolean;
  city: string | null;
  address_label: string | null;
  latitude: number | null;
  longitude: number | null;
  views_count: number;
  /* patch 007 */
  listing_type?: ListingType;
  expires_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type ProductImageRow = {
  id: string;
  product_id: string;
  storage_path: string;
  public_url: string;
  position: number;
  created_at: string;
};

export type OrderRow = {
  id: string;
  product_id: string;
  buyer_id: string;
  seller_id: string;
  quantity: number;
  unit_price: number;
  total: number;
  currency: string;
  status: 'pending' | 'confirmed' | 'ready' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';
  delivery_address: string | null;
  delivery_note: string | null;
  /* patch 007 */
  store_id?: string | null;
  fulfilment?: Fulfilment;
  delivery_latitude?: number | null;
  delivery_longitude?: number | null;
  delivery_fee?: number;
  courier_latitude?: number | null;
  courier_longitude?: number | null;
  courier_heading?: number | null;
  courier_updated_at?: string | null;
  ready_at?: string | null;
  dispatched_at?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
};

/** Quick errands vs professional contracts. */
export type JobKind = 'errand' | 'professional';

/* -------------------------------------------------------------------------- */
/* Laundry Service (Chapa Express)                                            */
/* -------------------------------------------------------------------------- */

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
  | 'pending'
  | 'assigned'
  | 'picked_up'
  | 'in_cleaning'
  | 'cleaned'
  | 'out_for_delivery'
  | 'delivered'
  | 'completed'
  | 'cancelled';

export type LaundryOrderRow = {
  id: string;
  student_id: string;
  pickup_driver_id: string | null;
  delivery_driver_id: string | null;
  status: LaundryOrderStatus;
  items: Json; // Array of LaundryOrderItem
  total_items: number;
  subtotal: number;
  pickup_fee: number;
  delivery_fee: number;
  total_amount: number;
  currency: string;
  pickup_address: string;
  pickup_latitude: number;
  pickup_longitude: number;
  pickup_phone: string;
  pickup_notes: string | null;
  preferred_pickup_time: string | null;
  actual_pickup_time: string | null;
  delivery_address: string | null;
  delivery_latitude: number | null;
  delivery_longitude: number | null;
  delivery_phone: string | null;
  delivery_notes: string | null;
  preferred_delivery_time: string | null;
  actual_delivery_time: string | null;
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

export type LaundryOrderEventRow = {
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

/* -------------------------------------------------------------------------- */
/* RPC return shapes                                                           */
/* -------------------------------------------------------------------------- */

export type NearbyErrandRow = {
  id: string;
  client_id: string;
  category_id: string | null;
  title: string;
  description: string;
  status: JobStatus;
  budget_amount: number | null;
  currency: string;
  address_label: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  is_urgent: boolean;
  applications_count: number;
  deadline: string | null;
  published_at: string;
  distance_km: number | null;
  client_name: string;
  client_avatar: string | null;
  client_rating: number;
  client_rating_count: number;
  category_slug: string | null;
  category_name: string | null;
  cover_image: string | null;
};

export type WorkerSearchRow = {
  user_id: string;
  full_name: string;
  avatar_url: string | null;
  headline: string | null;
  description: string | null;
  city: string | null;
  rating_avg: number;
  rating_count: number;
  completed_jobs: number;
  hourly_rate: number | null;
  availability: AvailabilityStatus;
  verification_status: VerificationStatus;
  distance_km: number | null;
  skills: string[];
};

export type PlatformStats = {
  users: number;
  workers: number;
  errands_open: number;
  jobs_active: number;
  jobs_completed: number;
  reports_open: number;
  verifications_pending: number;
  payment_volume: number;
  /* Added by patch 006 — absent until it has been run. */
  users_7d?: number;
  tickets_open?: number;
  suspended?: number;
  revenue_30d?: number;
};

/* -------------------------------------------------------------------------- */
/* Admin operations (patch 006)                                                */
/* -------------------------------------------------------------------------- */

export type AppFeatureKey =
  | 'maintenance_mode'
  | 'new_signups'
  | 'announcement'
  | 'post_errands'
  | 'professional_jobs'
  | 'marketplace'
  | 'laundry'
  | 'payments'
  | 'chat_images'
  | 'voice_search'
  | 'delivery';

/* -------------------------------------------------------------------------- */
/* Delivery pricing (patch 010)                                                */
/* -------------------------------------------------------------------------- */

export type DeliveryVehicle = 'bicycle' | 'motorbike' | 'car' | 'van';
export type DeliveryService = 'standard' | 'pamodzi' | 'scheduled';
export type ParcelSize = 'small' | 'medium' | 'large' | 'bulky';
/** How a Smart Market store charges for delivery. */
export type DeliveryPricingMode = 'flat' | 'calculated' | 'free';

export type DeliverySettingsRow = {
  id: number;
  petrol_price: number;
  diesel_price: number;
  fuel_price_month: string;
  booking_fee: number;
  commission_rate: number;
  busy_cap: number;
  peak_factor: number;
  pamodzi_discount: number;
  scheduled_discount: number;
  extra_stop_fee: number;
  return_trip_rate: number;
  free_wait_minutes: number;
  quote_ttl_minutes: number;
  default_town_factor: number;
  updated_by: string | null;
  updated_at: string;
};

export type DeliveryVehicleRateRow = {
  vehicle: DeliveryVehicle;
  label: string;
  fuel: 'none' | 'petrol' | 'diesel';
  km_per_litre: number | null;
  base_fare: number;
  allowance_short: number;
  allowance_mid: number;
  allowance_long: number;
  per_minute: number;
  minimum_fare: number;
  wait_per_minute: number;
  speed_kmh: number;
  max_km: number | null;
  max_parcel: ParcelSize;
  sort_order: number;
  is_active: boolean;
  updated_at: string;
};

export type DeliveryTownRow = {
  town: string;
  label: string;
  factor: number;
  busy_override: number | null;
  updated_at: string;
};

/** One vehicle's price from quote_delivery(). Unavailable options have no quote_id. */
export type DeliveryOptionRow = {
  quote_id: string | null;
  vehicle: DeliveryVehicle;
  label: string;
  available: boolean;
  reason: string | null;
  distance_km: number;
  duration_min: number;
  eta_min: number;
  base_fare: number;
  distance_fare: number;
  time_fare: number;
  return_fare: number;
  town_factor: number;
  busy_factor: number;
  discount_rate: number;
  minimum_applied: boolean;
  trip_fare: number;
  extras: number;
  booking_fee: number;
  total: number;
  rider_earnings: number;
  platform_fee: number;
  rate_short: number;
  rate_mid: number;
  rate_long: number;
  per_minute: number;
  minimum_fare: number;
  wait_per_minute: number;
  free_wait_minutes: number;
  expires_at: string | null;
};

export type AppFeatureRow = {
  key: AppFeatureKey | (string & {});
  label: string;
  description: string | null;
  category: string;
  enabled: boolean;
  value: { message?: string } & Record<string, Json>;
  updated_by: string | null;
  updated_at: string;
};

export type SupportCategory = 'general' | 'account' | 'payments' | 'safety' | 'bug' | 'other';
export type SupportStatus = 'open' | 'awaiting_user' | 'resolved' | 'closed';
export type SupportPriority = 'low' | 'normal' | 'high' | 'urgent';

export type SupportTicketRow = {
  id: string;
  user_id: string;
  subject: string;
  category: SupportCategory;
  status: SupportStatus;
  priority: SupportPriority;
  assigned_to: string | null;
  last_message_at: string;
  last_message_preview: string | null;
  unread_by_user: boolean;
  unread_by_staff: boolean;
  created_at: string;
  updated_at: string;
};

export type SupportMessageRow = {
  id: string;
  ticket_id: string;
  sender_id: string | null;
  is_staff: boolean;
  body: string;
  created_at: string;
};

export type FinanceSummary = {
  days: number;
  gross: number;
  successful_count: number;
  refunded: number;
  failed_count: number;
  pending_amount: number;
  pending_count: number;
  by_purpose: Record<string, number>;
  by_method: Record<string, number>;
  daily: { day: string; amount: number; count: number }[];
  active_subscribers: number;
  trial_users: number;
  plan: {
    code: string;
    name: string;
    amount: number;
    currency: string;
    period_hours: number;
    trial_days: number;
  } | null;
};

/* -------------------------------------------------------------------------- */
/* Database                                                                    */
/* -------------------------------------------------------------------------- */

export type Database = {
  public: {
    Tables: {
      profiles: Table<ProfileRow, 'id'>;
      categories: Table<CategoryRow, 'slug' | 'name'>;
      worker_profiles: Table<WorkerProfileRow, 'user_id'>;
      user_skills: Table<UserSkillRow, 'user_id' | 'category_id'>;
      errands: Table<ErrandRow, 'client_id' | 'title' | 'description'>;
      errand_images: Table<ErrandImageRow, 'errand_id' | 'storage_path' | 'public_url'>;
      applications: Table<ApplicationRow, 'errand_id' | 'worker_id'>;
      jobs: Table<JobRow, 'errand_id' | 'client_id' | 'worker_id'>;
      job_events: Table<JobEventRow, 'job_id' | 'to_status'>;
      conversations: Table<ConversationRow, 'created_by'>;
      conversation_members: Table<ConversationMemberRow, 'conversation_id' | 'user_id'>;
      messages: Table<MessageRow, 'conversation_id' | 'sender_id'>;
      saved_errands: Table<SavedErrandRow, 'user_id' | 'errand_id'>;
      ratings: Table<RatingRow, 'job_id' | 'rater_id' | 'ratee_id' | 'rated_as' | 'stars'>;
      notifications: Table<NotificationRow, 'user_id' | 'type' | 'title'>;
      push_tokens: Table<PushTokenRow, 'user_id' | 'token'>;
      payments: Table<PaymentRow, 'job_id' | 'client_id' | 'worker_id' | 'amount'>;
      reports: Table<ReportRow, 'reporter_id' | 'target_type' | 'target_id' | 'reason'>;
      verification_requests: Table<
        VerificationRequestRow,
        'user_id' | 'document_type' | 'document_path'
      >;
      product_categories: Table<ProductCategoryRow, 'slug' | 'name'>;
      market_stores: Table<MarketStoreRow, 'owner_id' | 'slug' | 'name'>;
      market_store_members: Table<MarketStoreMemberRow, 'store_id' | 'user_id'>;
      products: Table<ProductRow, 'seller_id' | 'title' | 'description' | 'price'>;
      product_images: Table<ProductImageRow, 'product_id' | 'storage_path' | 'public_url'>;
      orders: Table<OrderRow, 'product_id' | 'buyer_id' | 'seller_id' | 'unit_price' | 'total'>;
      laundry_orders: Table<LaundryOrderRow, 'student_id' | 'items' | 'pickup_address' | 'pickup_phone'>;
      laundry_order_events: Table<LaundryOrderEventRow, 'order_id' | 'to_status'>;
      admin_signup_codes: Table<
        { id: string; code_hash: string; label: string | null; is_active: boolean },
        'code_hash'
      >;
      admin_actions: Table<
        {
          id: string;
          actor_id: string;
          kind: string;
          target_id: string | null;
          note: string | null;
          metadata: Json;
          created_at: string;
        },
        'actor_id' | 'kind'
      >;
      app_features: Table<AppFeatureRow, 'key' | 'label'>;
      market_order_events: Table<MarketOrderEventRow, 'order_id' | 'status'>;
      market_order_codes: Table<{ order_id: string; code: string; created_at: string }, 'order_id' | 'code'>;
      support_tickets: Table<SupportTicketRow, 'user_id' | 'subject'>;
      support_messages: Table<SupportMessageRow, 'ticket_id' | 'body'>;
      delivery_settings: Table<DeliverySettingsRow, 'id'>;
      delivery_vehicle_rates: Table<DeliveryVehicleRateRow, 'vehicle' | 'label'>;
      delivery_towns: Table<DeliveryTownRow, 'town' | 'label'>;
    };
    Views: {
      reviews: {
        Row: RatingRow;
        Relationships: [];
      };
    };
    Functions: {
      my_profile: { Args: Record<string, never>; Returns: ProfileRow };
      contact_info: { Args: { p_user_id: string }; Returns: { phone: string | null; email: string | null }[] };
      is_admin: { Args: { uid?: string }; Returns: boolean };
      distance_km: {
        Args: { lat1: number; lon1: number; lat2: number; lon2: number };
        Returns: number;
      };
      nearby_errands: {
        Args: {
          p_lat?: number | null;
          p_lng?: number | null;
          p_radius_km?: number;
          p_category_ids?: string[] | null;
          p_search?: string | null;
          p_min_budget?: number | null;
          p_max_budget?: number | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: NearbyErrandRow[];
      };
      voice_match_errands: {
        Args: {
          p_lat?: number | null;
          p_lng?: number | null;
          p_radius_km?: number;
          p_category_ids?: string[] | null;
          p_keywords?: string[] | null;
          p_area?: string | null;
          p_min_budget?: number | null;
          p_max_budget?: number | null;
          p_urgent_only?: boolean;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: (NearbyErrandRow & { match_score: number })[];
      };
      search_workers: {
        Args: {
          p_lat?: number | null;
          p_lng?: number | null;
          p_radius_km?: number;
          p_category_ids?: string[] | null;
          p_search?: string | null;
          p_min_rating?: number | null;
          p_verified_only?: boolean;
          p_availability?: AvailabilityStatus | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: WorkerSearchRow[];
      };
      get_or_create_conversation: {
        Args: { p_errand_id: string; p_other_user_id: string };
        Returns: string;
      };
      mark_conversation_read: { Args: { p_conversation_id: string }; Returns: undefined };
      is_conversation_member: {
        Args: { p_conversation_id: string; p_user_id?: string };
        Returns: boolean;
      };
      accept_application: { Args: { p_application_id: string }; Returns: JobRow };
      withdraw_application: { Args: { p_application_id: string }; Returns: ApplicationRow };
      transition_job_status: {
        Args: { p_job_id: string; p_to: JobStatus; p_note?: string | null };
        Returns: JobRow;
      };
      is_valid_job_transition: {
        Args: { p_from: JobStatus; p_to: JobStatus };
        Returns: boolean;
      };
      submit_rating: {
        Args: { p_job_id: string; p_stars: number; p_review?: string | null };
        Returns: RatingRow;
      };
      cancel_errand: { Args: { p_errand_id: string; p_reason?: string | null }; Returns: ErrandRow };
      increment_errand_views: { Args: { p_errand_id: string }; Returns: undefined };
      create_payment_intent: {
        Args: {
          p_job_id: string;
          p_method: PaymentMethod;
          p_provider?: string;
          p_amount?: number | null;
        };
        Returns: PaymentRow;
      };
      claim_admin_role: { Args: { p_code: string }; Returns: ProfileRow };
      /* patch 015 — delivery riders activated with a code */
      my_rider_account: { Args: Record<string, never>; Returns: Json };
      request_rider_account: { Args: { p_vehicle: string }; Returns: Json };
      activate_rider: { Args: { p_code: string }; Returns: Json };
      is_active_rider: { Args: { p_user_id?: string }; Returns: boolean };
      admin_list_riders: { Args: { p_status?: string | null; p_limit?: number }; Returns: Json[] };
      admin_send_rider_code: { Args: { p_user_id: string }; Returns: string };
      admin_set_rider_active: { Args: { p_user_id: string; p_active: boolean }; Returns: undefined };
      /* patch 016 — dispatching riders to delivery requests */
      my_dispatch_state: { Args: Record<string, never>; Returns: Json };
      my_delivery_offer: { Args: Record<string, never>; Returns: Json };
      rider_set_online: { Args: { p_online: boolean; p_lat?: number | null; p_lng?: number | null }; Returns: Json };
      rider_heartbeat: { Args: { p_lat: number; p_lng: number }; Returns: Json };
      respond_delivery_offer: { Args: { p_offer_id: string; p_accept: boolean }; Returns: Json };
      advance_dispatch: { Args: { p_errand_id: string }; Returns: Json };
      /* patch 019 — laundry orders change only through these */
      laundry_accept_order: { Args: { p_order_id: string }; Returns: LaundryOrderRow };
      laundry_update_status: {
        Args: { p_order_id: string; p_status: string; p_note?: string | null; p_lat?: number | null; p_lng?: number | null };
        Returns: LaundryOrderRow;
      };
      laundry_cancel_order: { Args: { p_order_id: string; p_reason?: string | null }; Returns: LaundryOrderRow };
      laundry_rate_order: { Args: { p_order_id: string; p_rating: number; p_review?: string | null }; Returns: LaundryOrderRow };
      my_access_status: { Args: Record<string, never>; Returns: Json };
      has_active_access: { Args: { p_user_id?: string }; Returns: boolean };
      grant_subscription: {
        Args: { p_user_id: string; p_payment_id?: string | null };
        Returns: unknown;
      };
      nearby_errands_by_type: {
        Args: {
          p_job_type?: 'errand' | 'professional';
          p_lat?: number | null;
          p_lng?: number | null;
          p_radius_km?: number;
          p_category_ids?: string[] | null;
          p_search?: string | null;
          p_min_budget?: number | null;
          p_max_budget?: number | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: NearbyErrandRow[];
      };
      browse_products: {
        Args: {
          p_lat?: number | null;
          p_lng?: number | null;
          p_radius_km?: number;
          p_category_ids?: string[] | null;
          p_search?: string | null;
          p_max_price?: number | null;
          p_limit?: number;
          p_offset?: number;
          p_listing_type?: ListingType | null;
        };
        Returns: unknown[];
      };
      place_order: {
        Args: {
          p_product_id: string;
          p_quantity?: number;
          p_delivery_address?: string | null;
          p_delivery_note?: string | null;
          p_fulfilment?: Fulfilment;
          p_delivery_lat?: number | null;
          p_delivery_lng?: number | null;
          p_quote_id?: string | null;
        };
        Returns: unknown;
      };
      quote_delivery: {
        Args: {
          p_pickup_lat: number;
          p_pickup_lng: number;
          p_dropoff_lat: number;
          p_dropoff_lng: number;
          p_distance_km?: number | null;
          p_duration_min?: number | null;
          p_town?: string | null;
          p_parcel_size?: ParcelSize;
          p_service?: DeliveryService;
          p_extra_stops?: number;
          p_return_trip?: boolean;
          p_pickup_label?: string | null;
          p_dropoff_label?: string | null;
        };
        Returns: DeliveryOptionRow[];
      };
      create_delivery_errand: {
        Args: { p_quote_id: string; p_details?: string | null };
        Returns: ErrandRow;
      };
      can_manage_delivery_pricing: { Args: Record<string, never>; Returns: boolean };
      admin_update_delivery_settings: { Args: { p_patch: Json }; Returns: DeliverySettingsRow };
      admin_update_delivery_vehicle: { Args: { p_vehicle: string; p_patch: Json }; Returns: DeliveryVehicleRateRow };
      admin_upsert_delivery_town: {
        Args: { p_town: string; p_factor: number; p_busy_override?: number | null };
        Returns: DeliveryTownRow;
      };
      admin_delete_delivery_town: { Args: { p_town: string }; Returns: undefined };
      update_order_status: {
        Args: { p_order_id: string; p_status: string; p_code?: string | null };
        Returns: unknown;
      };
      update_courier_location: {
        Args: { p_order_id: string; p_lat: number; p_lng: number; p_heading?: number | null };
        Returns: undefined;
      };
      nearby_stores: {
        Args: {
          p_lat?: number | null;
          p_lng?: number | null;
          p_radius_km?: number;
          p_search?: string | null;
          p_business_type?: BusinessType | null;
          p_limit?: number;
        };
        Returns: unknown[];
      };
      increment_product_views: { Args: { p_product_id: string }; Returns: undefined };
      admin_platform_stats: { Args: Record<string, never>; Returns: PlatformStats };
      admin_list_reports: {
        Args: { p_status?: ReportStatus; p_limit?: number };
        Returns: unknown[];
      };
      admin_list_users: {
        Args: { p_search?: string | null; p_limit?: number };
        Returns: unknown[];
      };
      admin_list_verifications: {
        Args: { p_status?: VerificationStatus };
        Returns: unknown[];
      };
      admin_resolve_report: {
        Args: { p_report_id: string; p_action: string; p_note?: string | null };
        Returns: ReportRow;
      };
      admin_review_verification: {
        Args: { p_request_id: string; p_status: VerificationStatus; p_notes?: string | null };
        Returns: undefined;
      };
      admin_set_suspended: {
        Args: { p_user_id: string; p_suspended: boolean; p_reason?: string | null };
        Returns: undefined;
      };

      /* patch 006 */
      is_full_admin: { Args: { uid?: string }; Returns: boolean };
      admin_set_feature: {
        Args: { p_key: string; p_enabled: boolean; p_value?: Json | null };
        Returns: AppFeatureRow;
      };
      admin_finance_summary: { Args: { p_days?: number }; Returns: FinanceSummary };
      admin_list_payments: {
        Args: { p_status?: PaymentStatus | null; p_search?: string | null; p_limit?: number };
        Returns: unknown[];
      };
      admin_update_payment: {
        Args: { p_payment_id: string; p_status: PaymentStatus; p_note?: string | null };
        Returns: PaymentRow;
      };
      admin_grant_access: {
        Args: { p_user_id: string; p_days: number; p_note?: string | null };
        Returns: string;
      };
      admin_update_plan: {
        Args: { p_amount: number; p_trial_days?: number | null };
        Returns: unknown;
      };
      open_support_ticket: {
        Args: { p_subject: string; p_category: string; p_body: string };
        Returns: SupportTicketRow;
      };
      reply_support_ticket: { Args: { p_ticket_id: string; p_body: string }; Returns: SupportMessageRow };
      mark_support_ticket_read: { Args: { p_ticket_id: string }; Returns: undefined };
      admin_update_ticket: {
        Args: {
          p_ticket_id: string;
          p_status?: SupportStatus | null;
          p_priority?: SupportPriority | null;
          p_assign_to_me?: boolean | null;
        };
        Returns: SupportTicketRow;
      };
      admin_list_tickets: {
        Args: { p_status?: SupportStatus | 'active'; p_limit?: number };
        Returns: unknown[];
      };
      admin_set_role: { Args: { p_user_id: string; p_role: PlatformRole }; Returns: ProfileRow };
      admin_broadcast: {
        Args: { p_title: string; p_body: string; p_audience?: 'all' | 'workers' | 'clients' | 'staff' };
        Returns: number;
      };
      admin_list_actions: { Args: { p_limit?: number }; Returns: unknown[] };
      my_inbox: { Args: Record<string, never>; Returns: unknown[] };
      get_or_create_market_conversation: {
        Args: {
          p_other_user_id: string;
          p_product_id?: string | null;
          p_order_id?: string | null;
          p_store_id?: string | null;
        };
        Returns: string;
      };
    };
    Enums: {
      platform_role: PlatformRole;
      verification_status: VerificationStatus;
      job_status: JobStatus;
      application_status: ApplicationStatus;
      availability_status: AvailabilityStatus;
      message_type: MessageType;
      payment_status: PaymentStatus;
      payment_method: PaymentMethod;
      report_target: ReportTarget;
      report_reason: ReportReason;
      report_status: ReportStatus;
      rating_role: RatingRole;
      notification_type: NotificationType;
    };
    CompositeTypes: Record<string, never>;
  };
};
