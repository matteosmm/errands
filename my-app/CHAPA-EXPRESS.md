# Chapa Express Laundry Service

**Chapa Express** is a campus laundry pickup and delivery service integrated into the Errands app. Students can order laundry service, and delivery workers pick up clothes, have them cleaned, and return them.

## Features

### For Students

- **Easy Ordering**: Select items (shirts, pants, dresses, etc.) and service types (wash & fold, wash & iron, dry clean, iron only)
- **Live Pricing**: See real-time price calculations as you add items
- **Pickup & Delivery**: Schedule pickup times and optional delivery service
- **Order Tracking**: Track your order through every stage from pickup to delivery
- **Order History**: View past orders and statistics
- **Ratings**: Rate completed orders

### For Drivers/Workers

- **Available Orders**: Browse pending orders waiting for pickup
- **Accept Orders**: Accept pickup jobs with clear address and contact info
- **Navigation**: One-tap navigation to pickup/delivery locations
- **Call Customer**: Direct calling from the app
- **Status Updates**: Update order status (picked up, delivered)
- **Earnings Tracking**: Track pickups, deliveries, and total earnings

## User Flows

### Student Flow

1. **Create Order** (`/laundry/new`)
   - Select items and quantities
   - Choose service types for each item
   - Enter pickup address and phone
   - Optionally add delivery details
   - Review total and submit

2. **Track Order** (`/laundry`)
   - View all orders with filters (Active, Completed, Cancelled)
   - See order statistics (total orders, active, completed, total spent)

3. **View Details** (`/laundry/[id]`)
   - See order status and progress
   - View item breakdown
   - Track pickup/delivery times
   - Cancel order (if still pending/assigned)
   - Confirm receipt when delivered

### Driver Flow

1. **Browse Available Orders** (`/laundry/driver`)
   - View orders waiting for pickup
   - See pickup location, item count, and fee
   - Accept orders

2. **Manage Active Orders** (`/laundry/driver/[id]`)
   - View pickup/delivery location
   - Call customer
   - Navigate to location
   - View item checklist
   - Read special instructions
   - Update status (confirm pickup/delivery)
   - Track earnings per order

## Pricing Structure

All prices are in Zambian Kwacha (ZMW):

### Service Types

| Service Type | Description |
|-------------|-------------|
| Wash & Fold | Basic washing and folding |
| Wash & Iron | Washing with professional ironing |
| Dry Clean | Professional dry cleaning |
| Iron Only | Ironing only, no washing |

### Sample Pricing (per item)

| Item | Wash & Fold | Wash & Iron | Dry Clean | Iron Only |
|------|-------------|-------------|-----------|-----------|
| Shirt | K15 | K20 | K35 | K10 |
| Pants | K20 | K25 | K40 | K12 |
| Dress | K25 | K35 | K55 | K15 |
| Bedsheet | K35 | K45 | K60 | K20 |

### Fees

- **Pickup Fee**: K20 (fixed)
- **Delivery Fee**: K20 (optional)

### Total Calculation

```
Total = (Sum of all items) + Pickup Fee + Delivery Fee
```

## Order Status Flow

```
pending → assigned → picked_up → in_cleaning → cleaned → out_for_delivery → delivered → completed
                                                                                           
                                        cancelled (can cancel from pending/assigned)
```

### Status Descriptions

1. **Pending**: Order created, waiting for driver
2. **Assigned**: Driver accepted pickup
3. **Picked Up**: Clothes collected from student
4. **In Cleaning**: Being cleaned at facility
5. **Cleaned**: Cleaning complete, ready for delivery
6. **Out for Delivery**: Driver delivering clean clothes
7. **Delivered**: Delivered to student
8. **Completed**: Student confirmed receipt
9. **Cancelled**: Order cancelled

## Database Schema

### Tables

#### `laundry_orders`
- `id` - UUID primary key
- `student_id` - Foreign key to profiles
- `pickup_driver_id` - Foreign key to profiles (driver who picks up)
- `delivery_driver_id` - Foreign key to profiles (driver who delivers)
- `status` - Order status enum
- `items` - JSONB array of order items
- `total_items` - Total item count
- `subtotal` - Items subtotal
- `pickup_fee` - Pickup fee
- `delivery_fee` - Delivery fee
- `total_amount` - Final total
- Pickup details (address, location, phone, notes, times)
- Delivery details (address, location, phone, notes, times)
- Special instructions
- Images before/after
- Student rating and review
- Timestamps

#### `laundry_order_events`
- `id` - UUID primary key
- `order_id` - Foreign key to laundry_orders
- `actor_id` - User who triggered the event
- `from_status` - Previous status
- `to_status` - New status
- `note` - Optional note
- `latitude/longitude` - Location when event occurred
- `created_at` - Timestamp

## API Functions

All API functions are in `src/lib/api/laundry.ts`:

### Student APIs
- `createOrder(input)` - Create new laundry order
- `getOrder(orderId)` - Get order by ID
- `getMyOrders(filters)` - Get student's orders with filters
- `cancelOrder(orderId, reason)` - Cancel an order
- `updateOrderStatus(input)` - Update order status
- `rateOrder(orderId, rating, review)` - Rate completed order
- `getStudentStats()` - Get student statistics

### Driver APIs
- `getAvailableOrders(filters)` - Get orders available for pickup
- `getMyDriverOrders(filters)` - Get driver's assigned orders
- `acceptOrder(orderId)` - Accept an order for pickup
- `assignDeliveryDriver(orderId)` - Assign delivery driver
- `updateOrderStatus(input)` - Update order status
- `getDriverStats()` - Get driver earnings and statistics

### Shared APIs
- `getOrderEvents(orderId)` - Get order history/timeline
- `logOrderEvent(input)` - Log status change event

## File Structure

```
src/
├── app/
│   └── laundry/
│       ├── _layout.tsx          # Navigation layout
│       ├── index.tsx            # Orders list (student view)
│       ├── new.tsx              # Create order form
│       ├── [id].tsx             # Order detail (student view)
│       ├── driver.tsx           # Driver dashboard
│       └── driver/
│           └── [id].tsx         # Driver order management
├── lib/
│   └── api/
│       └── laundry.ts           # API functions
└── types/
    ├── laundry.ts               # Type definitions and constants
    └── database.ts              # Database type additions
```

## Navigation Integration

### Home Screen
- Added "Chapa Express" quick action card with laundry icon

### Profile Screen
- Added "Chapa Express Laundry" link at top of profile links

### Direct Access
- URL: `/laundry` - Student orders view
- URL: `/laundry/new` - Create new order
- URL: `/laundry/driver` - Driver dashboard

## Future Enhancements

Potential improvements for the laundry service:

1. **Real-time Tracking**: Live GPS tracking of driver location
2. **Push Notifications**: Status update notifications
3. **Photo Verification**: Before/after photos of laundry
4. **Recurring Orders**: Schedule weekly laundry pickups
5. **Loyalty Program**: Discounts for regular customers
6. **Driver Ratings**: Allow students to rate drivers
7. **Multiple Locations**: Support multiple dorms/buildings
8. **Payment Integration**: Online payment processing
9. **Promo Codes**: Discount codes and referral system
10. **Laundry Facility Dashboard**: Admin view for cleaning facility

## Support

For issues or questions about the Chapa Express laundry service:
- Check order status in `/laundry`
- Contact driver via phone button in app
- View order history for past orders
- Cancel orders before pickup if needed

---

**Note**: This is a campus service designed for student convenience. Ensure all addresses are accurate and phones are reachable for smooth pickup and delivery.
