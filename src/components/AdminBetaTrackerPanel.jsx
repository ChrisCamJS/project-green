import React, { useEffect, useState, useCallback } from 'react';
import { api } from '../services/api';
import ThemedSelect from './ThemedSelect';
import './AdminBetaTrackerPanel.css';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

const CATEGORY_LABELS = {
    bug: '🐛 Bug',
    ui: '🎨 UI / Layout',
    recipe_emma: '👩‍🍳 Recipe / Emma',
    feature: '💡 Feature Idea',
    other: '📝 Other',
};

const STATUS_OPTIONS = [
    { value: 'open', label: 'Open' },
    { value: 'in_progress', label: 'In Progress' },
    { value: 'resolved', label: 'Resolved' },
    { value: 'dismissed', label: 'Dismissed' },
];

const resolveScreenshotSrc = (rawPath) => {
    if (!rawPath) return '';
    if (/^https?:\/\//i.test(rawPath)) return rawPath;
    return `${API_BASE_URL}${rawPath.startsWith('/') ? '' : '/'}${rawPath}`;
};

export default function AdminBetaTrackerPanel({ addToast }) {
    const [enabled, setEnabled] = useState(true);
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [toggling, setToggling] = useState(false);
    const [statusFilter, setStatusFilter] = useState('all');
    const [previewImage, setPreviewImage] = useState(null);

    const loadFeedback = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.getAdminBetaFeedback();
            if (res?.success) {
                setEnabled(Boolean(res.beta_tracker_enabled));
                setItems(Array.isArray(res.items) ? res.items : []);
            }
        } catch (err) {
            addToast?.(err?.message || 'Failed to load beta feedback.', 'error');
        } finally {
            setLoading(false);
        }
    }, [addToast]);

    useEffect(() => {
        loadFeedback();
    }, [loadFeedback]);

    const handleToggleVisibility = async () => {
        const nextVal = !enabled;
        setToggling(true);
        try {
            const res = await api.toggleBetaTracker(nextVal);
            const finalVal = Boolean(res?.beta_tracker_enabled ?? nextVal);
            setEnabled(finalVal);
            window.dispatchEvent(
                new CustomEvent('veggie-vault:beta-tracker-toggled', {
                    detail: { enabled: finalVal },
                })
            );
            addToast?.(
                finalVal
                    ? 'Beta Tracker button is now visible in the site header.'
                    : 'Beta Tracker button is now hidden from the site header.',
                'success'
            );
        } catch (err) {
            addToast?.(err?.message || 'Failed to update Beta Tracker visibility.', 'error');
        } finally {
            setToggling(false);
        }
    };

    const handleStatusChange = async (item, nextStatus) => {
        try {
            await api.updateBetaFeedbackItem({
                id: item.id,
                status: nextStatus,
                admin_notes: item.admin_notes || '',
            });
            setItems((prev) =>
                prev.map((row) => (row.id === item.id ? { ...row, status: nextStatus } : row))
            );
            addToast?.(`Updated #${item.id} to ${nextStatus}.`, 'success');
        } catch (err) {
            addToast?.(err?.message || 'Failed to update status.', 'error');
        }
    };

    const handleDelete = async (id) => {
        try {
            await api.deleteBetaFeedbackItem(id);
            setItems((prev) => prev.filter((row) => row.id !== id));
            addToast?.(`Deleted feedback #${id}.`, 'info');
        } catch (err) {
            addToast?.(err?.message || 'Failed to delete feedback.', 'error');
        }
    };

    const filteredItems = items.filter(
        (item) => statusFilter === 'all' || item.status === statusFilter
    );

    return (
        <section className="beta-tracker-section">
            <div className={`beta-tracker-banner ${enabled ? 'is-enabled' : ''}`}>
                <div>
                    <h3>🐛 Beta Feedback Tracker</h3>
                    <p>
                        {enabled
                            ? 'Header "🐛 Beta" button is currently LIVE so beta testers can submit bugs and screenshots.'
                            : 'Header "🐛 Beta" button is currently HIDDEN. Turn it back on for future beta patches.'}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={handleToggleVisibility}
                    disabled={toggling}
                    style={{
                        padding: '0.55rem 1rem',
                        borderRadius: '9999px',
                        border: 'none',
                        background: enabled ? '#16a34a' : '#64748b',
                        color: '#ffffff',
                        fontWeight: 700,
                        fontSize: '0.86rem',
                        cursor: toggling ? 'wait' : 'pointer',
                    }}
                >
                    {toggling ? 'Updating...' : enabled ? '✓ Beta Tracker: ON (Click to Hide)' : 'Beta Tracker: OFF (Click to Show)'}
                </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                    {['all', ...STATUS_OPTIONS.map((s) => s.value)].map((st) => (
                        <button
                            key={st}
                            type="button"
                            onClick={() => setStatusFilter(st)}
                            className={`beta-tracker-filter-btn ${statusFilter === st ? 'active' : ''}`}
                        >
                            {st === 'all' ? `All (${items.length})` : `${st.replace('_', ' ')} (${items.filter((i) => i.status === st).length})`}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={loadFeedback}
                    className="beta-tracker-refresh-btn"
                >
                    🔄 Refresh
                </button>
            </div>

            {loading ? (
                <p className="beta-tracker-loading">Loading beta feedback submissions...</p>
            ) : filteredItems.length === 0 ? (
                <div className="beta-tracker-empty">
                    No beta feedback items in this view yet.
                </div>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                    {filteredItems.map((item) => (
                        <article
                            key={item.id}
                            className="beta-tracker-card"
                        >
                            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                                    <span className="beta-tracker-cat-pill">
                                        {CATEGORY_LABELS[item.category] || item.category}
                                    </span>
                                    <strong className="beta-tracker-title">#{item.id} — {item.title}</strong>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                    <ThemedSelect
                                        value={item.status}
                                        onChange={(e) => handleStatusChange(item, e.target.value)}
                                        className="beta-tracker-status-select"
                                        aria-label={`Status for feedback ${item.id}`}
                                    >
                                        {STATUS_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                    </ThemedSelect>
                                    <button
                                        type="button"
                                        onClick={() => handleDelete(item.id)}
                                        className="beta-tracker-del-btn"
                                    >
                                        Delete
                                    </button>
                                </div>
                            </div>

                            <p className="beta-tracker-desc">
                                {item.description}
                            </p>

                            {Array.isArray(item.screenshots) && item.screenshots.length > 0 && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                                    {item.screenshots.map((shot, idx) => {
                                        const url = resolveScreenshotSrc(shot);
                                        return (
                                            <button
                                                key={idx}
                                                type="button"
                                                onClick={() => setPreviewImage(url)}
                                                className="beta-tracker-thumb-btn"
                                                title="Click to enlarge screenshot"
                                            >
                                                <img src={url} alt={`Feedback ${item.id} screenshot ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                            <div className="beta-tracker-meta">
                                <span>👤 {item.username || 'Guest'}{item.email ? ` (${item.email})` : ''}</span>
                                {item.viewport && <span>📱 {item.viewport}</span>}
                                {item.page_url && <span>📍 {item.page_url}</span>}
                                <span>🕒 {item.created_at}</span>
                            </div>
                        </article>
                    ))}
                </div>
            )}

            {previewImage && (
                <div
                    role="dialog"
                    aria-modal="true"
                    onClick={() => setPreviewImage(null)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        background: 'rgba(15, 23, 42, 0.85)',
                        zIndex: 1400,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '1.25rem',
                        cursor: 'zoom-out',
                    }}
                >
                    <img
                        src={previewImage}
                        alt="Feedback screenshot preview"
                        style={{ maxWidth: '95vw', maxHeight: '90vh', borderRadius: '10px', boxShadow: '0 20px 50px rgba(0,0,0,0.45)' }}
                    />
                </div>
            )}
        </section>
    );
}
