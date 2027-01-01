export default function MoveLabel({ san = '', className = '', truncate = true }) {
  const normalizedSan = String(san);
  const moveMatch = normalizedSan.match(/^(\d+\.(?:\.\.)?\s*)(.*)$/);
  const movePrefix = moveMatch?.[1] || '';
  const notation = (moveMatch?.[2] || normalizedSan).trim();
  const pieceLetter = notation.match(/^([KQRBN])(.*)$/)?.[1];
  return (
    <span className={`inline-flex min-w-0 items-center gap-1 ${
      truncate ? '' : 'whitespace-nowrap'
    } ${className}`}>
      {movePrefix && (
        <span className="font-mono text-text-muted">{movePrefix.trim()}</span>
      )}
      {pieceLetter && (
        <img
          src={`/pieces/cburnett/w${pieceLetter.toUpperCase()}.svg`}
          alt=""
          aria-hidden="true"
          draggable="false"
          className="inline-block h-4 w-4 flex-shrink-0 object-contain"
        />
      )}
      <span className={truncate ? 'truncate' : ''}>{pieceLetter ? notation.slice(1) : notation}</span>
    </span>
  );
}
