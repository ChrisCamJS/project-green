// src/components/GoogleSignInButton.jsx
import React, { useEffect, useRef, useState } from 'react';

const GSI_SRC = 'https://accounts.google.com/gsi/client';

function loadGoogleScript() {
    if (window.google?.accounts?.id) {
        return Promise.resolve();
    }
    const existing = document.querySelector(`script[src="${GSI_SRC}"]`);
    if (existing) {
        return new Promise((resolve, reject) => {
            existing.addEventListener('load', resolve, { once: true });
            existing.addEventListener('error', reject, { once: true });
        });
    }
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = GSI_SRC;
        script.async = true;
        script.defer = true;
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
    });
}

export default function GoogleSignInButton({ onCredential, onError, text = 'continue_with', disabled = false }) {
    const btnRef = useRef(null);
    const onCredentialRef = useRef(onCredential);
    const onErrorRef = useRef(onError);
    const [ready, setReady] = useState(false);

    onCredentialRef.current = onCredential;
    onErrorRef.current = onError;

    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

    useEffect(() => {
        if (!clientId) return undefined;
        let cancelled = false;

        loadGoogleScript()
            .then(() => {
                if (cancelled || !btnRef.current || !window.google?.accounts?.id) return;
                const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

                window.google.accounts.id.initialize({
                    client_id: clientId,
                    callback: (response) => {
                        if (response?.credential) {
                            onCredentialRef.current?.(response.credential);
                        } else {
                            onErrorRef.current?.('Google sign-in did not return a credential.');
                        }
                    },
                });

                btnRef.current.innerHTML = '';
                window.google.accounts.id.renderButton(btnRef.current, {
                    theme: isDark ? 'filled_black' : 'outline',
                    size: 'large',
                    text,
                    shape: 'pill',
                    width: Math.min(340, Math.max(240, btnRef.current.offsetWidth || 300)),
                });
                setReady(true);
            })
            .catch(() => {
                if (!cancelled) {
                    onErrorRef.current?.('Could not load Google Sign-In. Please try again.');
                }
            });

        return () => {
            cancelled = true;
        };
    }, [clientId, text]);

    if (!clientId) return null;

    return (
        <div
            style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                width: '100%',
                marginTop: '12px',
                opacity: disabled ? 0.6 : 1,
                pointerEvents: disabled ? 'none' : 'auto',
            }}
        >
            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    width: '100%',
                    marginBottom: '12px',
                    fontSize: '0.8rem',
                    opacity: 0.7,
                }}
            >
                <span style={{ flex: 1, height: '1px', background: 'currentColor', opacity: 0.25 }} />
                <span>OR</span>
                <span style={{ flex: 1, height: '1px', background: 'currentColor', opacity: 0.25 }} />
            </div>
            <div
                ref={btnRef}
                style={{
                    display: 'flex',
                    justifyContent: 'center',
                    width: '100%',
                    minHeight: ready ? 'auto' : '40px',
                }}
            />
        </div>
    );
}
