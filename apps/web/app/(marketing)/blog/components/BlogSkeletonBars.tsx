interface BlogSkeletonBarsProps {
  readonly className: string;
  readonly bars: readonly string[];
}

/** A wrapper of stacked skeleton bars, one div per bar class list. */
export function BlogSkeletonBars({
  className,
  bars,
}: Readonly<BlogSkeletonBarsProps>) {
  return (
    <div className={className}>
      {bars
        .map((bar, i) => ({ bar, key: `bar-${i}` }))
        .map(({ bar, key }) => (
          <div key={key} className={bar} />
        ))}
    </div>
  );
}
