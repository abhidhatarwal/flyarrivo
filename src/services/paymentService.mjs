import crypto from 'node:crypto';
import { readStore, writeStore } from '../data/store.mjs';

export function getPaymentGatewayConfig() {
  const razorpayKeyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const razorpaySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  return {
    configured: Boolean(razorpayKeyId && razorpaySecret),
    provider: razorpayKeyId && razorpaySecret ? 'razorpay' : 'vayora-checkout',
    razorpayKeyId: razorpayKeyId || null
  };
}

export function computePoolPayableBreakdown(pool, store, user = null) {
  const myStop =
    pool.stops.find((s) => (user && s.memberUserId === user.id) || s.isPrimaryUser) || pool.stops[0];
  const baseShare = Number(myStop?.fareShare || pool.totalPoolFare || 450);
  const platformFee = 25;
  const gstAmount = Math.round((baseShare + platformFee) * 0.05);
  const totalPaid = baseShare + platformFee + gstAmount;
  const booking = (store.bookings || []).find((b) => b.id === pool.primaryBookingId);
  const soloBench = Number(booking?.fare?.soloBenchmarkFare || totalPaid);
  const savings = Math.max(0, soloBench - totalPaid);
  return { baseShare, platformFee, gstAmount, totalPaid, savings };
}

function userOwnsPool(pool, user) {
  if (!user) return true;
  if (user.role === 'admin') return true;
  return (
    !pool.userId ||
    pool.userId === user.id ||
    (pool.memberUserIds || []).includes(user.id)
  );
}

export async function createPoolPaymentOrder(poolId, paymentMethod = 'upi', user = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (!userOwnsPool(pool, user)) return { error: 'Not authorized.', status: 403 };

  const breakdown = computePoolPayableBreakdown(pool, store, user);
  const gw = getPaymentGatewayConfig();
  const receiptId = `INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  let providerOrderId = `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  let provider = 'vayora-checkout';

  if (gw.configured) {
    const auth = Buffer.from(`${gw.razorpayKeyId}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: breakdown.totalPaid * 100,
        currency: 'INR',
        receipt: receiptId,
        notes: { poolId: pool.id, userId: user?.id || 'guest', method: paymentMethod }
      })
    });
    if (!rzpRes.ok) {
      const msg = await rzpRes.text().catch(() => '');
      return { error: `Payment gateway order error: ${msg || rzpRes.status}`, status: 502 };
    }
    const rzpOrder = await rzpRes.json();
    providerOrderId = rzpOrder.id;
    provider = 'razorpay';
  }

  const paymentRecord = {
    id: `PAY-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    poolId: pool.id,
    userId: user?.id || pool.userId || null,
    provider,
    providerOrderId,
    method: paymentMethod || 'upi',
    receiptId,
    ...breakdown,
    status: 'ORDER_CREATED',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  store.payments = store.payments || [];
  store.payments.unshift(paymentRecord);
  writeStore(store);

  return {
    status: 201,
    data: {
      orderId: providerOrderId,
      paymentRecordId: paymentRecord.id,
      provider,
      razorpayKeyId: gw.razorpayKeyId,
      amountPaise: breakdown.totalPaid * 100,
      currency: 'INR',
      receiptId,
      breakdown
    }
  };
}

export async function verifyAndCapturePayment(poolId, payload = {}, user = null) {
  const store = readStore();
  const pool = store.pools.find((p) => p.id === poolId);
  if (!pool) return { error: `Pool ${poolId} not found.`, status: 404 };
  if (!userOwnsPool(pool, user)) return { error: 'Not authorized.', status: 403 };

  const gw = getPaymentGatewayConfig();
  const orderId = String(payload.orderId || '').trim();
  const paymentId = String(payload.paymentId || `pay_${crypto.randomBytes(5).toString('hex')}`).trim();
  const signature = String(payload.signature || '').trim();
  const method = String(payload.paymentMethod || payload.method || 'upi').trim();

  if (gw.configured && orderId.startsWith('order_')) {
    if (!signature || !paymentId) {
      return { error: 'Payment signature verification failed: missing gateway credentials.', status: 400 };
    }
    const expected = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { error: 'Invalid payment signature.', status: 400 };
    }
  }

  const breakdown = computePoolPayableBreakdown(pool, store, user);
  const receiptId = `INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const paidAt = new Date().toISOString();

  pool.payment = {
    status: 'PAID',
    method,
    provider: gw.configured && orderId.startsWith('order_') ? 'razorpay' : 'vayora-checkout',
    orderId: orderId || null,
    providerPaymentId: paymentId,
    ...breakdown,
    receiptId,
    paidAt
  };
  pool.events = [
    ...(pool.events || []),
    {
      timestamp: paidAt,
      message: `Fare settled via ${method.toUpperCase()} · Receipt ${receiptId} (₹${breakdown.totalPaid}).`
    }
  ];
  pool.updatedAt = paidAt;

  store.payments = store.payments || [];
  const existingIdx = orderId
    ? store.payments.findIndex((p) => p.providerOrderId === orderId)
    : -1;
  const record = {
    id: existingIdx >= 0 ? store.payments[existingIdx].id : `PAY-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    poolId: pool.id,
    userId: user?.id || pool.userId || null,
    provider: pool.payment.provider,
    providerOrderId: orderId || null,
    providerPaymentId: paymentId,
    method,
    receiptId,
    ...breakdown,
    status: 'PAID',
    paidAt,
    createdAt: existingIdx >= 0 ? store.payments[existingIdx].createdAt : paidAt,
    updatedAt: paidAt
  };
  if (existingIdx >= 0) store.payments[existingIdx] = record;
  else store.payments.unshift(record);

  writeStore(store);
  return { status: 200, data: pool };
}

