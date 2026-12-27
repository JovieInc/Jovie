import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ChatMarkdown } from './ChatMarkdown';

async function settled(container: HTMLElement) {
  await waitFor(() => {
    expect(
      container.querySelector('[data-source-markdown="ready"]')
    ).toBeTruthy();
  });
}

describe('ChatMarkdown', () => {
  it('paints plain starting words before handing off to markdown', async () => {
    const { container, rerender } = render(
      <ChatMarkdown isStreaming content='Here is' />
    );
    expect(container.querySelector('p')).toHaveTextContent('Here is');
    expect(container.querySelector('[data-source-markdown]')).toBeNull();
    rerender(<ChatMarkdown isStreaming content='Here is **more**' />);
    await settled(container);
    expect(screen.getByText('more').tagName).toBe('STRONG');
  });
  it('honors optional component overrides without waiting for source maps', () => {
    const { container } = render(
      <ChatMarkdown
        content='![proof](/api/admin/hud/linear-upload/asset/proof.png)'
        components={{
          img: ({ src }) => <span data-testid='custom-img'>{String(src)}</span>,
        }}
      />
    );
    expect(
      container.querySelector('[data-testid="custom-img"]')
    ).toHaveTextContent('/api/admin/hud/linear-upload/asset/proof.png');
  });
  it('renders a finished reply as markdown once source maps load', async () => {
    const { container } = render(
      <ChatMarkdown
        content={
          "Here's what I found for your release:\n\n- **Midnight Drive**: single, live now\n- 6 DSPs connected"
        }
      />
    );

    expect(
      container.querySelector('[data-source-markdown="pending"]')
    ).toBeTruthy();
    await settled(container);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Midnight Drive').tagName).toBe('STRONG');
    expect(container).not.toHaveTextContent('**');
    await expectNoA11yViolations(container);
  });

  it('renders a partial streamed chunk without raw markers', async () => {
    const { container } = render(
      <ChatMarkdown
        isStreaming
        content={"Here's what I found:\n\n- **Midnight Dri"}
      />
    );

    await settled(container);
    expect(container).toHaveTextContent('Midnight Dri');
    expect(container).not.toHaveTextContent('**');
    await expectNoA11yViolations(container);
  });

  it('draws each mention inside the sentence or list item that names it', async () => {
    const { container } = render(
      <ChatMarkdown
        content={'- Pitch [mention](#mention-0) **today**\n- [Rules](/rules)'}
        mentions={[<b key='0'>Night Swim</b>]}
      />
    );
    const items = () =>
      screen.getAllByRole('listitem').map(item => item.textContent);
    expect(items()).toEqual(['Pitch Night Swim today', 'Rules']);

    await settled(container);
    expect(items()).toEqual(['Pitch Night Swim today', 'Rules']);
    expect(screen.getByRole('link', { name: 'Rules' })).toHaveAttribute(
      'href',
      '/rules'
    );
  });

  it.each([
    ['41. That is the count.', 0],
    ['41) That is the count.', 0],
    ['1. Post the clip', 1],
    ['3. Post the clip\n4. Pin it', 2],
  ])('reads %j with %i list items', async (content, count) => {
    const { container } = render(<ChatMarkdown content={content} />);
    await settled(container);
    expect(screen.queryAllByRole('listitem')).toHaveLength(count);
    if (count === 0) expect(container).toHaveTextContent(content);
  });

  it('keeps long and right-to-left replies whole', async () => {
    const long =
      'Your deluxe anniversary edition is picking up saves in every city you toured last spring. '.repeat(
        6
      );
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ChatMarkdown content={long} />
        <ChatMarkdown content='إصدارك **ليلة في القاهرة** متاح الآن' />
      </div>
    );

    await settled(container);
    expect(container).toHaveTextContent(long.trim());
    expect(screen.getByText('ليلة في القاهرة').tagName).toBe('STRONG');
    await expectNoA11yViolations(container);
  });
});
