// Drawn on a 16 px grid with 1.5 px strokes.
const PATHS = {
  play: 'M4.5 2.8v10.4L13 8Z',
  pause: 'M5 3v10M11 3v10',
  step: 'M3.5 3.2v9.6L10 8Zm8.5-.2v10',
  home: 'M2.5 8 8 3l5.5 5M4.2 6.8v6h7.6v-6',
  cube: 'M8 1.8 13.5 5v6L8 14.2 2.5 11V5ZM2.5 5 8 8.2 13.5 5M8 8.2v6',
  walk: 'M8.6 3.1a.9.9 0 1 0 0-.1ZM6 14l1.6-3.7L6 8.2l.9-3 2.4 1.3 1.9.5M8.4 9.8 10.4 14M6.9 5.2 4.6 6.5 4.2 8.6',
  orbit: 'M2 8c0-1.7 2.7-3 6-3s6 1.3 6 3-2.7 3-6 3M8 2v3M6 9.2 8 11l-2 1.8',
  heat: 'M6.5 9.3V3.4a1.5 1.5 0 0 1 3 0v5.9a3 3 0 1 1-3 0ZM8 11.6V6.5',
  bolt: 'M9 1.8 3.8 9H8l-1 5.2L12.2 7H8Z',
  flow: 'M1.8 5.5c2-1.6 4.2 1.6 6.2 0s4.2 1.6 6.2 0M1.8 10.5c2-1.6 4.2 1.6 6.2 0s4.2 1.6 6.2 0',
  sensor: 'M8 9.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4ZM4.9 11.1a4.4 4.4 0 0 1 0-6.2M11.1 4.9a4.4 4.4 0 0 1 0 6.2M2.9 13.1a7.2 7.2 0 0 1 0-10.2M13.1 2.9a7.2 7.2 0 0 1 0 10.2',
  full: 'M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10',
  side: 'M2.5 3h11v10h-11ZM6 3v10',
  close: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
  save: 'M8 2.2v7.6M4.8 7 8 10.2 11.2 7M2.8 13.2h10.4',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true" data-solid={name === 'play' || undefined}>
      <path d={PATHS[name]} />
    </svg>
  );
}
