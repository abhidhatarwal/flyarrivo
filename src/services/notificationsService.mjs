import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { readStore, writeStore } from '../data/store.mjs';

// Ephemeral non-production inbox used strictly by local automated tests
const localTestMailInbox = new Map();

export function getLastTestInboxCode(recipient) {
  const key = String(recipient || '').trim().toLowerCase();
  return localTestMailInbox.get(key) || null;
}

export function clearTestInbox() {
  localTestMailInbox.clear();
}

function getSmtpConfig() {
  const url = String(process.env.SMTP_URL || '').trim();
  const host = String(process.env.SMTP_HOST || '').trim();
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const from = String(process.env.SMTP_FROM || process.env.RESEND_FROM_EMAIL || user || 'Vayora Link <care@vayoralink.live>').trim();

  if (url) return { url, from };
  if (host && user && pass) return { host, port, user, pass, from };
  return null;
}

export function getNotificationProviderStatus() {
  const twilioReady = Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  );
  const resendReady = Boolean(process.env.RESEND_API_KEY);
  const smtpReady = Boolean(getSmtpConfig());
  return {
    smsProvider: twilioReady ? 'twilio' : 'unconfigured',
    emailProvider: resendReady ? 'resend' : smtpReady ? 'smtp' : 'unconfigured',
    smsConfigured: twilioReady,
    emailConfigured: resendReady || smtpReady
  };
}

async function trySendTwilioSms(toPhone, bodyText) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from || !toPhone) return { delivered: false, provider: 'unconfigured' };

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

async function trySendEmail(toEmail, subject, textBody, htmlBody = '') {
  if (!toEmail) return { delivered: false, provider: 'unconfigured' };

  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    const from = process.env.RESEND_FROM_EMAIL || 'Vayora Link <care@vayoralink.live>';
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from,
          to: [toEmail],
          subject,
          text: textBody,
          ...(htmlBody ? { html: htmlBody } : {})
        })
      });
      return { delivered: res.ok, provider: res.ok ? 'resend' : 'resend-error' };
    } catch {
      return { delivered: false, provider: 'resend-error' };
    }
  }

  const smtp = getSmtpConfig();
  if (smtp) {
    try {
      const transporter = smtp.url
        ? nodemailer.createTransport(smtp.url)
        : nodemailer.createTransport({
            host: smtp.host,
            port: smtp.port,
            secure: smtp.port === 465,
            auth: { user: smtp.user, pass: smtp.pass }
          });
      await transporter.sendMail({
        from: smtp.from,
        to: toEmail,
        subject,
        text: textBody,
        ...(htmlBody ? { html: htmlBody } : {})
      });
      return { delivered: true, provider: 'smtp' };
    } catch {
      return { delivered: false, provider: 'smtp-error' };
    }
  }

  return { delivered: false, provider: 'unconfigured' };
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
    // Redact 6-digit OTPs from stored audit notifications so codes are never exposed via UI logs
    message: String(message || '').replace(/\b\d{6}\b/g, '••••••'),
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

export function stashTestCodeIfLocal(recipient, code) {
  if (!process.env.VERCEL && (process.env.DISABLE_REMOTE_GEO === '1' || process.env.NODE_ENV === 'test')) {
    localTestMailInbox.set(String(recipient || '').trim().toLowerCase(), code);
  }
}

export async function dispatchMultiChannelAlert({ userId = null, phone = '', email = '', subject = 'Vayora Link Alert', message = '', html = '' }) {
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
    const emailRes = await trySendEmail(email, subject, message, html);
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
