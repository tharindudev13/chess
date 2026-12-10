function parseMateValue(value) {
  if (Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;

  const match = value.trim().match(/^([+-]?)\s*(?:M|#)?\s*(\d+)$/i);
  if (!match) return null;
  return Number(`${match[1]}${match[2]}`);
}

function getRawLabel(evaluation) {
  return typeof evaluation?.evalLabel === 'string' ? evaluation.evalLabel.trim() : '';
}

export function getEvaluationSign(evaluation) {
  const rawLabel = getRawLabel(evaluation);
  const result = rawLabel || evaluation?.result;
  if (result === '1-0') return 1;
  if (result === '0-1') return -1;

  const rawMate = rawLabel.match(/^\s*([+-]?)\s*(?:M|#)/i);
  if (rawMate?.[1]) return rawMate[1] === '-' ? -1 : 1;

  const value = Number(
    evaluation?.value
    ?? evaluation?.evalCp
    ?? (Number.isFinite(evaluation?.normalizedEval) ? evaluation.normalizedEval * 100 : NaN),
  );
  if (Number.isFinite(value) && value !== 0) return Math.sign(value);

  const mateValue = parseMateValue(evaluation?.mateIn ?? evaluation?.mate)
    ?? (evaluation?.type === 'mate' ? parseMateValue(evaluation.value) : null);
  if (mateValue) return Math.sign(mateValue);

  if (rawMate) return 1;
  return 0;
}

export function isMateEvaluation(evaluation) {
  if (!evaluation) return false;
  const rawLabel = getRawLabel(evaluation);
  return evaluation.type === 'mate'
    || evaluation.isCheckmate === true
    || evaluation.checkmate === true
    || rawLabel === '1-0'
    || rawLabel === '0-1'
    || evaluation.result === '1-0'
    || evaluation.result === '0-1'
    || /^\s*[+-]?\s*(?:M|#)/i.test(rawLabel)
    || evaluation.san?.trim().endsWith('#')
    || parseMateValue(evaluation.mateIn ?? evaluation.mate) !== null;
}

export function formatEvaluationLabel(evaluation) {
  if (!evaluation) return '0.0';

  const rawLabel = getRawLabel(evaluation);
  const result = rawLabel || evaluation.result;
  if (result === '1-0' || result === '0-1') return result;

  const value = Number(
    evaluation.value
    ?? evaluation.evalCp
    ?? (Number.isFinite(evaluation.normalizedEval) ? evaluation.normalizedEval * 100 : NaN),
  );
  const rawMate = rawLabel.match(/^\s*([+-]?)\s*(?:M|#)\s*(\d+)?\s*$/i);
  const mateValue = parseMateValue(evaluation.mateIn ?? evaluation.mate)
    ?? (evaluation.type === 'mate' ? parseMateValue(evaluation.value) : null);

  if (
    evaluation.isCheckmate === true
    || evaluation.checkmate === true
    || mateValue === 0
    || evaluation.san?.trim().endsWith('#')
    || rawMate?.[2] === '0'
  ) {
    const resultLabel = evaluation.result;
    return resultLabel === '1-0' || resultLabel === '0-1'
      ? resultLabel
      : evaluation.isCheckmate === true || evaluation.checkmate === true
        ? (getEvaluationSign(evaluation) < 0 ? '0-1' : '1-0')
        : '#';
  }

  if (rawMate || mateValue !== null) {
    const sign = getEvaluationSign(evaluation);
    const count = rawMate?.[2] ? Number(rawMate[2]) : mateValue;
    return `${sign < 0 ? '-' : ''}M${count === null ? '' : Math.abs(count)}`;
  }

  const normalizedEval = Number.isFinite(evaluation.normalizedEval)
    ? evaluation.normalizedEval
    : evaluation.type === 'mate'
      ? value
      : value / 100;
  if (Number.isFinite(normalizedEval) && Math.abs(normalizedEval) >= 99) {
    return `${getEvaluationSign(evaluation) < 0 ? '-' : ''}M`;
  }

  if (!Number.isFinite(value)) return '0.0';
  const score = (value / 100).toFixed(1);
  return value > 0 ? `+${score}` : score;
}
