import { useState } from 'react';
import { resolveUnconfirmed, UploadBatch } from '../uploadBatch';
import { accessDenied, checkDuplicates, recheckDuplicates } from './checkDuplicates';
import { CheckContext, Match } from './duplicateApi';
import { PendingReview, Plan } from './plan';

export type Race = { file: File; match: Match };
export type CheckResult = { races: Race[]; failed: boolean };

export function useDuplicateCheck() {
  const [progress, setProgress] = useState<number>();
  const [failed, setFailed] = useState(false);
  const [review, setReview] = useState<PendingReview>();
  const [result, setResult] = useState<CheckResult>();
  const clear = () => {
    setFailed(false);
    setReview(undefined);
    setResult(undefined);
  };

  async function prepare(context: CheckContext, batch: UploadBatch, decision?: Plan | 'bypass') {
    clear();
    if (decision && decision !== 'bypass') {
      decision.apply();
      return true;
    }
    const { session, collectionId, signal } = context;
    await resolveUnconfirmed(batch, session, collectionId, signal);
    signal.throwIfAborted();
    // Every unresolved action must appear in the next review and its totals.
    // A stale link must never become an upload without a fresh confirmation.
    const items = batch.items.filter((item) => !item.complete && !item.linked && !item.skipped);
    for (const item of items) {
      if (item.link || item.copy) {
        item.link = undefined;
        item.copy = false;
        item.stale = true;
      }
    }
    if (!items.length) return true;
    if (decision === 'bypass') {
      if (!items.some((item) => item.stale)) return true;
      setReview({ batch, items, incomplete: true, groups: [] });
      return false;
    }
    setProgress(0);
    try {
      const check = await checkDuplicates(
        context,
        items.map((item) => item.file),
        setProgress,
      );
      signal.throwIfAborted();
      if (!check.groups.length && !check.incomplete && !items.some((i) => i.stale)) return true;
      setReview({ ...check, items, batch });
    } catch (error) {
      if (accessDenied(error) || signal.aborted) throw error;
      setFailed(true);
    } finally {
      setProgress(undefined);
    }
    return false;
  }

  async function finish(context: CheckContext, batch: UploadBatch) {
    const files = new Map<string, File>();
    for (const item of batch.items) {
      if (item.complete && item.upload && !item.copy) files.set(item.upload.assetId, item.file);
    }
    try {
      const matches = await recheckDuplicates(context, [...files.keys()]);
      const races = matches.flatMap((match) => {
        const file = files.get(match.id);
        return file ? [{ file, match }] : [];
      });
      if (!races.length) return false;
      setResult({ races, failed: false });
    } catch (error) {
      if (accessDenied(error) || context.signal.aborted) throw error;
      setResult({ races: [], failed: true });
    }
    return true;
  }
  return { progress, failed, review, result, clear, prepare, finish };
}
