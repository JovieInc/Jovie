import { recordScreenshotRunSource } from './source-provenance';

export default function globalSetup(): void {
  recordScreenshotRunSource();
}
