import type { Metadata } from 'next';
import { SetupShellCanvas } from './SetupShellCanvas';

export const runtime = 'nodejs';

export const metadata: Metadata = {
  title: 'Set up',
  description: 'Finish setting up your Jovie profile inside the app shell',
};

export default function SetupPage() {
  return <SetupShellCanvas />;
}
