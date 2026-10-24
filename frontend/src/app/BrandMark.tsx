/** An open book with a single point of light. Stroke follows currentColor; the dot is the accent. */
export function BrandMark({ className = "size-6" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" className={className} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9.2c3-1.1 6-.8 9 1v9.6c-3-1.8-6-2.1-9-1z" stroke="currentColor" strokeWidth="1.6" />
      <path d="M21 9.2c-3-1.1-6-.8-9 1v9.6c3-1.8 6-2.1 9-1z" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="4.4" r="1.7" fill="var(--color-accent)" />
    </svg>
  );
}
