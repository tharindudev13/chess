import ECO_OPENINGS from './ecoOpenings.json';

// Lichess chess-openings @ 48a8c0e733facfdc9a3723fe882e51ec28014074 (CC0 1.0).
const OPENING_LINES = Object.entries(ECO_OPENINGS);

function normalizeSequence(moveHistorySans) {
  const tokens = Array.isArray(moveHistorySans)
    ? moveHistorySans.flatMap((move) => String(move).trim().split(/\s+/))
    : typeof moveHistorySans === 'string'
      ? moveHistorySans.trim().split(/\s+/)
      : [];

  return tokens
    .map((token) => token.replace(/^\d+\.(?:\.\.)?/, ''))
    .filter((token) => token && !token.startsWith('$') && !['1-0', '0-1', '1/2-1/2', '*'].includes(token))
    .map((token) => (
      token
        .replace(/[+#?!]+$/g, '')
        .replace(/^0-0(-0)?$/, (castle) => castle.replace(/0/g, 'O'))
    ));
}

export function lookupOpening(moveHistorySans) {
  const moves = normalizeSequence(moveHistorySans);
  if (moves.length === 0) return { isBook: false, openingName: null };

  const prefix = moves.join(' ');
  const exactOpeningName = ECO_OPENINGS[prefix];
  if (exactOpeningName) return { isBook: true, openingName: exactOpeningName };

  const matchingNames = new Set(
    OPENING_LINES
      .filter(([line]) => line === prefix || line.startsWith(`${prefix} `))
      .map(([, openingName]) => openingName)
  );

  if (matchingNames.size === 0) return { isBook: false, openingName: null };
  return {
    isBook: true,
    openingName: matchingNames.size === 1 ? matchingNames.values().next().value : null,
  };
}
