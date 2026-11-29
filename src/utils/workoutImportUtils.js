export const QUICK_WORKOUT_PRESETS = [
  { label: '🏃 30m Run', activity_type: 'running', custom_label: '', duration_mins: 30 },
  { label: '🚶 45m Walk', activity_type: 'walking', custom_label: '', duration_mins: 45 },
  { label: '🚴 45m Ride', activity_type: 'cycling', custom_label: '', duration_mins: 45 },
  { label: '🥾 60m Hike', activity_type: 'hiking', custom_label: '', duration_mins: 60 },
  { label: '🏊 30m Swim', activity_type: 'swimming', custom_label: '', duration_mins: 30 },
  { label: '🧘 30m Yoga', activity_type: 'other', custom_label: 'Yoga', duration_mins: 30 },
  { label: '🏋️ 45m Strength', activity_type: 'other', custom_label: 'Strength Training', duration_mins: 45 },
];

export const mapSportToActivity = (rawSport = '') => {
  const s = String(rawSport || '').trim().toLowerCase();
  if (!s) return { activity_type: 'other', custom_label: 'Workout' };
  if (/(run|jog|treadmill|trail_running|track)/i.test(s)) {
    return { activity_type: 'running', custom_label: '' };
  }
  if (/(bik|cycl|spin|gravel|mountain_biking|indoor_cycling)/i.test(s)) {
    return { activity_type: 'cycling', custom_label: '' };
  }
  if (/(walk|stroll)/i.test(s)) {
    return { activity_type: 'walking', custom_label: '' };
  }
  if (/(hik|mountaineer)/i.test(s)) {
    return { activity_type: 'hiking', custom_label: '' };
  }
  if (/(swim|lap_swimming|open_water)/i.test(s)) {
    return { activity_type: 'swimming', custom_label: '' };
  }
  const cleanedLabel = String(rawSport)
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return { activity_type: 'other', custom_label: cleanedLabel || 'Workout' };
};

const extractIsoDate = (rawTimestamp = '') => {
  const match = String(rawTimestamp || '').match(/(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
};

const parseDurationStringToMins = (raw = '') => {
  const val = String(raw || '').trim();
  if (!val) return 0;

  // HH:MM:SS or MM:SS
  if (/^\d+:\d{2}(:\d{2}(\.\d+)?)?$/.test(val)) {
    const parts = val.split(':').map(Number);
    if (parts.length === 3) {
      return Math.max(1, Math.round(parts[0] * 60 + parts[1] + parts[2] / 60));
    }
    if (parts.length === 2) {
      return Math.max(1, Math.round(parts[0] + parts[1] / 60));
    }
  }

  const numeric = Number(val.replace(/,/g, ''));
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.max(1, Math.round(numeric));
  }
  return 0;
};

const parseTcxText = (xmlText, fallbackDate) => {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Invalid TCX XML file.');
  }

  const activityNodes = Array.from(doc.getElementsByTagName('Activity'));
  if (activityNodes.length === 0) {
    throw new Error('No <Activity> entries found in this TCX file.');
  }

  return activityNodes
    .map((act) => {
      const sport = act.getAttribute('Sport') || '';
      const mapped = mapSportToActivity(sport);
      const idText = act.getElementsByTagName('Id')[0]?.textContent || '';
      const laps = Array.from(act.getElementsByTagName('Lap'));

      let totalSeconds = 0;
      let totalCalories = 0;
      laps.forEach((lap) => {
        const secs = Number(lap.getElementsByTagName('TotalTimeSeconds')[0]?.textContent || 0);
        const kcal = Number(lap.getElementsByTagName('Calories')[0]?.textContent || 0);
        if (Number.isFinite(secs) && secs > 0) totalSeconds += secs;
        if (Number.isFinite(kcal) && kcal > 0) totalCalories += kcal;
      });

      const timeNodes = Array.from(act.getElementsByTagName('Time'));
      if (totalSeconds <= 0 && timeNodes.length >= 2) {
        const startMs = Date.parse(timeNodes[0]?.textContent || '');
        const endMs = Date.parse(timeNodes[timeNodes.length - 1]?.textContent || '');
        if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
          totalSeconds = (endMs - startMs) / 1000;
        }
      }

      const durationMins = Math.min(1440, Math.max(1, Math.round(totalSeconds / 60) || 30));
      const dateStr = extractIsoDate(idText) || extractIsoDate(timeNodes[0]?.textContent || '') || fallbackDate;

      return {
        activity_date: dateStr,
        activity_type: mapped.activity_type,
        custom_label: mapped.custom_label,
        duration_mins: durationMins,
        calories_burned: totalCalories > 0 ? Math.round(totalCalories) : 0,
        source_label: sport || mapped.custom_label || mapped.activity_type,
      };
    });
};

