/**
 * Domain models the UI works with. These sit slightly above the raw database
 * rows: they carry the joins the screens actually need (client summary, cover
 * image, distance) so components never assemble data themselves.
 */

import type {
  ApplicationRow,
  ApplicationStatus,
  AvailabilityStatus,
  CategoryRow,
  ConversationRow,
  ErrandImageRow,
  ErrandRow,
  JobRow,
  JobStatus,
  MessageRow,
  NotificationRow,
  PaymentMethod,
  PaymentRow,
  ProfileRow,
  RatingRow,
  VerificationStatus,
  WorkerProfileRow,
} from './database';

export type Category = CategoryRow;
export type Profile = ProfileRow;
export type WorkerProfile = WorkerProfileRow;
export type ErrandImage = ErrandImageRow;
export type Job = JobRow;
export type Payment = PaymentRow;
export type AppNotification = NotificationRow;

/** The subset of a profile that is safe to render for any other user. */
export type PublicProfile = {
  id: string;
  full_name: string;
  avatar_url: string | null;
  city: string | null;
  bio: string | null;
  rating_avg: number;
  rating_count: number;
  jobs_completed: number;
  errands_posted: number;
  verification_status: VerificationStatus;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
};

export type Errand = ErrandRow & {
  client: PublicProfile | null;
  category: Category | null;
  images: ErrandImage[];
  distance_km: number | null;
  is_saved: boolean;
};

/** Lightweight shape used by feed and map lists. */
export type ErrandSummary = {
  id: string;
  title: string;
  description: string;
  status: JobStatus;
  budget_amount: number | null;
  currency: string;
  city: string | null;
  address_label: string | null;
  latitude: number | null;
  longitude: number | null;
  distance_km: number | null;
  is_urgent: boolean;
  applications_count: number;
  deadline: string | null;
  published_at: string;
  cover_image: string | null;
  category_name: string | null;
  category_slug: string | null;
  client: {
    id: string;
    full_name: string;
    avatar_url: string | null;
    rating_avg: number;
    rating_count: number;
  };
};

export type Application = ApplicationRow & {
  worker: PublicProfile | null;
  worker_profile: WorkerProfile | null;
  errand: Pick<ErrandRow, 'id' | 'title' | 'status' | 'budget_amount' | 'currency' | 'client_id'> | null;
};

export type JobWithParties = Job & {
  errand: Pick<ErrandRow, 'id' | 'title' | 'description' | 'address_label' | 'city'> | null;
  client: PublicProfile | null;
  worker: PublicProfile | null;
  my_rating: RatingRow | null;
};

export type WorkerSummary = {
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

export type ConversationSummary = ConversationRow & {
  other_user: PublicProfile | null;
  errand_title: string | null;
  unread_count: number;
  /** The other member's read watermark — what "Seen" ticks are drawn from. */
  other_last_read_at?: string | null;
  /* Smart Market chats (patch 008): what the conversation is about. */
  product_id?: string | null;
  order_id?: string | null;
  store_id?: string | null;
};

export type Message = MessageRow & {
  sender: Pick<PublicProfile, 'id' | 'full_name' | 'avatar_url'> | null;
  /** Set while an optimistic message is still in flight. */
  pending?: boolean;
  failed?: boolean;
  /** On-device file shown while an image message uploads. */
  localUri?: string;
};

export type Review = RatingRow & {
  rater: Pick<PublicProfile, 'id' | 'full_name' | 'avatar_url'> | null;
};

/* -------------------------------------------------------------------------- */
/* Inputs                                                                      */
/* -------------------------------------------------------------------------- */

export type LatLng = { latitude: number; longitude: number };

export type PlaceSelection = LatLng & {
  label: string;
  city?: string | null;
};

export type CreateErrandInput = {
  title: string;
  description: string;
  categoryId: string | null;
  budgetAmount: number | null;
  budgetMin: number | null;
  budgetMax: number | null;
  place: PlaceSelection | null;
  preferredDate: string | null;
  preferredTime: string | null;
  isUrgent: boolean;
  /** Local file URIs picked on device; uploaded during publish. */
  imageUris: string[];
  /** A quick errand, or a professional job that hires on CV and qualifications. */
  jobType: 'errand' | 'professional';
  /* Professional jobs only */
  requiredQualifications: string;
  minExperienceYears: number | null;
  requiresCv: boolean;
  requiresVerifiedWorker: boolean;
};

/** A CV picked on the device, ready to upload. */
export type PickedDocument = {
  uri: string;
  name: string;
  mimeType: string | null;
  size: number | null;
  /** The web picker hands over the File itself. */
  file?: Blob;
};

export type ErrandFilters = {
  search: string;
  categoryIds: string[];
  radiusKm: number;
  minBudget: number | null;
  maxBudget: number | null;
};

export type WorkerFilters = {
  search: string;
  categoryIds: string[];
  radiusKm: number;
  minRating: number | null;
  verifiedOnly: boolean;
  availability: AvailabilityStatus | null;
};

export type ApplyInput = {
  errandId: string;
  message: string;
  proposedPrice: number | null;
  /* Professional jobs (patch 013) */
  qualifications?: string;
  yearsExperience?: number | null;
  cv?: PickedDocument | null;
};

export type PaymentRequest = {
  jobId: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  /** Mobile-money MSISDN or bank reference, never card data. */
  accountReference?: string;
};

export type { ApplicationStatus, AvailabilityStatus, JobStatus, VerificationStatus };
