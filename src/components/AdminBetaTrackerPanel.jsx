import React, { useEffect, useState, useCallback } from 'react';
import { api } from '../services/api';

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
        <section style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div
                style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '1rem',
                    padding: '1rem 1.25rem',
                    borderRadius: '14px',
                    background: enabled ? '#fefce8' : '#f8fafc',
                    border: `1px solid ${enabled ? '#fde047' : '#cbd5e1'}`,
                }}
            >
                <div>
                    <h3 style={{ margin: 0, fontSize: '1.08rem' }}>🐛 Beta Feedback Tracker</h3>
                    <p style={{ margin: '0.25rem 0 0', fontSize: '0.86rem', color: '#475569' }}>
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
                            style={{
                                padding: '0.35rem 0.75rem',
                                borderRadius: '9999px',
                                border: '1px solid #cbd5e1',
                                background: statusFilter === st ? '#16a34a' : '#ffffff',
                                color: statusFilter === st ? '#ffffff' : '#334155',
                                fontWeight: 600,
                                fontSize: '0.82rem',
                                cursor: 'pointer',
                            }}
                        >
                            {st === 'all' ? `All (${items.length})` : `${st.replace('_', ' ')} (${items.filter((i) => i.status === st).length})`}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={loadFeedback}
                    style={{
                        padding: '0.35rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                    }}
                >
                    🔄 Refresh
                </button>
            </div>

            {loading ? (
                <p style={{ color: '#64748b' }}>Loading beta feedback submissions...</p>
            ) : filteredItems.length === 0 ? (
                <div style={{ padding: '1.5rem', textAlign: 'center', borderRadius: '12px', border: '1px dashed #cbd5e1', color: '#64748b' }}>
                    No beta feedback items in this view yet.
                </div>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                    {filteredItems.map((item) => (
                        <article
                            key={item.id}
                            style={{
                                padding: '1rem 1.15rem',
                                borderRadius: '12px',
                                background: '#ffffff',
                                border: '1px solid #e2e8f0',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.6rem',
                            }}
                        >
                            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                                    <span style={{ fontSize: '0.78rem', fontWeight: 700, padding: '0.2rem 0.55rem', borderRadius: '999px', background: '#f1f5f9' }}>
                                        {CATEGORY_LABELS[item.category] || item.category}
                                    </span>
                                    <strong style={{ fontSize: '0.98rem' }}>#{item.id} — {item.title}</strong>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                    <select
                                        value={item.status}
                                        onChange={(e) => handleStatusChange(item, e.target.value)}
                                        style={{ padding: '0.28rem 0.5rem', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.82rem', fontWeight: 600 }}
                                        aria-label={`Status for feedback ${item.id}`}
                                    >
                                        {STATUS_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={() => handleDelete(item.id)}
                                        style={{ padding: '0.28rem 0.55rem', borderRadius: '8px', border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                                    >
                                        Delete
                                    </button>
                                </div>
                            </div>

                            <p style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: '0.9rem', color: '#1e293b', lineHeight: 1.45 }}>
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
                                                style={{ padding: 0, border: '1px solid #cbd5e1', borderRadius: '8px', overflow: 'hidden', width: '110px', height: '78px', cursor: 'zoom-in', background: '#f8fafc' }}
                                                title="Click to enlarge screenshot"
                                            >
                                                <img src={url} alt={`Feedback ${item.id} screenshot ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                            <div style={{ fontSize: '0.76rem', color: '#64748b', display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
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
