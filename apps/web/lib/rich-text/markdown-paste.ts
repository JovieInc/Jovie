import { DOMParser } from '@tiptap/pm/model';
import type { EditorProps } from '@tiptap/pm/view';
import { remark } from 'remark';
import remarkGfm from 'remark-gfm';
import remarkHtml from 'remark-html';

const markdown = remark()
  .use(remarkGfm)
  .use(remarkHtml, {
    sanitize: {
      tagNames: [
        'p',
        'h1',
        'h2',
        'h3',
        'ul',
        'ol',
        'li',
        'blockquote',
        'hr',
        'strong',
        'em',
        'del',
        'pre',
        'code',
        'br',
        'a',
        'input',
      ],
      attributes: {
        a: ['href'],
        ol: ['start'],
        input: ['checked', 'disabled', ['type', 'checkbox']],
      },
      required: { input: { type: 'checkbox', disabled: true } },
      protocols: { href: ['http', 'https', 'mailto'] },
    },
  });

const markdownShortcut =
  /^(?:#{1,3}\s|[-*+]\s|\d+\.\s|\[(?: |x)?\]\s|>\s|---\s*$)|\*\*[^*\n]+\*\*/im;

export const pasteMarkdown: NonNullable<EditorProps['handlePaste']> = (
  view,
  event
) => {
  const clipboard = event.clipboardData;
  const plainText = clipboard?.getData('text/plain');
  if (
    !plainText ||
    clipboard?.getData('text/html') ||
    !markdownShortcut.test(plainText) ||
    view.state.selection.$from.parent.type.spec.code
  ) {
    return false;
  }

  const template = view.dom.ownerDocument.createElement('template');
  template.innerHTML = String(
    markdown.processSync(
      plainText.replace(/^\[( |x)?\] /gim, (_, checked: string | undefined) => {
        const checkbox = ['[', checked?.toLowerCase() || ' ', ']'].join('');
        return ['-', checkbox, ''].join(' ');
      })
    )
  );

  for (const checkbox of template.content.querySelectorAll<HTMLInputElement>(
    'li input[type="checkbox"]'
  )) {
    const item = checkbox.closest('li');
    if (!item || item.parentElement?.tagName !== 'UL') continue;
    const list = item.parentElement;
    // A mixed Markdown list stays a normal list, preserving its non-task items.
    if (
      Array.from(list.children).every(child =>
        child.querySelector(':scope > input, :scope > p > input')
      )
    ) {
      list.dataset.type = 'taskList';
    }
    item.dataset.type = 'taskItem';
    item.dataset.checked = String(checkbox.checked);
  }
  for (const checkbox of template.content.querySelectorAll('input'))
    checkbox.remove();
  for (const link of template.content.querySelectorAll('a')) {
    if (!/^(?:https?:|mailto:)/i.test(link.getAttribute('href') ?? ''))
      link.replaceWith(...link.childNodes);
  }

  const slice = DOMParser.fromSchema(view.state.schema).parseSlice(
    template.content
  );
  if (!slice.size) return false;
  view.dispatch(
    view.state.tr
      .replaceSelection(slice)
      .setMeta('paste', true)
      .setMeta('uiEvent', 'paste')
      .scrollIntoView()
  );
  return true;
};
