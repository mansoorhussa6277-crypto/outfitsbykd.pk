export function getOrderStatusBadgeMeta(status: string): {
  label: string;
  tone: 'neutral' | 'success' | 'danger' | 'dark';
} {
  switch (status) {
    case 'placed':
      return { label: 'New', tone: 'dark' };
    case 'confirmed':
      return { label: 'Confirmed', tone: 'success' };
    case 'packed':
      return { label: 'Packed', tone: 'neutral' };
    case 'shipped':
      return { label: 'Shipped', tone: 'neutral' };
    case 'delivered':
      return { label: 'Delivered', tone: 'success' };
    case 'returned':
      return { label: 'Returned', tone: 'danger' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'danger' };
    default:
      return { label: status || 'New', tone: 'neutral' };
  }
}
