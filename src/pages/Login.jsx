import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import styles from './Login.module.css';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { consumeLoginRedirect } from '../utils/authRedirect';
import { showAlert } from '../utils/alertModal';
import GoogleSignInButton from '../components/GoogleSignInButton';

const Login = () => {
    // Grabbing the login dispatcher from AuthContext
    const { login } = useAuth();
    
    // State to hold user input (pre-fill remembered email if user previously opted in)
    const [credentials, setCredentials] = useState(() => ({
        email: localStorage.getItem('vault_remember_email') || '',
        password: ''
    }));
    const [rememberMe, setRememberMe] = useState(() => Boolean(localStorage.getItem('vault_remember_email')));
    const [showPassword, setShowPassword] = useState(false);
    
    // State for catching and displaying validation or server errors
    const [error, setError] = useState('');
    const [unverifiedEmail, setUnverifiedEmail] = useState('');
    const [resendBusy, setResendBusy] = useState(false);
    const [resendMsg, setResendMsg] = useState('');

    // Navigation hook to redirect the user after a successful vault unlock
    const navigate = useNavigate();
    const location = useLocation();

    // Handler to update local state dynamically as the user types
    const handleChange = (e) => {
        const { name, value } = e.target;
        setCredentials(prev => ({ ...prev, [name]: value }));
    };

    // Handle click submission for the login form
    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setUnverifiedEmail('');
        setResendMsg('');

        // Basic front-end validation check
        if (!credentials.email || !credentials.password) {
            setError("Both fields are required.");
            return;
        }

        try {
            // Send credentials to the PHP backend via our api wrapper
            const response = await api.login({ ...credentials, rememberMe });

            if (response.success) {
                if (rememberMe) {
                    localStorage.setItem('vault_remember_email', credentials.email.trim());
                } else {
                    localStorage.removeItem('vault_remember_email');
                }
                // Save user data to context
                login(response.user);
                
                const isAdmin = response.user.is_admin === 1 || response.user.is_admin === '1' || response.user.is_admin === true;
                const identifier = response.user.username;
                
                await showAlert(isAdmin 
                    ? `Welcome back, ${identifier} => You're wielding Admin privileges!` 
                    : `Welcome back to the vault, ${identifier}!`
                );
                
                const redirectTarget = consumeLoginRedirect(location);
                navigate(redirectTarget || (isAdmin ? '/admin' : '/'), { replace: true });
            } else {
                setError(response.message || 'Login failed.');
            }
        } catch (err) {
            const msg = err.message || 'Login failed. Are you entirely sure you belong in the vault?';
            setError(msg);
            if (msg.toLowerCase().includes('verify your email')) {
                setUnverifiedEmail(credentials.email.trim());
            }
            console.error('Login error:', err);
        }
    };

    const handleResendVerification = async () => {
        if (!unverifiedEmail || resendBusy) return;
        setResendBusy(true);
        setResendMsg('');
        try {
            const res = await api.resendVerification(unverifiedEmail);
            setResendMsg(res.message || 'Verification email resent!');
        } catch (err) {
            setError(err.message || 'Failed to resend verification email.');
        } finally {
            setResendBusy(false);
        }
    };

    const handleGoogleCredential = async (credential) => {
        setError('');
        setUnverifiedEmail('');
        setResendMsg('');
        try {
            const response = await api.googleAuth(credential);
            if (response.success && response.user) {
                login(response.user);
                const isAdmin = response.user.is_admin === 1 || response.user.is_admin === '1' || response.user.is_admin === true;
                await showAlert(
                    response.message || `Welcome to The Veggie Vault, ${response.user.username}!`
                );
                const redirectTarget = consumeLoginRedirect(location);
                navigate(redirectTarget || (isAdmin ? '/admin' : '/'), { replace: true });
            } else {
                setError(response.message || 'Google sign-in failed.');
            }
        } catch (err) {
            setError(err.message || 'Google sign-in failed.');
        }
    };

    return (
        <div className={styles.loginContainer}>
            <div className={styles.loginCard}>
                <h2>Vault Access</h2>
                <p>Authorized personnel only.</p>
                
                {/* Conditionally render error messages if they pop up */}
                {error && <div className={styles.errorMessage}>{error}</div>}
                {resendMsg && <div className={styles.successMessage}>{resendMsg}</div>}
                {unverifiedEmail && (
                    <button
                        type="button"
                        onClick={handleResendVerification}
                        disabled={resendBusy}
                        className={styles.loginButton}
                        style={{ marginBottom: '1rem' }}
                    >
                        {resendBusy ? 'Sending...' : 'Resend Verification Email'}
                    </button>
                )}

                <form onSubmit={handleSubmit} className={styles.loginForm}>
                    <div className={styles.formGroup}>
                        <label htmlFor="email">Email</label>
                        <input 
                            type="text" 
                            id="email"
                            name="email" 
                            value={credentials.email}
                            onChange={handleChange}
                            autoComplete="email"
                            placeholder="Enter your email address"
                        />
                    </div>

                    <div className={styles.formGroup}>
                        <label htmlFor="password">Password</label>
                        <div className={styles.passwordWrapper}>
                            <input 
                                type={showPassword ? 'text' : 'password'} 
                                id="password"
                                name="password" 
                                value={credentials.password}
                                onChange={handleChange}
                                autoComplete="current-password"
                                placeholder="Enter your password"
                            />
                            <button
                                type="button"
                                className={styles.passwordToggle}
                                onClick={() => setShowPassword((prev) => !prev)}
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                                title={showPassword ? 'Hide password' : 'Show password'}
                            >
                                {showPassword ? (
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                                        <line x1="1" y1="1" x2="23" y2="23" />
                                    </svg>
                                ) : (
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                        <circle cx="12" cy="12" r="3" />
                                    </svg>
                                )}
                            </button>
                        </div>
                    </div>

                    <div className={styles.rememberRow}>
                        <label className={styles.rememberLabel}>
                            <input
                                type="checkbox"
                                checked={rememberMe}
                                onChange={(e) => setRememberMe(e.target.checked)}
                            />
                            <span>Remember me on this device</span>
                        </label>
                    </div>

                    <button type="submit" className={styles.loginBtn}>
                        Unlock Vault
                    </button>
                    <GoogleSignInButton
                        text="signin_with"
                        onCredential={handleGoogleCredential}
                        onError={(msg) => setError(msg)}
                    />
                    <p className={styles.toggleText} style={{ marginTop: '14px', marginBottom: '6px' }}>
                        New to The Veggie Vault? <span onClick={() => navigate('/register', { state: location.state })}>Create an account</span>.
                    </p>
                    <p className={styles.toggleText} style={{ marginTop: '4px', marginBottom: 0 }}>
                        Forgot your password? <span onClick={() => navigate('/forgot-password', { state: location.state })}>Reset it here</span>.
                    </p>
                </form>
            </div>
        </div>
    );
};

export default Login;