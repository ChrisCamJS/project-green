// Lightweight Google Drive Picker helper using the non-sensitive `drive.file` scope.
// Requires VITE_GOOGLE_CLIENT_ID and VITE_GOOGLE_API_KEY in .env (HTTP-referrer restricted).

const GAPI_SCRIPT_SRC = 'https://apis.google.com/js/api.js';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';
const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const SUPPORTED_MIME_TYPES = [
  'application/vnd.google-apps.document',
  'application/vnd.google-apps.spreadsheet',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'text/plain',
  'text/markdown',
  'text/csv',
  'image/jpeg',
  'image/png',
  'image/webp',
].join(',');

let cachedAccessToken = null;
let cachedTokenExpiresAt = 0;

export const isGoogleDrivePickerConfigured = () => {
  const clientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  const apiKey = String(import.meta.env.VITE_GOOGLE_API_KEY || '').trim();
  return Boolean(clientId && apiKey);
};

const loadExternalScript = (src) =>
  new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      script.dataset.loaded = 'true';
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });

const ensurePickerLoaded = async () => {
  await loadExternalScript(GAPI_SCRIPT_SRC);
  if (window.google?.picker) return;
  await new Promise((resolve, reject) => {
    if (!window.gapi?.load) {
      reject(new Error('Google Picker library failed to initialize.'));
      return;
    }
    window.gapi.load('picker', {
      callback: () => resolve(),
      onerror: () => reject(new Error('Failed to load Google Picker module.')),
      timeout: 8000,
      ontimeout: () => reject(new Error('Timed out loading Google Picker.')),
    });
  });
};

const requestDriveAccessToken = async (clientId) => {
  if (cachedAccessToken && Date.now() < cachedTokenExpiresAt - 60_000) {
    return cachedAccessToken;
  }
  await loadExternalScript(GIS_SCRIPT_SRC);
  if (!window.google?.accounts?.oauth2?.initTokenClient) {
    throw new Error('Google Identity Services failed to initialize.');
  }

  return new Promise((resolve, reject) => {
    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_FILE_SCOPE,
      callback: (response) => {
        if (response?.error) {
          reject(
            new Error(
              response.error === 'popup_closed_by_user' || response.error === 'access_denied'
                ? 'Google Drive access was cancelled.'
                : `Google Drive authorization failed: ${response.error}`
            )
          );
          return;
        }
        if (!response?.access_token) {
          reject(new Error('No Google Drive access token received.'));
          return;
        }
        cachedAccessToken = response.access_token;
        const expiresInSec = Number(response.expires_in) || 3500;
        cachedTokenExpiresAt = Date.now() + expiresInSec * 1000;
        resolve(response.access_token);
      },
      error_callback: (err) => {
        if (err?.type === 'popup_closed') {
          reject(new Error('Google Drive sign-in popup was closed.'));
        } else {
          reject(new Error('Could not open Google Drive authorization popup.'));
        }
      },
    });

    tokenClient.requestAccessToken({ prompt: cachedAccessToken ? '' : 'consent' });
  });
};

/**
 * Opens Google's native Drive Picker popup and resolves to:
 * { fileId, name, mimeType, url, accessToken } — or null if the user cancels.
 */
export const openGoogleDrivePicker = async () => {
  const clientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  const apiKey = String(import.meta.env.VITE_GOOGLE_API_KEY || '').trim();

  if (!clientId) {
    throw new Error('Google Client ID (VITE_GOOGLE_CLIENT_ID) is not configured.');
  }
  if (!apiKey) {
    throw new Error(
      'Google Picker API key (VITE_GOOGLE_API_KEY) is not set yet. You can still paste a shareable link below.'
    );
  }

  const [, accessToken] = await Promise.all([
    ensurePickerLoaded(),
    requestDriveAccessToken(clientId),
  ]);

  const pickerApi = window.google?.picker;
  if (!pickerApi) {
    throw new Error('Google Picker is unavailable.');
  }

  return new Promise((resolve, reject) => {
    try {
      const docsView = new pickerApi.DocsView(pickerApi.ViewId.DOCS)
        .setIncludeFolders(true)
        .setSelectFolderEnabled(false)
        .setMimeTypes(SUPPORTED_MIME_TYPES);

      const picker = new pickerApi.PickerBuilder()
        .setTitle('Select a recipe file or photo from Google Drive')
        .addView(docsView)
        .addView(pickerApi.ViewId.DOCS_IMAGES)
        .setOAuthToken(accessToken)
        .setDeveloperKey(apiKey)
        .setOrigin(window.location.origin)
        .setCallback((data) => {
          if (data.action === pickerApi.Action.PICKED && Array.isArray(data.docs) && data.docs[0]) {
            const doc = data.docs[0];
            resolve({
              fileId: doc.id,
              name: doc.name || '',
              mimeType: doc.mimeType || '',
              url: doc.url || '',
              accessToken,
            });
          } else if (data.action === pickerApi.Action.CANCEL) {
            resolve(null);
          }
        })
        .build();

      picker.setVisible(true);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Failed to open Google Drive Picker.'));
    }
  });
};
