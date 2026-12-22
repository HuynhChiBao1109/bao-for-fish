/** The Bao for Fish mark: a fish drawn in two strokes, with a tide-coloured eye. */
export default function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect width="40" height="40" rx="11" fill="var(--reef-raised)" />
      <path
        d="M6 13.5C9.5 17 9.5 23 6 26.5M9 20C13.5 12.5 24.5 10.5 33.5 20C24.5 29.5 13.5 27.5 9 20Z"
        stroke="var(--foam)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="26.5" cy="18.5" r="2" fill="var(--tide)" />
    </svg>
  );
}
