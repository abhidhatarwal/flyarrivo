import crypto from 'node:crypto';
import { readStore, writeStore } from '../data/store.mjs';

export function getNotificationProviderStatus() {
  const twilioReady = Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  );
  const resendReady = Boolean(process.env.RESEND_API_KEY);
  return {
    smsProvider: twilioReady ? 'twilio' : 'internal-log',
    emailProvider: resendReady ? 'resend' : 'internal-log',
    smsConfigured: twilioReady,
    emailConfigured: resendReady
  };
}

async function trySendTwilioSms(toPhone, bodyText) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from || !toPhone) return { delivered: false, provider: 'internal-log' };

  try {
    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const form = new URLSearchParams({ To: toPhone, From: from, Body: bodyText });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: form.toString()
    });
    return { delivered: res.ok, provider: 'twilio' };
  } catch {
    return { delivered: false, provider: 'twilio-error' };
  }
}

async function trySendResendEmail(toEmail, subject, textBody) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL || 'Vayora Link <care@vayoralink.live>';
  if (!key || !toEmail) return { delivered: false, provider: 'internal-log' };

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from, to: [toEmail], subject, text: textBody })
    });
    return { delivered: res.ok, provider: 'resend' };
  } catch {
    return { delivered: false, provider: 'resend-error' };
  }
}

export function recordNotification({ userId = null, channel = 'in_app', recipient = '', subject = '', message = '', provider = 'internal-log', delivered = false }) {
  const store = readStore();
  store.notifications = store.notifications || [];
  const item = {
    id: `NTF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    userId,
    channel,
    recipient: String(recipient || ''),
    subject: String(subject || ''),
    message: String(message || ''),
    provider,
    delivered: Boolean(delivered),
    createdAt: new Date().toISOString()
  };
  store.notifications.unshift(item);
  if (store.notifications.length > 200) {
    store.notifications = store.notifications.slice(0, 200);
  }
  writeStore(store);
  return item;
}

export async function dispatchMultiChannelAlert({ userId = null, phone = '', email = '', subject = 'Vayora Link Alert', message = '' }) {
  const results = [];
  if (phone) {
    const smsRes = await trySendTwilioSms(phone, message);
    results.push(
      recordNotification({
        userId,
        channel: 'sms',
        recipient: phone,
        subject,
        message,
        provider: smsRes.provider,
        delivered: smsRes.delivered
      })
    );
  }
  if (email) {
    const emailRes = await trySendResendEmail(email, subject, message);
    results.push(
      recordNotification({
        userId,
        channel: 'email',
        recipient: email,
        subject,
        message,
        provider: emailRes.provider,
        delivered: emailRes.delivered
      })
    );
  }
  if (results.length === 0) {
    results.push(
      recordNotification({
        userId,
        channel: 'in_app',
        recipient: 'account',
        subject,
        message,
        provider: 'internal-log',
        delivered: true
      })
    );
  }
  return results;
}

export function listNotificationsForUser(userId, limit = 25) {
  const store = readStore();
  return (store.notifications || [])
    .filter((n) => !userId || n.userId === userId)
    .slice(0, limit);
}
