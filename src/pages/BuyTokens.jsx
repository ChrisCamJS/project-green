import React, { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import './BuyTokens.css';

const DEFAULT_BUNDLES = [
  { id: 'chef', label: "Chef's Stash", tokens: 15, amountCents: 500, priceDisplay: '$5.00', tokensPerDollar: 3, badge: null },
  { id: 'masterpiece', label: 'Masterpiece Pack', tokens: 30, amountCents: 1000, priceDisplay: '$10.00', tokensPerDollar: 3, badge: 'Popular' },
  { id: 'legend', label: 'Vault Legend', tokens: 100, amountCents: 2000, priceDisplay: '$20.00', tokensPerDollar: 5, badge: null },
  { id: 'banquet', label: 'Royal Pantry', tokens: 250, amountCents: 5000, priceDisplay: '$50.00', tokensPerDollar: 5, badge: 'Best Value' },
];

const BuyTokens = () => {
  const { user, updateUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [loadingConfig, setLoadingConfig] = useState(true);
  const [config, setConfig] = useState({
    pricePerTokenCents: 33.33,
    tokensPerDollar: 3,
    minTokens: 15,
    maxTokens: 1500,
    membershipPriceCents: 699,
    bundles: DEFAULT_BUNDLES,
    stripeConfigured: true,
    accountTier: user?.account_tier || 'basic',
    subscriptionStatus: null,
    hasStripeCustomer: false,
    tierPrivileges: user?.tier_privileges || null,
    purchases: [],
  });

  const [selectedTokens, setSelectedTokens] = useState(15);
  const [paymentMethod, setPaymentMethod] = useState('card');
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [isMembershipBusy, setIsMembershipBusy] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [banner, setBanner] = useState(null);
  const [pendingSessionId, setPendingSessionId] = useState(null);

  const verifiedSessionRef = useRef(null);

  const loadConfig = async () => {
    try {
      const res = await api.getPaymentConfig();
      if (res?.success) {
        setConfig({
          pricePerTokenCents: res.pricePerTokenCents ?? 33.33,
          tokensPerDollar: res.tokensPerDollar ?? 3,
          minTokens: res.minTokens ?? 15,
          maxTokens: res.maxTokens ?? 1500,
          membershipPriceCents: res.membershipPriceCents ?? 699,
          bundles: Array.isArray(res.bundles) && res.bundles.length ? res.bundles : DEFAULT_BUNDLES,
          stripeConfigured: Boolean(res.stripeConfigured),
          accountTier: res.accountTier || user?.account_tier || 'basic',
          subscriptionStatus: res.subscriptionStatus || null,
          hasStripeCustomer: Boolean(res.hasStripeCustomer),
          tierPrivileges: res.tierPrivileges || null,
          purchases: Array.isArray(res.purchases) ? res.purchases : [],
        });

        const patch = {};
        if (typeof res.currentTokens === 'number') patch.generation_tokens = res.currentTokens;
        if (res.accountTier) patch.account_tier = res.accountTier;
        if (res.tierPrivileges) patch.tier_privileges = res.tierPrivileges;
        if (Object.keys(patch).length > 0) {
          updateUser(patch);
        }
      }
    } catch (err) {
      console.error('Failed to load payment config:', err);
      setBanner({
        type: 'error',
        text: err.message || 'Could not load token pricing configuration.',
      });
    } finally {
      setLoadingConfig(false);
    }
  };

  useEffect(() => {
    loadConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const verifySession = async (sessionId) => {
    if (!sessionId) return;
    setIsVerifying(true);
    try {
      const res = await api.verifyCheckoutSession(sessionId);
      if (res?.success) {
        const patch = {};
        if (typeof res.tokensRemaining === 'number') patch.generation_tokens = res.tokensRemaining;
        if (res.accountTier) patch.account_tier = res.accountTier;
        if (Object.keys(patch).length > 0) updateUser(patch);
        setPendingSessionId(null);
        setBanner({
          type: 'success',
          text: res.isMembership
            ? `👑 Welcome to Premium! Your membership is active, +${res.tokensAdded} non-expiring tokens added, and your Vault VIP achievement is unlocked!`
            : res.alreadyCredited
              ? `🎉 Verified! Your ${res.tokensAdded} tokens are ready in your Vault.`
              : `🎉 Top-Up Complete! +${res.tokensAdded} tokens added to your Vault balance.`,
        });
        setSearchParams({}, { replace: true });
        await loadConfig();
      } else if (res?.pending) {
        setPendingSessionId(sessionId);
        setBanner({
          type: 'info',
          text: res.message || 'Your payment is still processing. Click "Recheck Payment" in a moment to update your balance.',
        });
      } else {
        setBanner({
          type: 'error',
          text: res?.message || 'Unable to verify checkout session.',
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.message || 'Failed to verify Stripe Checkout session.',
      });
    } finally {
      setIsVerifying(false);
    }
  };

  useEffect(() => {
    const status = searchParams.get('status');
    const sessionId = searchParams.get('session_id');

    if (status === 'cancelled') {
      setBanner({
        type: 'info',
        text: 'Checkout cancelled — no charge was made. Pick a bundle whenever you are ready!',
      });
      setSearchParams({}, { replace: true });
      return;
    }

    if (sessionId && verifiedSessionRef.current !== sessionId) {
      verifiedSessionRef.current = sessionId;
      verifySession(sessionId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleSelectBundle = (tokens) => {
    setSelectedTokens(tokens);
  };

  const handleCheckout = async (e) => {
    e.preventDefault();
    setBanner(null);

    const parsedTokens = parseInt(selectedTokens, 10);
    if (Number.isNaN(parsedTokens) || parsedTokens < config.minTokens || parsedTokens > config.maxTokens) {
      setBanner({
        type: 'error',
        text: 'Please select a token bundle to continue.',
      });
      return;
    }

    if (!config.stripeConfigured) {
      setBanner({
        type: 'error',
        text: 'Stripe credentials are still placeholders. Please add STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY in pantry-rebuild-api/.env first.',
      });
      return;
    }

    setIsCheckingOut(true);
    try {
      const res = await api.createCheckoutSession(parsedTokens, paymentMethod);
      if (res?.success && res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
      } else {
        setBanner({
          type: 'error',
          text: res?.message || 'Unable to create Stripe Checkout session.',
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.message || 'Could not start Stripe Checkout.',
      });
    } finally {
      setIsCheckingOut(false);
    }
  };

  const handleMembershipCheckout = async () => {
    setBanner(null);
    if (!config.stripeConfigured) {
      setBanner({
        type: 'error',
        text: 'Stripe credentials are not configured yet.',
      });
      return;
    }
    setIsMembershipBusy(true);
    try {
      const res = await api.createMembershipCheckoutSession();
      if (res?.success && res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
      } else {
        setBanner({
          type: 'error',
          text: res?.message || 'Unable to start Premium Membership checkout.',
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.message || 'Could not start Premium Membership checkout.',
      });
    } finally {
      setIsMembershipBusy(false);
    }
  };

  const handleManageMembership = async () => {
    setBanner(null);
    setIsMembershipBusy(true);
    try {
      const res = await api.createPortalSession();
      if (res?.success && res.portalUrl) {
        window.location.assign(res.portalUrl);
      } else {
        setBanner({
          type: 'error',
          text: res?.message || 'Unable to open Stripe billing portal.',
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.message || 'Could not open billing portal.',
      });
    } finally {
      setIsMembershipBusy(false);
    }
  };

  const currentBalance = Number(user?.generation_tokens ?? 0);
  const numericTokens = Math.max(0, parseInt(selectedTokens, 10) || 0);
  const tokensPerDollar = config.tokensPerDollar || 3;
  const activeTokensPerDollar = numericTokens >= 100 ? 5 : tokensPerDollar;
  const totalUsd = (numericTokens / activeTokensPerDollar).toFixed(2);
  const isValidOrder = numericTokens >= config.minTokens && numericTokens <= config.maxTokens;
  const projectedBalance = (currentBalance + (isValidOrder ? numericTokens : 0)).toFixed(1);
  const isAdminUser = Boolean(user?.is_admin === 1 || user?.is_admin === '1' || user?.is_admin === true);
  const isPremiumMember = isAdminUser || (config.accountTier || user?.account_tier) === 'premium';
  const priv = config.tierPrivileges || user?.tier_privileges || {};
  const premiumMonthlyTokens = priv.premium_monthly_tokens ?? 20;
  const membershipPriceUsd = ((config.membershipPriceCents || 699) / 100).toFixed(2);

  return (
    <div className="buy-tokens-page">
      <div className="buy-tokens-top-nav">
        <Link to="/" className="buy-tokens-nav-link">
          &larr; Back to Recipe Vault
        </Link>
        {user && (
          <Link to="/engine" className="buy-tokens-nav-link">
            Open Flavor Forge &rarr;
          </Link>
        )}
      </div>

      {banner && (
        <div
          className={`buy-tokens-banner buy-tokens-banner-${banner.type}`}
          role="status"
        >
          <span>{banner.text}</span>
          {pendingSessionId && (
            <button
              type="button"
              className="buy-tokens-recheck-btn"
              onClick={() => verifySession(pendingSessionId)}
              disabled={isVerifying}
            >
              {isVerifying ? 'Checking...' : 'Recheck Payment'}
            </button>
          )}
        </div>
      )}

      {!loadingConfig && !config.stripeConfigured && (
        <div className="buy-tokens-setup-warning" role="alert">
          <strong>⚠️ Admin Stripe Setup Required:</strong> Placeholder credentials are still in{' '}
          <code>pantry-rebuild-api/.env</code>. Replace <code>STRIPE_SECRET_KEY</code>,{' '}
          <code>STRIPE_PUBLISHABLE_KEY</code>, <code>STRIPE_WEBHOOK_SECRET</code>, and{' '}
          <code>FRONTEND_URL</code> in <code>pantry-rebuild-api/.env</code> with your Stripe keys
          (and toggle <em>Crypto</em> on in your Stripe Dashboard Payment Methods to enable USDC/stablecoins).
        </div>
      )}

      <section className="premium-membership-card" aria-label="Premium Membership">
        <div className="premium-membership-header">
          <div>
            <span className="premium-membership-eyebrow">
              {isPremiumMember ? '👑 Active Membership' : '⭐ Best Value • Recommended'}
            </span>
            <h2>The Veggie Vault Premium Membership</h2>
            <p className="premium-membership-price">
              <strong>${membershipPriceUsd}</strong> <span>/ month + applicable tax</span>
            </p>
          </div>
          <div className="premium-membership-actions">
            {isAdminUser ? (
              <span className="premium-active-pill">✓ Admin Full Premium Access (No Charge)</span>
            ) : isPremiumMember ? (
              config.hasStripeCustomer ? (
                <button
                  type="button"
                  className="premium-cta-btn secondary"
                  onClick={handleManageMembership}
                  disabled={isMembershipBusy || !config.stripeConfigured}
                >
                  {isMembershipBusy ? 'Opening Portal...' : 'Manage Membership'}
                </button>
              ) : (
                <span className="premium-active-pill">✓ Premium Active</span>
              )
            ) : (
              <button
                type="button"
                className="premium-cta-btn"
                onClick={handleMembershipCheckout}
                disabled={isMembershipBusy || loadingConfig || !config.stripeConfigured}
              >
                {isMembershipBusy ? 'Redirecting to Stripe...' : `Join Premium — $${membershipPriceUsd}/mo`}
              </button>
            )}
          </div>
        </div>

        <ul className="premium-perks-grid">
          <li>✨ <strong>{premiumMonthlyTokens} Non-Expiring Tokens / month</strong> (~${(premiumMonthlyTokens / tokensPerDollar).toFixed(2)} value included)</li>
          <li>💬 <strong>{priv.premium_unlimited_chat !== false ? 'Unlimited' : `${priv.premium_daily_chat_limit ?? 20}/day`} Chat</strong> with Emma</li>
          <li>🍳 <strong>Higher Daily Limits</strong> for Emma recipe draft creation</li>
          <li>📅 <strong>Free Meal Planner AI &amp; Live Audio</strong> (0 tokens for Premium)</li>
          <li>🎙️ <strong>Upgraded Emma Studio Voice</strong> for recipes &amp; conversation chats</li>
          <li>📖 <strong>Write &amp; Publish Cooking Stories</strong> + 👑 Vault VIP Achievement</li>
        </ul>
      </section>

      <section className="buy-tokens-hero">
        <div className="buy-tokens-hero-copy">
          <h1>Upgrade or Top Up Tokens</h1>
          <p className="buy-tokens-subtitle">
            Go Premium for unlimited Emma chat, free Meal Planner AI, upgraded voice audio, and {premiumMonthlyTokens} monthly tokens — or buy token packs anytime ($5.00 minimum).
          </p>
          <div className="buy-tokens-rate-pill">
            <strong>$1.00 USD = {tokensPerDollar} Tokens (5/$1 on $20+)</strong>
            <span>($5.00 min • Tokens never expire)</span>
          </div>
        </div>

        <div className="buy-tokens-balance-card">
          <span className="balance-card-label">
            Current Plan: <strong>{isAdminUser ? '👑 Admin (Full Premium)' : isPremiumMember ? '👑 Premium' : 'Basic'}</strong>
          </span>
          <strong className="balance-card-value">{Number(currentBalance.toFixed(2))}</strong>
          <span className="balance-card-unit">Generation Tokens</span>
          <ul className="balance-card-costs">
            <li>📸 Full Masterpiece + Photo + Micros: <strong>1.0 Token</strong></li>
            <li>🔬 Draft Photo or Deep Dive Upgrade: <strong>0.5 Tokens</strong></li>
            <li>🎙️ Live Audio Session with Emma: <strong>0.10 Tokens / min</strong></li>
            <li>📅 Meal Planner AI: <strong>{isPremiumMember ? 'FREE (Premium)' : '0.10 Tokens / msg'}</strong></li>
          </ul>
        </div>
      </section>

      <form className="buy-tokens-grid" onSubmit={handleCheckout}>
        <div className="buy-tokens-left">
          <section className="buy-tokens-card">
            <h2>1. Choose a Token Bundle</h2>
            <div className="bundle-grid">
              {config.bundles.map((bundle) => {
                const isSelected = selectedTokens === bundle.tokens;
                return (
                  <button
                    key={bundle.id}
                    type="button"
                    className={`bundle-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleSelectBundle(bundle.tokens)}
                  >
                    {bundle.badge && <span className="bundle-badge">{bundle.badge}</span>}
                    <span className="bundle-name">{bundle.label}</span>
                    <strong className="bundle-tokens">{bundle.tokens} Tokens</strong>
                    <span className="bundle-price">{bundle.priceDisplay} USD</span>
                    <span className="bundle-rate">{bundle.tokensPerDollar || (bundle.tokens >= 100 ? 5 : tokensPerDollar)} tokens / $1</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="buy-tokens-card">
            <h2>2. Choose Payment Method</h2>
            <div className="payment-method-grid">
              <label className={`payment-method-option ${paymentMethod === 'card' ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="paymentMethod"
                  value="card"
                  checked={paymentMethod === 'card'}
                  onChange={() => setPaymentMethod('card')}
                />
                <div className="pm-content">
                  <strong>💳 Credit / Debit Card &amp; Wallets</strong>
                  <span>Visa, Mastercard, Amex, Apple Pay, Google Pay &amp; Link via Stripe</span>
                </div>
              </label>

              <label className={`payment-method-option ${paymentMethod === 'crypto' ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name="paymentMethod"
                  value="crypto"
                  checked={paymentMethod === 'crypto'}
                  onChange={() => setPaymentMethod('crypto')}
                />
                <div className="pm-content">
                  <strong>💎 Crypto (USDC / Stablecoins) &amp; Card</strong>
                  <span>Pay with USDC / USDP from your wallet (plus Card fallback) on Stripe Checkout</span>
                </div>
              </label>
            </div>
          </section>
        </div>

        <aside className="buy-tokens-summary">
          <div className="buy-tokens-card summary-card">
            <h2>Order Summary</h2>

            <div className="summary-row">
              <span>Tokens to Add</span>
              <strong>+{isValidOrder ? numericTokens : 0} Tokens</strong>
            </div>
            <div className="summary-row">
              <span>Unit Rate</span>
              <span>
                {activeTokensPerDollar === 5
                  ? '5 tokens / $1.00 ($0.20/token)'
                  : `${tokensPerDollar} tokens / $1.00 (~$0.33/token)`}
              </span>
            </div>
            <div className="summary-row">
              <span>Payment Method</span>
              <span>{paymentMethod === 'crypto' ? '💎 Crypto + Card' : '💳 Card & Wallets'}</span>
            </div>
            <div className="summary-row">
              <span>New Balance After Checkout</span>
              <strong className="summary-projected">{projectedBalance} Tokens</strong>
            </div>

            <div className="summary-total-row">
              <span>Total Due</span>
              <strong>${totalUsd} USD</strong>
            </div>

            <button
              type="submit"
              className="checkout-submit-btn"
              disabled={isCheckingOut || isVerifying || !isValidOrder || loadingConfig || !config.stripeConfigured}
            >
              {isCheckingOut
                ? 'Redirecting to Stripe...'
                : isVerifying
                  ? 'Verifying Payment...'
                  : !config.stripeConfigured
                    ? 'Stripe Keys Required in .env'
                    : `Proceed to Checkout ($${totalUsd})`}
            </button>

            <p className="checkout-security-note">
              🔒 Processed securely via Stripe Checkout. Card and crypto transactions settle directly with Stripe — your payment details are never stored on our servers.
            </p>
          </div>
        </aside>
      </form>

      {config.purchases.length > 0 && (
        <section className="buy-tokens-card purchase-history-card">
          <h2>Recent Token Purchases</h2>
          <div className="purchase-history-table-wrap">
            <table className="purchase-history-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Tokens Added</th>
                  <th>Amount Paid</th>
                  <th>Method</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {config.purchases.map((row) => (
                  <tr key={row.id}>
                    <td>{new Date(row.completed_at || row.created_at).toLocaleString()}</td>
                    <td><strong>+{Number(row.tokens_purchased)} tokens</strong></td>
                    <td>${(Number(row.amount_cents || 0) / 100).toFixed(2)} USD</td>
                    <td>{row.payment_method_hint === 'crypto' ? '💎 Crypto / Stripe' : '💳 Card / Stripe'}</td>
                    <td><span className="purchase-status-pill">Completed</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};

export default BuyTokens;
