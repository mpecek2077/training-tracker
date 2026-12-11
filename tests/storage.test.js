import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBackupJson,
  createProfile,
  DEFAULT_PROFILE_ID,
  DEFAULT_PROFILE_NAME,
  getActiveProfile,
  normalizeState,
  parseBackupJson
} from '../js/storage.js';

describe('createProfile', () => {
  it('creates an empty profile with trimmed name and empty workouts/skills', () => {
    const p = createProfile('  Ania  ');
    assert.ok(p.id.startsWith('profile-'));
    assert.equal(p.name, 'Ania');
    assert.deepEqual(p.workouts, []);
    assert.deepEqual(p.skills, []);
  });

  it('falls back to a default name when given blank input', () => {
    const p = createProfile('   ');
    assert.equal(p.name, 'Nowy profil');
    assert.deepEqual(p.workouts, []);
    assert.deepEqual(p.skills, []);
  });
});

describe('normalizeState', () => {
  it('migrates legacy v1 state into default profile', () => {
    const legacy = {
      version: 1,
      lastSaved: '14:20',
      workouts: [{ id: 'w1', date: '2026-12-01', title: 'PUSH', exercises: [] }],
      skills: [{ id: 's1', title: 'Handstand', color: '#3b82f6', items: [] }]
    };

    const res = normalizeState(legacy);
    assert.ok(res);
    assert.equal(res.migrated, true);
    assert.equal(res.activeProfileId, DEFAULT_PROFILE_ID);
    assert.equal(res.lastSaved, '14:20');
    assert.equal(res.profiles.length, 1);
    assert.equal(res.profiles[0].id, DEFAULT_PROFILE_ID);
    assert.equal(res.profiles[0].name, DEFAULT_PROFILE_NAME);
    assert.equal(res.profiles[0].workouts.length, 1);
    assert.equal(res.profiles[0].skills.length, 1);
  });

  it('loads v2 multi-profile state and falls back when activeProfileId is missing', () => {
    const v2 = {
      version: 2,
      lastSaved: '14:25',
      activeProfileId: 'non-existent',
      profiles: [
        { id: 'p1', name: 'Maks', workouts: [{ id: 'w1' }], skills: [] },
        { id: 'p2', name: 'Ania', workouts: [], skills: [] }
      ]
    };

    const res = normalizeState(v2);
    assert.ok(res);
    assert.equal(res.migrated, false);
    assert.equal(res.profiles.length, 2);
    assert.equal(res.activeProfileId, 'p1');
  });

  it('returns null for invalid payloads', () => {
    assert.equal(normalizeState(null), null);
    assert.equal(normalizeState({ profiles: [] }), null);
    assert.equal(normalizeState({ foo: 'bar' }), null);
  });
});

describe('getActiveProfile', () => {
  it('returns matching profile or falls back to the first profile', () => {
    const state = {
      activeProfileId: 'p2',
      profiles: [
        { id: 'p1', name: 'Maks', workouts: [], skills: [] },
        { id: 'p2', name: 'Ania', workouts: [], skills: [] }
      ]
    };
    assert.equal(getActiveProfile(state).name, 'Ania');

    state.activeProfileId = 'missing';
    assert.equal(getActiveProfile(state).name, 'Maks');
  });
});

describe('buildBackupJson & parseBackupJson', () => {
  it('round-trips v2 multi-profile backups', () => {
    const state = {
      activeProfileId: 'p2',
      profiles: [
        { id: 'p1', name: 'Maks', workouts: [{ id: 'w1', date: '2026-12-01', title: 'PUSH', exercises: [] }], skills: [] },
        { id: 'p2', name: 'Ania', workouts: [], skills: [] }
      ]
    };
    const json = buildBackupJson(state);
    const parsed = parseBackupJson(json);

    assert.equal(parsed.format, 'v2');
    assert.equal(parsed.activeProfileId, 'p2');
    assert.equal(parsed.profiles.length, 2);
    assert.equal(parsed.profiles[0].workouts.length, 1);
    assert.equal(parsed.profiles[1].name, 'Ania');
  });

  it('remains backward-compatible with v1 single-profile backups', () => {
    const v1Json = JSON.stringify({
      app: 'Training Tracker',
      version: 1,
      workouts: [{ id: 'w1', date: '2026-11-20', title: 'PULL', exercises: [] }],
      skills: [{ id: 'c1', title: 'Planche', items: [] }]
    });
    const parsed = parseBackupJson(v1Json);
    assert.equal(parsed.format, 'v1');
    assert.equal(parsed.workouts.length, 1);
    assert.equal(parsed.skills.length, 1);
  });
});
