// Keep selected files in this tab only, across the Home -> Chat client navigation.
let pending: { profileId: string; files: File[] } | undefined;
export function stageHomeFiles(profileId: string, files: FileList | File[]) {
  const selection = { profileId, files: Array.from(files) };
  pending = selection;
  setTimeout(() => {
    if (pending === selection) pending = undefined;
  }, 60000);
}
export function takeHomeFiles(profileId: string) {
  if (pending?.profileId !== profileId) return [];
  const { files } = pending;
  pending = undefined;
  return files;
}
