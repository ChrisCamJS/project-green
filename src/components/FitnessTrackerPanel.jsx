import React, { useRef, useState } from 'react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import ThemedSelect from './ThemedSelect';
import {
    QUICK_WORKOUT_PRESETS,
    parseWorkoutImportFile,
} from '../utils/workoutImportUtils';
import './FitnessTrackerPanel.css';

const ACTIVITY_OPTIONS = [
    { value: 'running', label: '🏃 Running', icon: '🏃' },
    { value: 'cycling', label: '🚴 Cycling', icon: '🚴' },
    { value: 'walking', label: '🚶 Walking', icon: '🚶' },
    { value: 'hiking', label: '🥾 Hiking', icon: '🥾' },
    { value: 'swimming', label: '🏊 Swimming', icon: '🏊' },
    { value: 'other', label: '🏅 Other (Custom)', icon: '🏅' },
];

const getActivityMeta = (type, customLabel) => {
    const found = ACTIVITY_OPTIONS.find((opt) => opt.value === type);
    if (type === 'other') {
        return { icon: '🏅', name: customLabel || 'Other Activity' };
    }
    return {
        icon: found?.icon || '🏅',
        name: found ? found.label.replace(/^[^\s]+\s/, '') : type,
    };
};

const FitnessTrackerPanel = ({
    selectedDate,
    activities = [],
    onActivityAdded,
    onActivityDeleted,
    dailyIntakeCalories = 0,
}) => {
    const { addToast } = useToast();
    const [activityType, setActivityType] = useState('running');
    const [customLabel, setCustomLabel] = useState('');
    const [durationMins, setDurationMins] = useState('30');
    const [saving, setSaving] = useState(false);
    const [importedWorkouts, setImportedWorkouts] = useState([]);
    const [importingFile, setImportingFile] = useState(false);
    const fileInputRef = useRef(null);

    const dayActivities = activities.filter((a) => a.activity_date === selectedDate);
    const totalBurned = dayActivities.reduce((sum, a) => sum + Number(a.calories_burned || 0), 0);
    const totalMinutes = dayActivities.reduce((sum, a) => sum + Number(a.duration_mins || 0), 0);
    const netCalories = dailyIntakeCalories - totalBurned;

    const handleAdd = async (e) => {
        e.preventDefault();
        const mins = Number(durationMins);
        if (!Number.isFinite(mins) || mins <= 0) {
            addToast('Please enter a valid number of minutes.', 'error');
            return;
        }
        if (activityType === 'other' && !customLabel.trim()) {
            addToast('Please enter the activity name (e.g., Basketball).', 'error');
            return;
        }

        setSaving(true);
        try {
            const res = await api.addFitnessActivity({
                activity_date: selectedDate,
                activity_type: activityType,
                custom_label: activityType === 'other' ? customLabel.trim() : '',
                duration_mins: Math.round(mins),
            });
            if (res?.activity && onActivityAdded) {
                onActivityAdded(res.activity);
            }
            if (activityType === 'other') setCustomLabel('');
            setDurationMins('30');
            addToast(
                `Logged ${Math.round(mins)} min (~${res?.activity?.calories_burned ?? 0} kcal burned)!`,
                'success'
            );
        } catch (err) {
            addToast(err.message || 'Failed to add fitness activity.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id) => {
        try {
            await api.deleteFitnessActivity(id);
            if (onActivityDeleted) onActivityDeleted(id);
            addToast('Activity removed.', 'info');
        } catch (err) {
            addToast(err.message || 'Failed to remove activity.', 'error');
        }
    };

    const handleQuickPreset = async (preset) => {
        if (saving) return;
        setSaving(true);
        try {
            const res = await api.addFitnessActivity({
                activity_date: selectedDate,
                activity_type: preset.activity_type,
                custom_label: preset.custom_label,
                duration_mins: preset.duration_mins,
            });
            if (res?.activity && onActivityAdded) {
                onActivityAdded(res.activity);
            }
            addToast(
                `Logged ${preset.label.replace(/^[^\s]+\s/, '')} (~${res?.activity?.calories_burned ?? 0} kcal burned)!`,
                'success'
            );
        } catch (err) {
            addToast(err.message || 'Failed to log preset workout.', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleFileSelected = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        setImportingFile(true);
        try {
            const parsed = await parseWorkoutImportFile(file, selectedDate);
            setImportedWorkouts(parsed);
            addToast(
                `Parsed ${parsed.length} workout${parsed.length === 1 ? '' : 's'} from ${file.name}.`,
                'success'
            );
        } catch (err) {
            addToast(err.message || 'Could not parse workout file.', 'error');
        } finally {
            setImportingFile(false);
        }
    };

    const handleSaveImportedWorkout = async (item, index, useFileDate = false) => {
        if (saving) return;
        setSaving(true);
        try {
            const targetDate = useFileDate && item.activity_date ? item.activity_date : selectedDate;
            const payload = {
                activity_date: targetDate,
                activity_type: item.activity_type,
                custom_label: item.activity_type === 'other' ? (item.custom_label || 'Workout') : '',
                duration_mins: item.duration_mins,
            };
            if (item.calories_burned > 0) {
                payload.calories_burned = item.calories_burned;
            }
            const res = await api.addFitnessActivity(payload);
            if (res?.activity && onActivityAdded) {
                onActivityAdded(res.activity);
            }
            setImportedWorkouts((prev) => prev.filter((_, idx) => idx !== index));
            addToast(
                `Imported ${item.source_label} (${item.duration_mins} min, ${res?.activity?.calories_burned ?? 0} kcal) to ${targetDate}!`,
                'success'
            );
        } catch (err) {
            addToast(err.message || 'Failed to import workout.', 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="mp-fitness-panel">
            <div className="mp-fitness-header">
                <div>
                    <h3>🏃 Daily Fitness &amp; Calories Burned</h3>
                    <p className="mp-fitness-sub">
                        Log one or more workouts for {selectedDate}. Estimates use your Wellness Profile weight (or 155 lbs default).
                    </p>
                </div>
                <div className="mp-fitness-totals">
                    <span className="mp-fitness-badge burned">
                        🔥 {totalBurned} kcal burned ({totalMinutes} min)
                    </span>
                    {dailyIntakeCalories > 0 && (
                        <span className="mp-fitness-badge net">
                            ⚖️ Net: {netCalories} kcal
                        </span>
                    )}
                </div>
            </div>

            <form className="mp-fitness-form" onSubmit={handleAdd}>
                <ThemedSelect
                    value={activityType}
                    onChange={(e) => setActivityType(e.target.value)}
                    className="mp-fitness-select"
                    aria-label="Fitness activity type"
                >
                    {ACTIVITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                            {opt.label}
                        </option>
                    ))}
                </ThemedSelect>

                {activityType === 'other' && (
                    <input
                        type="text"
                        value={customLabel}
                        onChange={(e) => setCustomLabel(e.target.value)}
                        placeholder="e.g., Basketball, Yoga, Rowing"
                        className="mp-fitness-input"
                        maxLength={100}
                        required
                    />
                )}

                <div className="mp-fitness-mins-wrap">
                    <input
                        type="number"
                        min={1}
                        max={1440}
                        value={durationMins}
                        onChange={(e) => setDurationMins(e.target.value)}
                        className="mp-fitness-mins-input"
                        aria-label="Duration in minutes"
                        required
                    />
                    <span className="mp-fitness-mins-unit">mins</span>
                </div>

                <button
                    type="submit"
                    className="mp-fitness-add-btn"
                    disabled={saving}
                >
                    {saving ? 'Adding...' : '+ Log Workout'}
                </button>

                <ThemedSelect
                    value=""
                    onChange={(e) => {
                        const idx = Number(e.target.value);
                        if (Number.isInteger(idx) && QUICK_WORKOUT_PRESETS[idx]) {
                            handleQuickPreset(QUICK_WORKOUT_PRESETS[idx]);
                        }
                    }}
                    className="mp-fitness-quick-select"
                    aria-label="Quick log preset workout"
                    disabled={saving}
                >
                    <option value="">⚡ Quick Log...</option>
                    {QUICK_WORKOUT_PRESETS.map((preset, idx) => (
                        <option key={preset.label} value={idx}>
                            {preset.label}
                        </option>
                    ))}
                </ThemedSelect>

                <input
                    ref={fileInputRef}
                    type="file"
                    accept=".tcx,.gpx,.csv"
                    onChange={handleFileSelected}
                    style={{ display: 'none' }}
                />
                <button
                    type="button"
                    className="mp-fitness-import-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={importingFile || saving}
                    title="Import a Garmin Connect .TCX, .GPX, or .CSV activity export"
                >
                    {importingFile ? 'Reading...' : '📤 Import Garmin (.tcx/.gpx/.csv)'}
                </button>
            </form>

            {importedWorkouts.length > 0 && (
                <div className="mp-fitness-import-preview">
                    <div className="mp-fitness-import-head">
                        <strong>📥 Ready to Import ({importedWorkouts.length})</strong>
                        <button
                            type="button"
                            className="mp-fitness-import-clear"
                            onClick={() => setImportedWorkouts([])}
                        >
                            Dismiss
                        </button>
                    </div>
                    <ul className="mp-fitness-import-list">
                        {importedWorkouts.map((item, idx) => {
                            const meta = getActivityMeta(item.activity_type, item.custom_label);
                            const hasDifferentDate = item.activity_date && item.activity_date !== selectedDate;
                            return (
                                <li key={`${item.source_label}-${idx}`} className="mp-fitness-import-row">
                                    <span className="mp-fitness-item-info">
                                        <span>{meta.icon}</span>
                                        <strong>{item.source_label || meta.name}</strong>
                                        <span className="mp-fitness-item-meta">
                                            {item.duration_mins} mins
                                            {item.calories_burned > 0 ? ` · ${item.calories_burned} kcal` : ' · auto kcal'}
                                            {item.activity_date ? ` · ${item.activity_date}` : ''}
                                        </span>
                                    </span>
                                    <div className="mp-fitness-import-actions">
                                        <button
                                            type="button"
                                            className="mp-fitness-import-confirm"
                                            onClick={() => handleSaveImportedWorkout(item, idx, false)}
                                            disabled={saving}
                                        >
                                            + Log to {selectedDate}
                                        </button>
                                        {hasDifferentDate && (
                                            <button
                                                type="button"
                                                className="mp-fitness-import-confirm secondary"
                                                onClick={() => handleSaveImportedWorkout(item, idx, true)}
                                                disabled={saving}
                                            >
                                                + Log to {item.activity_date}
                                            </button>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}

            {dayActivities.length === 0 ? (
                <p className="mp-fitness-empty">
                    No fitness activities logged for this day yet.
                </p>
            ) : (
                <ul className="mp-fitness-list">
                    {dayActivities.map((act) => {
                        const meta = getActivityMeta(act.activity_type, act.custom_label);
                        return (
                            <li key={act.id} className="mp-fitness-item">
                                <span className="mp-fitness-item-info">
                                    <span className="mp-fitness-item-icon">{meta.icon}</span>
                                    <strong>{meta.name}</strong>
                                    <span className="mp-fitness-item-meta">
                                        {act.duration_mins} mins &middot; ~{act.calories_burned} kcal burned
                                    </span>
                                </span>
                                <button
                                    type="button"
                                    className="mp-fitness-del-btn"
                                    onClick={() => handleDelete(act.id)}
                                    title="Remove workout"
                                    aria-label="Remove workout"
                                >
                                    ×
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
};

export default FitnessTrackerPanel;
