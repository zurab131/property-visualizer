export function PageSkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true">
      <div className="h-9 w-56 rounded-lg bg-border" />
      <div className="h-32 rounded-2xl bg-border/60" />
    </div>
  );
}
