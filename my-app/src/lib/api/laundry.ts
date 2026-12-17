/**
 * Chapa Express Laundry Service API
 * 
 * Functions for managing laundry orders, pickup/delivery, and tracking.
 */

import type { Database } from '@/types/database';
import { supabase } from '@/lib/supabase/client';
import { toAppError } from './errors';
import type { 
  LaundryOrder, 
  LaundryOrderItem, 
  LaundryOrderStatus,
  LaundryOrderEvent 
} from '@/types/laundry';

type LaundryOrderInsert = Database['public']['Tables']['laundry_orders']['Insert'];

export type CreateLaundryOrderInput = {
  items: LaundryOrderItem[];
  pickup_address: string;
  pickup_latitude: number;
  pickup_longitude: number;
  pickup_phone: string;
  pickup_notes?: string;
  preferred_pickup_time?: string;
  delivery_address?: string;
  delivery_latitude?: number;
  delivery_longitude?: number;
  delivery_phone?: string;
  delivery_notes?: string;
  preferred_delivery_time?: string;
  special_instructions?: string;
};

export type UpdateLaundryOrderStatusInput = {
  order_id: string;
  status: LaundryOrderStatus;
  note?: string;
  latitude?: number;
  longitude?: number;
};

export const laundryApi = {
  /**
   * Create a new laundry order
   */
  async createOrder(input: CreateLaundryOrderInput): Promise<LaundryOrder> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw toAppError(null, 'You must be signed in to create an order.');

    // Calculate totals
    const subtotal = input.items.reduce(
      (sum, item) => sum + (item.price_per_item * item.quantity), 
      0
    );
    const total_items = input.items.reduce((sum, item) => sum + item.quantity, 0);
    const pickup_fee = 20; // Fixed pickup fee
    const delivery_fee = input.delivery_address ? 20 : 0;
    const total_amount = subtotal + pickup_fee + delivery_fee;

    const orderData: LaundryOrderInsert = {
      student_id: user.id,
      status: 'pending',
      items: input.items as any,
      total_items,
      subtotal,
      pickup_fee,
      delivery_fee,
      total_amount,
      currency: 'ZMW',
      pickup_address: input.pickup_address,
      pickup_latitude: input.pickup_latitude,
      pickup_longitude: input.pickup_longitude,
      pickup_phone: input.pickup_phone,
      pickup_notes: input.pickup_notes ?? null,
      preferred_pickup_time: input.preferred_pickup_time ?? null,
      delivery_address: input.delivery_address ?? null,
      delivery_latitude: input.delivery_latitude ?? null,
      delivery_longitude: input.delivery_longitude ?? null,
      delivery_phone: input.delivery_phone ?? null,
      delivery_notes: input.delivery_notes ?? null,
      preferred_delivery_time: input.preferred_delivery_time ?? null,
      special_instructions: input.special_instructions ?? null,
      images_before: [],
      images_after: [],
    };

    const { data, error } = await supabase
      .from('laundry_orders')
      .insert(orderData)
      .select()
      .single();

    if (error) throw toAppError(error, 'Could not create laundry order.');
    return data as unknown as LaundryOrder;
  },

  /**
   * Get laundry order by ID
   */
  async getOrder(orderId: string): Promise<LaundryOrder | null> {
    const { data, error } = await supabase
      .from('laundry_orders')
      .select('*')
      .eq('id', orderId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null;
      throw toAppError(error, 'Could not fetch order.');
    }

    return data as unknown as LaundryOrder;
  },

  /**
   * Get all orders for the current student
   */
  async getMyOrders(filters?: {
    status?: LaundryOrderStatus[];
    limit?: number;
    offset?: number;
  }): Promise<LaundryOrder[]> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw toAppError(null, 'You must be signed in.');

    let query = supabase
      .from('laundry_orders')
      .select('*')
      .eq('student_id', user.id)
      .order('created_at', { ascending: false });

    if (filters?.status && filters.status.length > 0) {
      query = query.in('status', filters.status);
    }

    if (filters?.limit) {
      query = query.limit(filters.limit);
    }

    if (filters?.offset) {
      query = query.range(filters.offset, filters.offset + (filters.limit || 20) - 1);
    }

    const { data, error } = await query;

    if (error) throw toAppError(error, 'Could not fetch orders.');
    return (data as unknown as LaundryOrder[]) || [];
  },

  /**
   * Get available orders for drivers (pending pickup)
   */
  async getAvailableOrders(filters?: {
    latitude?: number;
    longitude?: number;
    radius_km?: number;
    limit?: number;
  }): Promise<LaundryOrder[]> {
    let query = supabase
      .from('laundry_orders')
      .select('*')
      .eq('status', 'pending')
      .is('pickup_driver_id', null)
      .order('created_at', { ascending: false });

    if (filters?.limit) {
      query = query.limit(filters.limit);
    }

    const { data, error } = await query;

    if (error) throw toAppError(error, 'Could not fetch available orders.');
    return (data as unknown as LaundryOrder[]) || [];
  },

  /**
   * Get orders assigned to current driver
   */
  async getMyDriverOrders(filters?: {
    status?: LaundryOrderStatus[];
    limit?: number;
  }): Promise<LaundryOrder[]> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw toAppError(null, 'You must be signed in.');

    let query = supabase
      .from('laundry_orders')
      .select('*')
      .or(`pickup_driver_id.eq.${user.id},delivery_driver_id.eq.${user.id}`)
      .order('created_at', { ascending: false });

    if (filters?.status && filters.status.length > 0) {
      query = query.in('status', filters.status);
    }

    if (filters?.limit) {
      query = query.limit(filters.limit);
    }

    const { data, error } = await query;

    if (error) throw toAppError(error, 'Could not fetch driver orders.');
    return (data as unknown as LaundryOrder[]) || [];
  },

  /*
   * Every change below goes through a database function (patch 019). The
   * table itself is read-only to the app: the functions check who is asking
   * and which step comes next, and write the order's history themselves.
   */

  /**
   * Accept a laundry order for pickup (verified riders only).
   */
  async acceptOrder(orderId: string): Promise<LaundryOrder> {
    const { data, error } = await supabase.rpc('laundry_accept_order', { p_order_id: orderId });
    if (error) throw toAppError(error, 'Could not accept order. It may already be assigned.');
    return data as unknown as LaundryOrder;
  },

  /**
   * Move an order one step on (rider), confirm it (student), or set it (staff).
   */
  async updateOrderStatus(input: UpdateLaundryOrderStatusInput): Promise<LaundryOrder> {
    if (input.status === 'cancelled') {
      return this.cancelOrder(input.order_id, input.note ?? '');
    }
    const { data, error } = await supabase.rpc('laundry_update_status', {
      p_order_id: input.order_id,
      p_status: input.status,
      p_note: input.note ?? null,
      p_lat: input.latitude ?? null,
      p_lng: input.longitude ?? null,
    });
    if (error) throw toAppError(error, 'Could not update order status.');
    return data as unknown as LaundryOrder;
  },

  /**
   * Head out with a cleaned order — the rider doing so becomes its delivery
   * rider.
   */
  async assignDeliveryDriver(orderId: string): Promise<LaundryOrder> {
    return this.updateOrderStatus({ order_id: orderId, status: 'out_for_delivery', note: 'Out for delivery' });
  },

  /**
   * Cancel an order (the student before pickup, or staff).
   */
  async cancelOrder(orderId: string, reason: string): Promise<LaundryOrder> {
    const { data, error } = await supabase.rpc('laundry_cancel_order', {
      p_order_id: orderId,
      p_reason: reason || null,
    });
    if (error) throw toAppError(error, 'Could not cancel order.');
    return data as unknown as LaundryOrder;
  },

  /**
   * Rate a completed order
   */
  async rateOrder(
    orderId: string,
    rating: number,
    review?: string
  ): Promise<LaundryOrder> {
    const { data, error } = await supabase.rpc('laundry_rate_order', {
      p_order_id: orderId,
      p_rating: rating,
      p_review: review ?? null,
    });
    if (error) throw toAppError(error, 'Could not submit rating.');
    return data as unknown as LaundryOrder;
  },

  /**
   * Get order history/events
   */
  async getOrderEvents(orderId: string): Promise<LaundryOrderEvent[]> {
    const { data, error } = await supabase
      .from('laundry_order_events')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true });

    if (error) throw toAppError(error, 'Could not fetch order history.');
    return (data as LaundryOrderEvent[]) || [];
  },

  /**
   * Get order statistics for student
   */
  async getStudentStats(): Promise<{
    total_orders: number;
    active_orders: number;
    completed_orders: number;
    total_spent: number;
  }> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw toAppError(null, 'You must be signed in.');

    const { data, error } = await supabase
      .from('laundry_orders')
      .select('status, total_amount')
      .eq('student_id', user.id);

    if (error) throw toAppError(error, 'Could not fetch statistics.');

    const orders = data || [];
    const activeStatuses: LaundryOrderStatus[] = [
      'pending',
      'assigned',
      'picked_up',
      'in_cleaning',
      'cleaned',
      'out_for_delivery',
      'delivered',
    ];

    return {
      total_orders: orders.length,
      active_orders: orders.filter((o) => activeStatuses.includes(o.status as LaundryOrderStatus)).length,
      completed_orders: orders.filter((o) => o.status === 'completed').length,
      total_spent: orders
        .filter((o) => ['completed', 'delivered'].includes(o.status))
        .reduce((sum, o) => sum + (o.total_amount || 0), 0),
    };
  },

  /**
   * Get driver statistics
   */
  async getDriverStats(): Promise<{
    total_pickups: number;
    total_deliveries: number;
    active_jobs: number;
    total_earned: number;
  }> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw toAppError(null, 'You must be signed in.');

    const { data: pickups } = await supabase
      .from('laundry_orders')
      .select('status, pickup_fee')
      .eq('pickup_driver_id', user.id);

    const { data: deliveries } = await supabase
      .from('laundry_orders')
      .select('status, delivery_fee')
      .eq('delivery_driver_id', user.id);

    const activeStatuses: LaundryOrderStatus[] = [
      'assigned',
      'picked_up',
      'out_for_delivery',
    ];

    const pickupOrders = pickups || [];
    const deliveryOrders = deliveries || [];

    return {
      total_pickups: pickupOrders.length,
      total_deliveries: deliveryOrders.length,
      active_jobs: [
        ...pickupOrders.filter((o) => activeStatuses.includes(o.status as LaundryOrderStatus)),
        ...deliveryOrders.filter((o) => activeStatuses.includes(o.status as LaundryOrderStatus)),
      ].length,
      total_earned:
        pickupOrders
          .filter((o) => ['completed', 'delivered'].includes(o.status))
          .reduce((sum, o) => sum + (o.pickup_fee || 0), 0) +
        deliveryOrders
          .filter((o) => ['completed', 'delivered'].includes(o.status))
          .reduce((sum, o) => sum + (o.delivery_fee || 0), 0),
    };
  },
};
