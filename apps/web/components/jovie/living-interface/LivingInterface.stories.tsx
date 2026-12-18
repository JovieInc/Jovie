import { Input } from '@jovie/ui/atoms/input';
import { RadioGroup, RadioGroupItem } from '@jovie/ui/atoms/radio-group';
import { JovieO } from '@jovie/ui/brand';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Home, MessageCircle, Music2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AppShellFrame } from '@/components/organisms/AppShellFrame';
import {
  type Answer,
  decision,
  parseAnswer,
  type Receipt,
  resolveAnswer,
} from './decision.fixture';
import './proof.css';

const key = `proof:${decision.scope}:${decision.id}:${decision.revision}`;
function read(): Receipt {
  const value = sessionStorage.getItem(key);
  return value === 'denied' || value === 'superseded'
    ? value
    : (parseAnswer(value ?? '') ?? null);
}

function Choices({ chat }: { readonly chat: boolean }) {
  const [receipt, setReceipt] = useState(read);
  const [draft, setDraft] = useState<Answer>();
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [fail, setFail] = useState(false);
  const selected =
    receipt === 'music' || receipt === 'profile' ? receipt : draft;
  function record(next: Receipt) {
    if (next) sessionStorage.setItem(key, next);
    else sessionStorage.removeItem(key);
    setReceipt(next);
    setMessage('');
    setFail(false);
    if (!next) {
      setDraft(undefined);
      setText('');
    }
  }
  function submit(answer?: Answer) {
    if (!answer) {
      setMessage('Which one? Enter the exact option name.');
      return;
    }
    setDraft(answer);
    const result = resolveAnswer(read(), { ...decision, answer });
    if (result !== 'accept') {
      setReceipt(read());
      setMessage(result);
      return;
    }
    if (fail) {
      setFail(false);
      setMessage('Couldn’t save. Your choice is still selected.');
      return;
    }
    record(answer);
  }
  return (
    <section className='question' data-placement={chat ? 'chat' : 'start'}>
      <small>{chat ? 'Chat · Jovie' : 'Start · Setup'}</small>
      <h2 id='question'>{decision.prompt}</h2>
      {decision.tool.renderer === 'artifact' && (
        <RadioGroup
          aria-labelledby='question'
          value={selected ?? ''}
          disabled={!!receipt}
          onValueChange={v => setDraft(parseAnswer(v))}
        >
          {decision.options.map(option => (
            <label key={option.id} htmlFor={option.id}>
              <RadioGroupItem id={option.id} value={option.id} />
              {option.label}
            </label>
          ))}
        </RadioGroup>
      )}
      <p role='status'>
        {message ||
          (receipt === 'denied'
            ? 'Access denied'
            : receipt === 'superseded'
              ? 'Superseded · read only'
              : receipt
                ? 'Saved'
                : 'Choose one option.')}
      </p>
      <button
        type='button'
        disabled={!draft || !!receipt}
        onClick={() => submit(draft)}
      >
        {message.startsWith('Couldn’t') ? 'Retry' : 'Continue'}
      </button>
      {chat && (
        <form
          onSubmit={e => {
            e.preventDefault();
            submit(parseAnswer(text));
          }}
        >
          <Input
            aria-label='Text answer'
            placeholder='Or type your answer'
            value={text}
            onChange={e => setText(e.target.value)}
          />
          <button type='submit' disabled={!!receipt}>
            Send
          </button>
        </form>
      )}
      <details>
        <summary>Test conditions</summary>
        <button
          type='button'
          disabled={!!receipt}
          onClick={() => setFail(true)}
        >
          {fail ? 'Failure armed' : 'Fail next save'}
        </button>
        <button
          type='button'
          disabled={!!receipt}
          onClick={() => record('denied')}
        >
          Deny
        </button>
        <button
          type='button'
          disabled={!!receipt}
          onClick={() => record('superseded')}
        >
          Supersede
        </button>
        <button type='button' onClick={() => record(null)}>
          Reset demo
        </button>
      </details>
    </section>
  );
}

