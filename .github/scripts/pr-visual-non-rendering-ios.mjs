// iOS core modules with no rendered UI (readback, telemetry)
export const IOS_NON_RENDERING_FILES = [
  // iOS eyes-free readback processing and its unit test emit no rendered UI.
  'apps/ios/Jovie/Core/ChatRepository.swift',
  'apps/ios/Jovie/Core/VoiceCaptureContracts.swift',
  'apps/ios/JovieTests/ChatRepositoryTests.swift',
  // JOV-16584: telemetry dispatch has no rendered output.
  'apps/ios/Jovie/Core/Observability/Observability.swift',
  // Event-name and level enums for that telemetry; nothing here draws.
  'apps/ios/Jovie/Core/Observability/ObservabilityTypes.swift',
];
