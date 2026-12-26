import React from 'react';

/**
 * Stand-in for the RichTextEditor in TasksPageClient tests: a plain textarea
 * that reports changes the way the real editor does, plus a button that
 * emits an unchanged update. TasksPageClient.test.tsx swaps it for the real
 * editor when `editorTestState.real` is set.
 */
export const MockRichTextEditor = React.forwardRef(function MockRichTextEditor(
  {
    ariaLabel,
    content,
    onChange,
    onFocus,
    placeholder,
    statusLabel,
    statusAction,
  }: {
    ariaLabel: string;
    content: {
      type: 'doc';
      content?: Array<Record<string, unknown>>;
    };
    onChange: (change: {
      content: {
        type: 'doc';
        content: Array<Record<string, unknown>>;
      };
      plainText: string;
    }) => void;
    onFocus?: () => void;
    placeholder?: string;
    statusLabel?: string;
    statusAction?: { label: string; onClick: () => void };
  },
  ref: React.ForwardedRef<{ focus: () => void }>
) {
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  React.useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
  }));
  const plainText = (content.content ?? [])
    .flatMap(node =>
      Array.isArray(node.content)
        ? (node.content as Array<Record<string, unknown>>)
            .map(child => child.text)
            .filter((value): value is string => typeof value === 'string')
        : []
    )
    .join('\n');

  return (
    <div>
      <textarea
        ref={inputRef}
        aria-label={ariaLabel}
        value={plainText}
        placeholder={placeholder || undefined}
        onFocus={onFocus}
        onChange={event =>
          onChange({
            content: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  ...(event.target.value
                    ? {
                        content: [{ type: 'text', text: event.target.value }],
                      }
                    : {}),
                },
              ],
            },
            plainText: event.target.value,
          })
        }
        className='focus-visible:bg-surface-1'
        style={{ boxShadow: 'none' }}
      />
      <button
        type='button'
        onClick={() =>
          onChange({
            content: { ...content, content: content.content ?? [] },
            plainText,
          })
        }
      >
        Emit unchanged editor update
      </button>
      <span>{statusLabel}</span>
      {statusAction ? (
        <button type='button' onClick={statusAction.onClick}>
          {statusAction.label}
        </button>
      ) : null}
    </div>
  );
});

const RadioValue = React.createContext<string | undefined>(undefined);
export const radioMocks = {
  DropdownMenuRadioGroup: RadioValue.Provider,
  DropdownMenuRadioItem: function RadioItem({
    children,
    onSelect,
    disabled,
    value,
  }: React.PropsWithChildren<{
    onSelect: () => void;
    disabled: boolean;
    value: string;
  }>) {
    const current = React.useContext(RadioValue);
    return (
      <button
        type='button'
        role='menuitemradio'
        aria-checked={value === current}
        disabled={disabled}
        onClick={onSelect}
      >
        {children}
      </button>
    );
  },
};

// Keep menu contents mounted so tests can invoke actions without a portal.
export const taskMenuMocks = {
  DropdownMenu: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  DropdownMenuContent: ({
    children,
    className,
    onCloseAutoFocus: _onCloseAutoFocus,
    sideOffset: _sideOffset,
    ...props
  }: React.HTMLAttributes<HTMLDivElement> & {
    className?: string;
    onCloseAutoFocus?: unknown;
    sideOffset?: unknown;
  }) => (
    <div role='menu' className={className} {...props}>
      {children}
    </div>
  ),
  DropdownMenuSub: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  DropdownMenuSubTrigger: ({
    children,
    className,
    inset: _inset,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    className?: string;
    inset?: unknown;
  }) => (
    <button type='button' className={className} {...props}>
      {children}
    </button>
  ),
  DropdownMenuSubContent: ({
    children,
    className,
    sideOffset: _sideOffset,
    ...props
  }: React.HTMLAttributes<HTMLDivElement> & {
    className?: string;
    sideOffset?: unknown;
  }) => (
    <div role='menu' className={className} {...props}>
      {children}
    </div>
  ),
  DropdownMenuSeparator: (props: React.HTMLAttributes<HTMLHRElement>) => (
    <hr {...props} />
  ),
  DropdownMenuItem: ({
    children,
    className,
    onSelect,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    className?: string;
    onSelect?: () => void;
  }) => (
    <button type='button' className={className} onClick={onSelect} {...props}>
      {children}
    </button>
  ),
  TooltipShortcut: ({ children }: { children: React.ReactNode }) => children,
};

export const MockTaskActionMenu = ({
  items,
}: {
  items: ReadonlyArray<{
    readonly items?: ReadonlyArray<{
      id: string;
      label: string;
      onClick: () => void;
      destructive?: boolean;
    }>;
    readonly id?: string;
    readonly label?: string;
    readonly destructive?: boolean;
    readonly onClick?: () => void;
  }>;
}) => (
  <div data-testid='task-row-action-menu'>
    {items
      .flatMap(item => (item.items ? [item, ...item.items] : [item]))
      .filter(item => item.id && item.label)
      .map(item => (
        <button
          key={item.id}
          type='button'
          data-menu-item-id={item.id}
          data-destructive={item.destructive ? 'true' : undefined}
          onClick={item.onClick}
        >
          {item.label}
        </button>
      ))}
  </div>
);
