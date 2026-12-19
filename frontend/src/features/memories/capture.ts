import type { Asset, Memory } from '../../api';

export function capture(memory: Memory, asset?: Asset) {
  // The memory's original timestamp may belong to a different attachment.
  const onlyFile = memory.assets.length === 1 ? memory.assets[0] : undefined;
  const source =
    asset && (asset.capturedAt || !onlyFile)
      ? asset
      : memory.capturedAt || !onlyFile
        ? memory
        : onlyFile;
  return {
    capturedAt: source.capturedAt,
    unzoned: Boolean(source.capturedAt && source.captureTimeUnzoned),
  };
}
