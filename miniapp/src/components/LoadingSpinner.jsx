export default function LoadingSpinner({ rows = 3, cardHeight = 'h-24' }) {
  return (
    <div className="flex flex-col gap-3 p-4 max-w-5xl mx-auto">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className={`bg-surface border border-border rounded-2xl ${cardHeight} p-4 flex items-center gap-3.5 skeleton-pulse`}
        >
          <div className="w-10 h-10 rounded-xl bg-surface-soft flex-shrink-0" />
          <div className="flex flex-col gap-2 flex-1">
            <div className="h-3 bg-surface-soft rounded-pill w-2/3" />
            <div className="h-2.5 bg-surface-soft rounded-pill w-1/3" />
          </div>
          <div className="w-20 h-8 bg-surface-soft rounded-xl" />
        </div>
      ))}
    </div>
  );
}
