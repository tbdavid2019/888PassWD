export function CardSkeleton() {
  return <div className="skeleton-card skeleton-block" />;
}

export function ListSkeleton({ count: _count = 1 }: { count?: number }) {
  return <div className="skeleton-list-item skeleton-block" />;
}

export function PageSkeleton() {
  return (
    <div className="skeleton-page">
      <div className="skeleton-block skeleton-page-block" />
    </div>
  );
}