export async function processBookingCancellationRefund(booking, pool, store) {
  if (!pool || pool.payment?.status !== 'PAID') {
    return { refunded: false, refundAmount: 0, cancellationFee: 0, status: 'NO_PAYMENT' };
  }

  const totalPaid = Number(pool.payment.totalPaid || 0);
  // Cancellation SLA: full refund before dispatch/trip start, ₹99 fee after driver assignment
  const cancellationFee = pool.dispatch && pool.trip?.stage !== 'PRE_LANDING' ? Math.min(99, totalPaid) : 0;
  const refundAmount = Math.max(0, totalPaid - cancellationFee);
  const gw = getPaymentGatewayConfig();
  let refundId = `RFND-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  if (gw.configured && pool.payment.providerPaymentId?.startsWith('pay_')) {
    try {
      const auth = Buffer.from(`${gw.razorpayKeyId}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
      const rzpRes = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(pool.payment.providerPaymentId)}/refund`,
        {
          method: 'POST',
          headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount: refundAmount * 100, notes: { bookingId: booking.id } })
        }
      );
      if (rzpRes.ok) {
        const json = await rzpRes.json();
        refundId = json.id || refundId;
      }
    } catch {
      // keep audit refund record pending retry
    }
  }

  pool.payment.refundStatus = refundAmount > 0 ? 'REFUND_INITIATED' : 'ZERO_REFUND';
  pool.payment.refundAmount = refundAmount;
  pool.payment.cancellationFee = cancellationFee;
  pool.payment.refundId = refundId;
  pool.payment.refundedAt = new Date().toISOString();
  pool.events = [
    ...(pool.events || []),
    {
      timestamp: pool.payment.refundedAt,
      message: `Cancellation processed · Refund ₹${refundAmount} (Fee ₹${cancellationFee}, Ref ${refundId}).`
    }
  ];

  store.payments = store.payments || [];
  const payRec = store.payments.find((p) => p.poolId === pool.id && p.status === 'PAID');
  if (payRec) {
    payRec.refundStatus = pool.payment.refundStatus;
    payRec.refundAmount = refundAmount;
    payRec.refundId = refundId;
    payRec.updatedAt = pool.payment.refundedAt;
  }

  return {
    refunded: refundAmount > 0,
    refundAmount,
    cancellationFee,
    refundId,
    status: pool.payment.refundStatus
  };
}
