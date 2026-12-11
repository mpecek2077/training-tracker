import { dedupKey, getNowTimeHM, getTodayISO } from './analytics.js';
import { getDemoSkills, getDemoWorkouts } from './demoData.js';

export const STORAGE_KEY = 'training_tracker_standalone_v1';
export const DEFAULT_PROFILE_ID = 'profile-default';
export const DEFAULT_PROFILE_NAME = 'Mój profil';

export function createProfile(name) {
  const cleanName = String(name || '').trim() || 'Nowy profil';
  return {
    id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    workouts: [],
    skills: []
  };
}

export function getActiveProfile(state) {
  const profiles = Array.isArray(state?.profiles) ? state.profiles : [];
  if (profiles.length === 0) {
    return { id: DEFAULT_PROFILE_ID, name: DEFAULT_PROFILE_NAME, workouts: [], skills: [] };
  }
  return profiles.find((p) => p.id === state.activeProfileId) || profiles[0];
}

export function normalizeState(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;

  // v2 multi-profile format
  if (Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
    const profiles = parsed.profiles
      .filter((p) => p && typeof p === 'object')
      .map((p, idx) => ({
        id: String(p.id || `profile-${idx + 1}`),
        name: String(p.name || `Profil ${idx + 1}`).trim() || `Profil ${idx + 1}`,
        workouts: Array.isArray(p.workouts) ? p.workouts : [],
        skills: Array.isArray(p.skills) ? p.skills : []
      }));

    if (profiles.length === 0) return null;

    const hasActive = profiles.some((p) => p.id === parsed.activeProfileId);
    return {
      migrated: false,
      profiles,
      activeProfileId: hasActive ? parsed.activeProfileId : profiles[0].id,
      lastSaved: parsed.lastSaved || ''
    };
  }

  // Legacy v1 single-profile format
  if (Array.isArray(parsed.workouts) && Array.isArray(parsed.skills)) {
    return {
      migrated: true,
      profiles: [
        {
          id: DEFAULT_PROFILE_ID,
          name: DEFAULT_PROFILE_NAME,
          workouts: parsed.workouts,
          skills: parsed.skills
        }
      ],
      activeProfileId: DEFAULT_PROFILE_ID,
      lastSaved: parsed.lastSaved || ''
    };
  }

  return null;
}

export function saveState(state) {
  state.lastSaved = getNowTimeHM();
  const payload = {
    version: 2,
    lastSaved: state.lastSaved,
    activeProfileId: state.activeProfileId,
    profiles: state.profiles
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return { ok: true, quotaExceeded: false };
  } catch (err) {
    const quotaExceeded = Boolean(err && (err.name === 'QuotaExceededError' || err.code === 22));
    return { ok: false, quotaExceeded, error: err };
  }
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const normalized = normalizeState(JSON.parse(raw));
      if (normalized) {
        const result = {
          profiles: normalized.profiles,
          activeProfileId: normalized.activeProfileId,
          lastSaved: normalized.lastSaved
        };
        if (normalized.migrated) {
          saveState(result);
        }
        return result;
      }
    }
  } catch (err) {
    console.warn('Failed to read from localStorage:', err);
  }

  const seeded = {
    profiles: [
      {
        id: DEFAULT_PROFILE_ID,
        name: DEFAULT_PROFILE_NAME,
        workouts: getDemoWorkouts(),
        skills: getDemoSkills()
      }
    ],
    activeProfileId: DEFAULT_PROFILE_ID,
    lastSaved: ''
  };
  saveState(seeded);
  return seeded;
}

export function buildBackupJson(state) {
  return JSON.stringify({
    app: 'Training Tracker',
    version: 2,
    exportedAt: new Date().toISOString(),
    activeProfileId: state.activeProfileId,
    profiles: state.profiles
  }, null, 2);
}

export function parseBackupJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Nieprawidłowy plik kopii zapasowej.');
  }

  if (Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
    const profiles = parsed.profiles.map((p, idx) => {
      if (!p || !Array.isArray(p.workouts) || !Array.isArray(p.skills)) {
        throw new Error(`Profil #${idx + 1} w kopii zapasowej jest uszkodzony (brak tablic workouts/skills).`);
      }
      return {
        id: String(p.id || `profile-${idx + 1}`),
        name: String(p.name || `Profil ${idx + 1}`).trim() || `Profil ${idx + 1}`,
        workouts: p.workouts,
        skills: p.skills
      };
    });
    const hasActive = profiles.some((p) => p.id === parsed.activeProfileId);
    return {
      format: 'v2',
      profiles,
      activeProfileId: hasActive ? parsed.activeProfileId : profiles[0].id
    };
  }

  if (Array.isArray(parsed.workouts) && Array.isArray(parsed.skills)) {
    return {
      format: 'v1',
      workouts: parsed.workouts,
      skills: parsed.skills
    };
  }

  throw new Error('Nieprawidłowy plik kopii zapasowej (brak tablic profiles lub workouts/skills).');
}

export function parseSyncAiJson(rawText, existingWorkouts = []) {
  const parsed = JSON.parse(rawText);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  if (list.length === 0) throw new Error('Tablica JSON jest pusta.');

  const existingKeys = new Set(existingWorkouts.map(dedupKey));
  const workoutsToAdd = [];
  let skipped = 0;

  list.forEach((item, i) => {
    if (!item || typeof item !== 'object') throw new Error(`Element #${i + 1} nie jest obiektem.`);
    if (!Array.isArray(item.exercises) || item.exercises.length === 0) {
      throw new Error(`Trening #${i + 1} musi posiadać tablicę "exercises".`);
    }

    const exercises = item.exercises.map((ex, j) => {
      if (!ex.name || !Array.isArray(ex.sets) || ex.sets.length === 0) {
        throw new Error(`Ćwiczenie #${j + 1} wymaga pól "name" oraz "sets".`);
      }
      return {
        name: String(ex.name).trim(),
        notes: ex.notes ? String(ex.notes).trim() : '',
        sets: ex.sets.map((s) => ({
          w: Number(s.w ?? s.weight ?? 0) || 0,
          r: Number(s.r ?? s.reps ?? 0) || 0,
          type: (s.type || s.set_type || 'normal').toLowerCase() === 'warmup' ? 'warmup' : 'normal'
        })).filter((s) => s.r > 0 || s.w > 0)
      };
    }).filter((ex) => ex.sets.length > 0);

    if (exercises.length === 0) throw new Error(`Trening #${i + 1} nie zawiera poprawnych serii.`);

    const dateStr = item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : getTodayISO();
    const workout = {
      id: item.id || `ai-${dateStr}-${Math.random().toString(36).slice(2, 8)}`,
      date: dateStr,
      startTime: item.startTime || '',
      title: String(item.title || 'Trening').trim() || 'Trening',
      exercises
    };

    const key = dedupKey(workout);
    if (existingKeys.has(key)) {
      skipped++;
    } else {
      existingKeys.add(key);
      workoutsToAdd.push(workout);
    }
  });

  return { workoutsToAdd, skipped };
}
