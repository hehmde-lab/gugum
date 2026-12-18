// Dropped files lack the directory picker's webkitRelativePath. Keep the
// equivalent path locally for comparing selections without renaming the file.
const droppedPaths = new WeakMap<File, string>();

export function folderPath(file: File): string {
  return droppedPaths.get(file) ?? file.webkitRelativePath ?? '';
}

async function collect(entry: FileSystemEntry, parent: string, files: File[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    if (parent) droppedPaths.set(file, parent + file.name);
    files.push(file);
    return;
  }

  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const path = parent + entry.name + '/';
  // A directory can span multiple batches. Only an empty batch ends the listing.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (!batch.length) return;
    for (const child of batch) await collect(child, path, files);
  }
}

export async function readDroppedMedia(transfer: DataTransfer): Promise<File[]> {
  // The browser protects the drag data store once the synchronous drop handler returns.
  const roots = Array.from(transfer.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.() ?? item.getAsFile());
  if (!roots.length) return Array.from(transfer.files);

  const files: File[] = [];
  for (const root of roots) {
    if (root instanceof File) files.push(root);
    else if (root) await collect(root, '', files);
  }
  return files;
}
