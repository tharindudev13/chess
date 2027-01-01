import { API_BASE } from './utils/constants';

async function post(endpoint, body, timeoutMs = 300000, signal) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const abortFromSignal = () => controller.abort();
  if (signal?.aborted) {
    abortFromSignal();
  } else {
    signal?.addEventListener('abort', abortFromSignal, { once: true });
  }

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await res.json();

    if (!res.ok) {
      const error = new Error(data.error || `Request failed (${res.status})`);
      error.status = res.status;
      throw error;
    }

    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      if (signal?.aborted) throw err;
      throw new Error('Game review request timed out. Please try again.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abortFromSignal);
  }
}

/**
 * Get engine suggestion for a position.
 * @param {object} params
 * @param {string} params.fen         – Current board FEN
 * @param {string} params.color       – Player color ('white' | 'black')
 * @param {string} [params.opponent_move] – Optional opponent move in SAN/UCI
 */
export function getEngineSuggestion({ fen, color = 'white', opponent_move, signal }) {
  const body = { fen, color };
  if (opponent_move) body.opponent_move = opponent_move;
  return post('/get_suggestion', body, 300000, signal);
}

/** Get engine move for bot play */
export function getEngineMove(fen, { signal } = {}) {
  return post('/get_engine_move', { fen }, 300000, signal);
}

/** Validate a human move in pass-and-play */
export function validateHumanMove(fen, move) {
  return post('/validate_human_move', { fen, move });
}

/** Check SQLite for a previously completed review of this PGN. */
export function reviewGame(pgn, playerColor = null, username = null) {
  const body = { pgn };
  if (playerColor) body.player_color = playerColor;
  if (username) body.username = username;
  return post('/review_game', body);
}

/** Attach AI coaching to a client-evaluated game and persist the finished review. */
export function generateCoaching(pgn, moves, userColor = 'white') {
  return post('/generate_coaching', { pgn, moves, user_color: userColor });
}

/** Fetch recent games from Chess.com for a given username */
export function fetchUserGames(username) {
  return post('/fetch_user_games', { username });
}

/** Fetch review history from local SQLite cache */
export function getReviewHistory() {
  return fetch(`${API_BASE}/get_review_history`).then((res) => res.json());
}

/** Fetch list of PGN hashes that have been reviewed (for badge display) */
export function getCachedHashes() {
  return fetch(`${API_BASE}/get_cached_hashes`).then((res) => res.json());
}
