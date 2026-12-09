import type { BookmarkRecord, TagClockEntry } from '../types';

/**
 * Lexicographically sortable Hybrid Logical Clock (HLC):
 * `<13-digit-epoch-ms>-<4-digit-counter>-<deviceId>`
 */
export class HLCGenerator {
  private lastPhysical = 0;
  private counter = 0;

  constructor(private readonly nodeId: string) {}

  now(wallClockMs = Date.now()): string {
    if (wallClockMs > this.lastPhysical) {
      this.lastPhysical = wallClockMs;
      this.counter = 0;
    } else {
      this.counter += 1;
    }
    return this.format(this.lastPhysical, this.counter, this.nodeId);
  }

  observe(remoteHlc: string, wallClockMs = Date.now()): string {
    const parsed = parseHlc(remoteHlc);
    const maxPhysical = Math.max(wallClockMs, this.lastPhysical, parsed.physical);

    if (maxPhysical === this.lastPhysical && maxPhysical === parsed.physical) {
      this.counter = Math.max(this.counter, parsed.counter) + 1;
    } else if (maxPhysical === this.lastPhysical) {
      this.counter += 1;
    } else if (maxPhysical === parsed.physical) {
      this.lastPhysical = parsed.physical;
      this.counter = parsed.counter + 1;
    } else {
      this.lastPhysical = maxPhysical;
      this.counter = 0;
    }

    return this.format(this.lastPhysical, this.counter, this.nodeId);
  }

  private format(physical: number, counter: number, nodeId: string): string {
    const ts = String(physical).padStart(13, '0');
    const cnt = String(counter).padStart(4, '0');
    return `${ts}-${cnt}-${nodeId}`;
  }
}

export function parseHlc(hlc: string): { physical: number; counter: number; nodeId: string } {
  const [ts = '0', cnt = '0', ...rest] = hlc.split('-');
  return {
    physical: Number.parseInt(ts, 10) || 0,
    counter: Number.parseInt(cnt, 10) || 0,
    nodeId: rest.join('-'),
  };
}

export function compareHlc(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Deterministic field-level LWW + Tag LWW-Element-Set merge.
 * Preserves manual summary edits over automated summaries.
 */
export function mergeBookmarkRecords(
  local: BookmarkRecord,
  remote: BookmarkRecord,
): BookmarkRecord {
  const winner = compareHlc(remote.hlc, local.hlc) > 0 ? remote : local;

  const titleFromRemote =
    compareHlc(remote.fieldClocks.title, local.fieldClocks.title) > 0;
  const folderFromRemote =
    compareHlc(remote.fieldClocks.folderId, local.fieldClocks.folderId) > 0;

  let summaryFromRemote =
    compareHlc(remote.fieldClocks.summary, local.fieldClocks.summary) > 0;

  // Never let an automated summary overwrite a user-edited summary
  if (local.summaryLockedByUser && !remote.summaryLockedByUser) {
    summaryFromRemote = false;
  } else if (!local.summaryLockedByUser && remote.summaryLockedByUser) {
    summaryFromRemote = true;
  }

  const mergedTagClock: Record<string, TagClockEntry> = { ...local.tagClock };
  for (const [tag, rEntry] of Object.entries(remote.tagClock)) {
    const lEntry = mergedTagClock[tag];
    if (!lEntry) {
      mergedTagClock[tag] = rEntry;
      continue;
    }
    const addedAt = compareHlc(rEntry.addedAt, lEntry.addedAt) > 0 ? rEntry.addedAt : lEntry.addedAt;
    let deletedAt: string | undefined;
    if (lEntry.deletedAt && rEntry.deletedAt) {
      deletedAt =
        compareHlc(rEntry.deletedAt, lEntry.deletedAt) > 0
          ? rEntry.deletedAt
          : lEntry.deletedAt;
    } else {
      deletedAt = lEntry.deletedAt ?? rEntry.deletedAt;
    }
    mergedTagClock[tag] = deletedAt ? { addedAt, deletedAt } : { addedAt };
  }

  const activeTags = Object.entries(mergedTagClock)
    .filter(([, entry]) => !entry.deletedAt || compareHlc(entry.addedAt, entry.deletedAt) > 0)
    .map(([tag]) => tag)
    .sort();

  const summarySourceRecord = summaryFromRemote ? remote : local;

  return {
    ...winner,
    title: titleFromRemote ? remote.title : local.title,
    folderId: folderFromRemote ? remote.folderId : local.folderId,
    summary: summarySourceRecord.summary,
    summarySource: summarySourceRecord.summarySource,
    summaryStatus: summarySourceRecord.summaryStatus,
    summaryLockedByUser: summarySourceRecord.summaryLockedByUser,
    tags: activeTags,
    tagClock: mergedTagClock,
    fieldClocks: {
      title: titleFromRemote ? remote.fieldClocks.title : local.fieldClocks.title,
      summary: summarySourceRecord.fieldClocks.summary,
      folderId: folderFromRemote ? remote.fieldClocks.folderId : local.fieldClocks.folderId,
    },
    createdAt: Math.min(local.createdAt, remote.createdAt),
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
  };
}
