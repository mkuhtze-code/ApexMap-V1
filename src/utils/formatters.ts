import { calculateConfiguredGst } from '../lib/commercial';

export const formatNZD = (amount: number): string => {
  return new Intl.NumberFormat('en-NZ', {
    style: 'currency',
    currency: 'NZD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

export const formatNZDWithDecimals = (amount: number): string => {
  return new Intl.NumberFormat('en-NZ', {
    style: 'currency',
    currency: 'NZD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

export const formatDate = (dateString: string): string => {
  try {
    // Date-only values must read the same in every timezone. Without this,
    // a quote valid to 2027-01-12 can print as 11 Jan in a negative offset.
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(dateString);
    const d = isDateOnly ? new Date(`${dateString}T00:00:00`) : new Date(dateString);
    return new Intl.DateTimeFormat('en-NZ', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return dateString;
  }
};

export const formatTimeAgo = (dateString: string): string => {
  try {
    const d = new Date(dateString);
    const now = new Date();
    const diffHours = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60));
    if (diffHours < 1) return 'Just now';
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return 'Yesterday';
    return `${diffDays}d ago`;
  } catch {
    return dateString;
  }
};

export const calculateGST = (subtotal: number): { subtotal: number; gst: number; total: number } => {
  // GST rate comes from company settings (Commercial tab); 15% NZ default.
  return calculateConfiguredGst(subtotal);
};
