import type { Label } from '../engine';

export function CheckIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.2 8.4L6.4 11.6L12.8 4.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="square"
      />
    </svg>
  );
}

export function AlertIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2.5L14 13H2L8 2.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
      <path d="M8 6.3V9.3" stroke="currentColor" strokeWidth="1.6" />
      <rect x="7.2" y="10.7" width="1.6" height="1.6" fill="currentColor" />
    </svg>
  );
}

export function MinusIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.5 8H12.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
    </svg>
  );
}

export function StatusIcon({ label }: { label: Label }) {
  if (label === 'confirmed') return <CheckIcon />;
  if (label === 'unclear') return <AlertIcon />;
  return <MinusIcon />;
}
