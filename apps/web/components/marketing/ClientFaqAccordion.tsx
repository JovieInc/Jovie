// @coverage-via apps/web/tests/unit/home/mounted-home-faq-system-b-style-guard.test.ts
'use client';

import { PlainButton } from '@jovie/ui';
import { Minus, Plus } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { track } from '@/lib/analytics';
import { cn } from '@/lib/utils';

interface ClientFaqAccordionProps {
  readonly items: readonly {
    readonly question: string;
    readonly answer: string;
  }[];
  readonly analyticsEventName?: string;
  readonly analyticsProperties?: Record<string, string | number | boolean>;
}

function ClientFaqAccordionSingle({
  question,
  answer,
}: Readonly<{ question: string; answer: string }>) {
  return (
    <div className='mt-10 border-y border-border-primary py-6'>
      <h3 className='text-balance text-lg font-semibold leading-snug tracking-[-0.018em] text-primary-token'>
        {question}
      </h3>
      <p className='faq-accordion__answer mt-3 max-w-prose text-base leading-7 text-secondary-token'>
        {answer}
      </p>
    </div>
  );
}

function ClientFaqAccordionMulti({
  items,
  analyticsEventName,
  analyticsProperties,
}: Readonly<ClientFaqAccordionProps>) {
  const sectionId = useId();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const triggerRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Deep link: `#faq-<n>` (1-based) opens that item, on load and on hash change.
  useEffect(() => {
    const openFromHash = () => {
      const match = /^#faq-(\d+)$/.exec(window.location.hash);
      if (!match) return;
      const index = Number(match[1]) - 1;
      if (index >= 0 && index < items.length) setOpenIndex(index);
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, [items.length]);

  const focusTrigger = (index: number) => {
    triggerRefs.current[index]?.focus();
  };

  return (
    <div className='faq-accordion mt-10 border-y border-border-primary'>
      {items.map((item, index) => {
        const isOpen = openIndex === index;
        const triggerId = `${sectionId}-faq-trigger-${index}`;
        const panelId = `${sectionId}-faq-panel-${index}`;

        return (
          <div
            key={item.question}
            id={`faq-${index + 1}`}
            className='faq-accordion__item border-b border-border-primary last:border-b-0'
          >
            <PlainButton
              ref={element => {
                triggerRefs.current[index] = element;
              }}
              id={triggerId}
              type='button'
              aria-expanded={isOpen}
              aria-controls={panelId}
              className='faq-accordion__trigger focus-ring-themed flex w-full items-start justify-between gap-6 rounded-md py-6 text-left text-lg font-semibold leading-snug tracking-[-0.018em] text-primary-token duration-subtle focus-visible:transition-[box-shadow,border-color]'
              onClick={() => {
                const nextIndex = isOpen ? null : index;
                setOpenIndex(nextIndex);
                if (analyticsEventName && nextIndex !== null) {
                  track(analyticsEventName, {
                    ...analyticsProperties,
                    question: item.question,
                    index,
                  });
                }
              }}
              onKeyDown={event => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  focusTrigger((index + 1) % items.length);
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  focusTrigger((index - 1 + items.length) % items.length);
                } else if (event.key === 'Home') {
                  event.preventDefault();
                  focusTrigger(0);
                } else if (event.key === 'End') {
                  event.preventDefault();
                  focusTrigger(items.length - 1);
                }
              }}
            >
              <span>{item.question}</span>
              <span
                aria-hidden='true'
                className={cn(
                  'faq-accordion__icon mt-0.5 shrink-0 transition-colors duration-subtle',
                  isOpen ? 'text-primary-token' : 'text-secondary-token'
                )}
              >
                {isOpen ? (
                  <Minus className='h-4 w-4' strokeWidth={1.9} />
                ) : (
                  <Plus className='h-4 w-4' strokeWidth={1.9} />
                )}
              </span>
            </PlainButton>
            <section
              id={panelId}
              aria-labelledby={triggerId}
              aria-hidden={!isOpen}
              hidden={!isOpen}
              className='faq-accordion__panel overflow-hidden'
            >
              <div className='min-h-0 overflow-hidden'>
                <p className='faq-accordion__answer max-w-prose pb-7 pr-10 pt-2 text-base leading-7 text-secondary-token'>
                  {item.answer}
                </p>
              </div>
            </section>
          </div>
        );
      })}
    </div>
  );
}

export function ClientFaqAccordion(props: Readonly<ClientFaqAccordionProps>) {
  const { items } = props;
  if (items.length === 0) {
    return null;
  }
  if (items.length === 1) {
    return (
      <ClientFaqAccordionSingle
        question={items[0].question}
        answer={items[0].answer}
      />
    );
  }
  return <ClientFaqAccordionMulti {...props} />;
}