const parseGpxText = (xmlText, fallbackDate) => {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Invalid GPX XML file.');
  }

  const tracks = Array.from(doc.getElementsByTagName('trk'));
  const containers = tracks.length > 0 ? tracks : [doc];

  const results = containers
    .map((trk) => {
      const typeText =
        trk.getElementsByTagName('type')[0]?.textContent ||
        trk.getElementsByTagName('name')[0]?.textContent ||
        'Workout';
      const mapped = mapSportToActivity(typeText);
      const timeNodes = Array.from(trk.getElementsByTagName('time'));
      let durationMins = 30;
      if (timeNodes.length >= 2) {
        const startMs = Date.parse(timeNodes[0]?.textContent || '');
        const endMs = Date.parse(timeNodes[timeNodes.length - 1]?.textContent || '');
        if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
          durationMins = Math.min(1440, Math.max(1, Math.round((endMs - startMs) / 60000)));
        }
      }
      const dateStr = extractIsoDate(timeNodes[0]?.textContent || '') || fallbackDate;
      return {
        activity_date: dateStr,
        activity_type: mapped.activity_type,
        custom_label: mapped.custom_label,
        duration_mins: durationMins,
        calories_burned: 0,
        source_label: typeText.trim(),
      };
    })
    .filter(Boolean);

  if (results.length === 0) {
    throw new Error('No workout tracks found in this GPX file.');
  }
  return results;
};

const splitCsvLine = (line) => {
  const cols = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());
  return cols;
};

const parseCsvText = (csvText, fallbackDate) => {
  const lines = String(csvText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error('CSV file must include a header row and at least one workout row.');
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const findIdx = (patterns) =>
    headers.findIndex((h) => patterns.some((p) => h === p || h.includes(p)));

  const typeIdx = findIdx(['activity type', 'sport', 'type', 'workout']);
  const titleIdx = findIdx(['title', 'name']);
  const dateIdx = findIdx(['date', 'start']);
  const timeIdx = findIdx(['moving time', 'elapsed time', 'duration', 'time', 'minutes']);
  const calIdx = findIdx(['calories', 'kcal', 'energy']);

  const parsed = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]);
    const rawType = (typeIdx >= 0 ? cols[typeIdx] : '') || (titleIdx >= 0 ? cols[titleIdx] : '');
    const mapped = mapSportToActivity(rawType || 'Workout');
    const durationMins = timeIdx >= 0 ? parseDurationStringToMins(cols[timeIdx]) : 30;
    if (durationMins <= 0) continue;

    const rawCals = calIdx >= 0 ? Number(String(cols[calIdx] || '').replace(/,/g, '')) : 0;
    const rawDate = dateIdx >= 0 ? extractIsoDate(cols[dateIdx]) : '';

    parsed.push({
      activity_date: rawDate || fallbackDate,
      activity_type: mapped.activity_type,
      custom_label: mapped.custom_label,
      duration_mins: Math.min(1440, durationMins),
      calories_burned: Number.isFinite(rawCals) && rawCals > 0 ? Math.round(rawCals) : 0,
      source_label: (titleIdx >= 0 && cols[titleIdx]) || rawType || mapped.activity_type,
    });
  }

  if (parsed.length === 0) {
    throw new Error('Could not find any valid workout rows in this CSV file.');
  }
  return parsed;
};

export const parseWorkoutImportFile = async (file, fallbackDate) => {
  if (!file) throw new Error('No file selected.');
  const name = String(file.name || '').toLowerCase();
  const text = await file.text();

  if (name.endsWith('.tcx')) return parseTcxText(text, fallbackDate);
  if (name.endsWith('.gpx')) return parseGpxText(text, fallbackDate);
  if (name.endsWith('.csv')) return parseCsvText(text, fallbackDate);

  // Content sniff fallback
  if (/<TrainingCenterDatabase/i.test(text)) return parseTcxText(text, fallbackDate);
  if (/<gpx[\s>]/i.test(text)) return parseGpxText(text, fallbackDate);
  if (text.includes(',')) return parseCsvText(text, fallbackDate);

  throw new Error('Unsupported workout file. Please export a .tcx, .gpx, or .csv file from Garmin Connect.');
};
