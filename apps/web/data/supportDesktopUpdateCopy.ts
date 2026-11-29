/**
 * Desktop updater UI copy (JOV-6683). Product-UI register: short, literal,
 * no em dashes, state shown once.
 */
export const DESKTOP_UPDATE_COPY = {
  menu: {
    readyLabel: 'Restart to update',
    errorLabel: 'Update failed, retry',
    updateToLabel: (version: string) => `Update to ${version}`,
    downloadingLabel: (percent: number) =>
      `Downloading ${Math.round(percent)}%`,
  },
  modal: {
    // The build ID stays out of every heading; the panel's mark carries it as
    // a tooltip. Staging IDs are long and the headline is the state.
    availableTitle: 'Update Available',
    downloadingTitle: 'Downloading Update',
    readyTitle: 'Update Ready',
    errorTitle: 'Update Did Not Download',
    released: (date: string) => `Released ${date}`,
    downloadingDescription: 'Keep working. Jovie tells you when it is ready.',
    // ShipIt aborts the install if Jovie is reopened mid-swap (2026-09-29).
    readyDescription:
      'Jovie closes, installs and reopens by itself. This can take a minute, so do not reopen it.',
    errorDescription: 'Check your connection and try again.',
    errorFinalDescription:
      'Download the latest version from jov.ie/download to update.',
    notesHeading: "What's New",
    notesFallbackLabel: 'Read the Release Notes',
    downloadAction: 'Download',
    restartAction: 'Restart To Update',
    retryAction: 'Try Again',
    laterAction: 'Later',
    continueWorkingAction: 'Continue Working',
    progressLabel: 'Download Progress',
    manualDownloadAction: 'Download the latest version',
    transferred: (done: string, total: string) => `${done} of ${total}`,
    speed: (rate: string) => `${rate}/s`,
  },
} as const;
