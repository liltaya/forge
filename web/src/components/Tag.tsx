import type { Level } from '../types';

const NAMES: Record<Level, string> = {
  normal: '', warning: 'warning', alarm: 'alarm', missing: 'no data',
};

/** Shape carries the state as well as colour: triangle, square, hollow circle. */
export function StatusMark({ level }: { level: Level }) {
  if (level === 'normal') return null;
  return (
    <svg className={`mark mark-${level}`} viewBox="0 0 12 12" role="img" aria-label={NAMES[level]}>
      {level === 'warning' && <path d="M6 1 11.4 11H.6Z" />}
      {level === 'alarm' && <path d="M1 1h10v10H1Z" />}
      {level === 'missing' && <circle cx="6" cy="6" r="4.3" />}
    </svg>
  );
}

/** Instrument bubble as on a piping drawing: letters over number. */
export function Tag({ id, level = 'normal' }: { id: string; level?: Level }) {
  const [letters, number] = id.split('-');
  return (
    <span className={`tag tag-${level}`}>
      <span className="sr">{id}</span>
      <b aria-hidden="true">{letters}</b>
      <span aria-hidden="true">{number}</span>
      <StatusMark level={level} />
    </span>
  );
}
