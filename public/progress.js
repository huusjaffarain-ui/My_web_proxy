const SAVE_VERSION = 1;
const SAVE_PREFIX = "pixel-play-progress-v1:";

function getKey(gameId) {
  return `${SAVE_PREFIX}${gameId}`;
}

export function loadProgress(storage, gameId, validate) {
  const key = getKey(gameId);
  const serialized = storage.getItem(key);
  if (serialized === null) return { state: null, corrupt: false };

  let record;
  try {
    record = JSON.parse(serialized);
  } catch {
    storage.removeItem(key);
    return { state: null, corrupt: true };
  }

  let valid = false;
  try {
    valid = record?.version === SAVE_VERSION && validate(record.state);
  } catch {
    valid = false;
  }
  if (!valid) {
    storage.removeItem(key);
    return { state: null, corrupt: true };
  }
  return { state: record.state, corrupt: false };
}

export function saveProgress(storage, gameId, state) {
  storage.setItem(getKey(gameId), JSON.stringify({
    version: SAVE_VERSION,
    savedAt: Date.now(),
    state
  }));
}

export function clearProgress(storage, gameId) {
  storage.removeItem(getKey(gameId));
}
