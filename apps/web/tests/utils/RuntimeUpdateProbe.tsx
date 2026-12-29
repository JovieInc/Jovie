import { useId } from 'react';
import { useRuntimeUpdate } from '@/components/shell/RuntimeUpdateProvider';
// Exercise explicit install/retry via the context without a second shell CTA.
export function UpdateProbe() {
  const descriptionId = useId();
  const update = useRuntimeUpdate();
  return update?.available ? (
    <>
      <button
        type='button'
        disabled={update.busy}
        aria-describedby={descriptionId}
        onClick={update.apply}
      >
        {update.title}
      </button>
      <span id={descriptionId} hidden>
        {update.description}
      </span>
    </>
  ) : null;
}
