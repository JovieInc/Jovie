import { Button } from '@jovie/ui';

/** Asks for the code an artist puts in their bio. */
export function GetCodeForm({
  getCodeAction,
}: {
  readonly getCodeAction: () => Promise<void>;
}) {
  return (
    <form action={getCodeAction}>
      <Button type='submit' variant='primary' size='lg'>
        Get Code
      </Button>
    </form>
  );
}
