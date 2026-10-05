import * as FileSystem from 'expo-file-system/legacy';

// SOS state must survive an app kill, so it lives in the app's document
// directory (not memory). The location task can also run headless with no UI
// mounted, which is another reason everything here is read from disk rather
// than trusted from a module variable.

export const SOS_DIR = `${FileSystem.documentDirectory}sos/`;
const STATE_FILE = `${SOS_DIR}state.json`;
const LOCATIONS_FILE = `${SOS_DIR}locations.json`;
const MEDIA_FILE = `${SOS_DIR}media.json`;

export const MAX_BUFFERED_POINTS = 2000;

export const EMPTY_STATE = {
  ticketId: null,
  incidentId: null,
  triggeredAt: null,
  acknowledged: false,
  markedSafe: false,
  safePending: false,
  // [{ clientEventId, triggeredAt, lat, lng, accuracyM }] — presses not yet accepted by the server
  pendingPresses: [],
};

let dirReady = null;
function ensureDir() {
  if (!dirReady) {
    dirReady = FileSystem.makeDirectoryAsync(SOS_DIR, { intermediates: true }).catch(() => {});
  }
  return dirReady;
}

// One promise chain per file so read-modify-write cycles never interleave.
const chains = new Map();
function serialize(file, task) {
  const prev = chains.get(file) || Promise.resolve();
  const next = prev.then(task, task);
  chains.set(file, next.catch(() => {}));
  return next;
}

async function readJson(file, fallback) {
  try {
    const raw = await FileSystem.readAsStringAsync(file);
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await ensureDir();
  await FileSystem.writeAsStringAsync(file, JSON.stringify(value));
}

function update(file, fallback, fn) {
  return serialize(file, async () => {
    const current = await readJson(file, fallback);
    const next = fn(current);
    await writeJson(file, next);
    return next;
  });
}

export async function readState() {
  return { ...EMPTY_STATE, ...(await readJson(STATE_FILE, EMPTY_STATE)) };
}

export function updateState(fn) {
  return update(STATE_FILE, EMPTY_STATE, (current) => fn({ ...EMPTY_STATE, ...current }));
}

export function readLocations() {
  return readJson(LOCATIONS_FILE, []);
}

export function updateLocations(fn) {
  return update(LOCATIONS_FILE, [], fn);
}

export function readMediaQueue() {
  return readJson(MEDIA_FILE, []);
}

export function updateMediaQueue(fn) {
  return update(MEDIA_FILE, [], fn);
}