function Canvas() {
  const [phase, setPhase] = useState<
    'idle' | 'working' | 'partial' | 'ready' | 'error'
  >('idle');
  const [filter, setFilter] = useState('');
  const [still, setStill] = useState(false);
  const [paused, setPaused] = useState(false);
  const node = useRef<HTMLDivElement>(null);
  const busy = phase === 'working' || phase === 'partial';
  const idle = phase === 'idle';
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(
      () => setPhase(phase === 'working' ? 'partial' : 'ready'),
      phase === 'working' ? 1800 : 900
    );
    return () => clearTimeout(timer);
  }, [busy, phase]);
  useEffect(() => {
    const element = node.current;
    if (!element) return;
    let visible = true;
    const update = () => setPaused(document.hidden || !visible);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(element);
    document.addEventListener('visibilitychange', update);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return (
    <section className='canvas'>
      <div
        className='window'
        ref={node}
        data-phase={phase}
        data-still={still}
        data-paused={paused}
      >
        <div className='origin'>
          <JovieO
            size={32}
            state={busy ? 'loading' : phase === 'error' ? 'error' : 'idle'}
          />
          <div role='status'>
            {
              {
                idle: 'Show my releases',
                working: 'Opening releases…',
                partial: 'Reading track titles…',
                ready: 'Releases · Demo library',
                error: 'Library unavailable',
              }[phase]
            }
          </div>
        </div>
        {!idle && phase !== 'error' && (
          <div className='result' aria-busy={busy}>
            {phase !== 'working' && (
              <Input
                type='search'
                aria-label='Filter releases'
                value={filter}
                placeholder='Filter releases'
                onChange={e => setFilter(e.target.value)}
              />
            )}
            {phase === 'ready' &&
              ['After Hours', 'Low Tide']
                .filter(title =>
                  title.toLowerCase().includes(filter.toLowerCase())
                )
                .map(title => <h2 key={title}>{title}</h2>)}
            {phase === 'ready' &&
              !['after hours', 'low tide'].some(title =>
                title.includes(filter.toLowerCase())
              ) && <p>No matching releases.</p>}
          </div>
        )}
        <footer>
          <button
            type='button'
            onClick={e => {
              setStill(e.detail === 0);
              setPhase(idle || phase === 'error' ? 'working' : 'idle');
            }}
          >
            {idle
              ? 'Open'
              : busy
                ? 'Cancel'
                : phase === 'error'
                  ? 'Retry'
                  : 'Return'}
          </button>
          {busy && (
            <button type='button' onClick={() => setPhase('error')}>
              Simulate error
            </button>
          )}
          {phase === 'error' && (
            <button type='button' onClick={() => setPhase('idle')}>
              Return
            </button>
          )}
        </footer>
      </div>
    </section>
  );
}

function Shell() {
  return (
    <section className='samples'>
      {(
        [
          ['No rim', 52],
          ['Uniform rim', 52],
          ['Width study', 48],
        ] as const
      ).map(([label, width]) => (
        <div key={label}>
          <p>
            {label} · {width} px
          </p>
          <div className='sample' data-rim={label !== 'No rim'}>
            <AppShellFrame
              placeholder
              sidebar={
                <aside style={{ width }}>
                  <JovieO size={24} />
                  <Home />
                  <MessageCircle />
                  <Music2 />
                </aside>
              }
              header={<strong>Library</strong>}
              main={<span>Releases</span>}
            />
          </div>
        </div>
      ))}
    </section>
  );
}

function Proof() {
  const [tab, setTab] = useState('Canvas');
  return (
    <div className='living-proof'>
      <nav>
        {['Canvas', 'Start', 'Chat', 'Shell'].map(name => (
          <button
            type='button'
            aria-pressed={tab === name}
            key={name}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </nav>
      {tab === 'Canvas' ? (
        <Canvas />
      ) : tab === 'Shell' ? (
        <Shell />
      ) : (
        <Choices chat={tab === 'Chat'} />
      )}
    </div>
  );
}

export default {
  title: 'Research/Living interface',
  component: Proof,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Proof>;
export const Study: StoryObj<typeof Proof> = {};

export const PlacementParity: StoryObj<typeof Proof> = {
  play: async ({ canvas, userEvent }) => {
    const click = (name: string) =>
      userEvent.click(canvas.getByRole('button', { name }));
    const labels = () =>
      canvas
        .getAllByRole('radio')
        .map(item => item.closest('label')?.textContent);
    const matches = (values: (string | null | undefined)[]) =>
      values.length === decision.options.length &&
      values.every((value, i) => value === decision.options[i].label);
    await click('Start');
    await userEvent.click(canvas.getByText('Test conditions'));
    await click('Reset demo');
    if (!matches(labels()) || matches(labels().reverse())) {
      throw new Error('Start order or drift detection failed');
    }
    await userEvent.click(canvas.getByRole('radio', { name: 'My Profile' }));
    await click('Fail next save');
    await click('Continue');
    await click('Retry');
    await click('Chat');
    const saved = canvas.getByRole('radio', {
      name: 'My Profile',
      checked: true,
    });
    if (!matches(labels()) || !saved.hasAttribute('disabled')) {
      throw new Error('Chat lost the locked Start answer');
    }
    await click('Reset demo');
    await userEvent.type(canvas.getByRole('textbox'), 'my');
    await click('Send');
    canvas.getByText('Which one? Enter the exact option name.');
    await click('Supersede');
    if (
      canvas.getAllByRole('radio').some(item => !item.hasAttribute('disabled'))
    ) {
      throw new Error('Superseded options are writable');
    }
    await click('Reset demo');
  },
};
