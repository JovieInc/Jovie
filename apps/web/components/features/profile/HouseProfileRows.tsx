import type { ReactNode } from 'react';

interface Row {
  readonly topic: string;
  readonly description?: string;
  readonly href?: string;
}

export function HouseProfileRows({
  intro,
  rows,
  children,
}: {
  readonly intro: ReactNode;
  readonly rows: readonly Row[];
  readonly children?: ReactNode;
}) {
  return (
    <>
      <p className='mb-5 text-base leading-snug'>{intro}</p>
      <ul>
        {rows.map(({ topic, description, href }) => {
          const content = (
            <>
              <span className='block text-base'>{topic}</span>{' '}
              {description && (
                <span className='block text-sm leading-snug text-secondary-token'>
                  {description}
                </span>
              )}
            </>
          );
          return (
            <li key={topic}>
              {href ? (
                <a
                  className='block min-h-11 rounded-lg py-2 hover:underline'
                  href={href}
                >
                  {content}
                </a>
              ) : (
                <div className='py-2'>{content}</div>
              )}
            </li>
          );
        })}
        {children}
      </ul>
    </>
  );
}
