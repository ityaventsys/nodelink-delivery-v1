import * as SecureStore from 'expo-secure-store';

// SecureStore warns (and a future SDK will throw) when one value is over
// 2048 bytes. Anything that can grow past that is split into chunks stored
// under `${key}_chunk_${i}`, with the count under `${key}_chunk_count`.
// Chunks are cut by UTF-8 bytes, not characters: names, addresses and "₦"
// take more than one byte each.
const CHUNK_BYTES = 1800;

function utf8Bytes(code) {
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  return 3; // BMP char, or one half of a surrogate pair (the pair is 4 bytes)
}

function splitByBytes(value) {
  const chunks = [];
  let start = 0;
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    const isHighSurrogate = code >= 0xd800 && code <= 0xdbff;
    const size = isHighSurrogate ? 4 : utf8Bytes(code);
    if (bytes + size > CHUNK_BYTES) {
      chunks.push(value.slice(start, i));
      start = i;
      bytes = 0;
    }
    bytes += size;
    if (isHighSurrogate) i++; // keep the pair in one chunk
  }
  chunks.push(value.slice(start));
  return chunks;
}

async function readCount(key) {
  const countStr = await SecureStore.getItemAsync(`${key}_chunk_count`);
  const count = countStr ? parseInt(countStr, 10) : 0;
  return Number.isFinite(count) ? count : 0;
}

async function deleteChunks(key, from, to) {
  for (let i = from; i < to; i++) {
    await SecureStore.deleteItemAsync(`${key}_chunk_${i}`).catch(() => {});
  }
}

export async function getItem(key) {
  const count = await readCount(key);
  if (count > 0) {
    let joined = '';
    for (let i = 0; i < count; i++) {
      const piece = await SecureStore.getItemAsync(`${key}_chunk_${i}`);
      if (piece == null) return null; // half-written; treat as missing
      joined += piece;
    }
    return joined || null;
  }
  // Values written before chunking existed are under the plain key.
  return SecureStore.getItemAsync(key);
}

export async function setItem(key, value) {
  if (value == null || value === '') {
    await removeItem(key);
    return;
  }
  const oldCount = await readCount(key);
  const chunks = splitByBytes(String(value));

  if (chunks.length === 1) {
    await SecureStore.setItemAsync(key, chunks[0]);
    if (oldCount > 0) {
      await SecureStore.deleteItemAsync(`${key}_chunk_count`).catch(() => {});
      await deleteChunks(key, 0, oldCount);
    }
    return;
  }

  for (let i = 0; i < chunks.length; i++) {
    await SecureStore.setItemAsync(`${key}_chunk_${i}`, chunks[i]);
  }
  await SecureStore.setItemAsync(`${key}_chunk_count`, String(chunks.length));
  if (oldCount > chunks.length) await deleteChunks(key, chunks.length, oldCount);
  await SecureStore.deleteItemAsync(key).catch(() => {});
}

export async function removeItem(key) {
  const count = await readCount(key);
  await SecureStore.deleteItemAsync(`${key}_chunk_count`).catch(() => {});
  if (count > 0) await deleteChunks(key, 0, count);
  await SecureStore.deleteItemAsync(key).catch(() => {});
}

export async function getJSON(key) {
  const raw = await getItem(key);
  return raw ? JSON.parse(raw) : null;
}

export async function setJSON(key, value) {
  await setItem(key, JSON.stringify(value));
}
