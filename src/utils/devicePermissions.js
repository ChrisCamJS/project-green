import { api } from '../services/api';

const base64UrlToUint8Array = (base64Url = '') => {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
};

export const isPushSupported = () =>
  typeof window !== 'undefined' &&
  'Notification' in window &&
  'serviceWorker' in navigator &&
  'PushManager' in window;

export const getPushStatus = async () => {
  if (!isPushSupported()) {
    return { supported: false, permission: 'unsupported', subscribed: false };
  }
  const permission = Notification.permission;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return { supported: true, permission, subscribed: Boolean(sub), endpoint: sub?.endpoint || '' };
  } catch {
    return { supported: true, permission, subscribed: false, endpoint: '' };
  }
};

export const enablePushNotifications = async () => {
  if (!isPushSupported()) {
    throw new Error('Push notifications are not supported here. On iPhone/iPad, install the app to your Home Screen first.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notifications are blocked in your browser/device settings.'
        : 'Notification permission was dismissed.'
    );
  }

  const keyRes = await api.getPushPublicKey();
  if (!keyRes?.publicKey) {
    throw new Error('Server push key is unavailable.');
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(keyRes.publicKey),
    });
  }

  const subJson = sub.toJSON();
  return api.subscribePush(subJson);
};

export const disablePushNotifications = async () => {
  if (!isPushSupported()) return { success: true };
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  const endpoint = sub?.endpoint || '';
  if (sub) {
    await sub.unsubscribe();
  }
  return api.unsubscribePush(endpoint);
};
