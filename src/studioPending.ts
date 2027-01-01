import type { PendingStudioEdit, StudioView } from './studioClient';
import type { QuickForgeDocument } from './forge';
import { portableForge } from './forgeSession';
import { sameJson } from './semanticJson';
export type HistoryReceipt = {
  sessionId:string; authorId:string; operationId:string; revision:number; redo:boolean;
};

export function historyReceiptState(receipt:HistoryReceipt, view:StudioView) {
  if (receipt.sessionId !== view.sessionId || !receipt.authorId || receipt.authorId !== view.authorId)
    return 'different' as const;
  const entry = view.history?.find(item => item.id === receipt.operationId);
  if (entry) return entry.author === receipt.authorId && entry.kind === (receipt.redo ? 'redo' : 'undo')
    && entry.revision > receipt.revision ? 'confirmed' as const : 'unknown' as const;
  // A missing row in the short activity list is never proof of rejection.
  return view.revision === receipt.revision ? 'retry' as const : 'unknown' as const;
}

export function readHistoryReceipt(key:string):HistoryReceipt|null {
  const value=localStorage.getItem(key);
  if (!value) return null;
  const receipt=JSON.parse(value);
  if (!receipt || typeof receipt.sessionId !== 'string' || typeof receipt.authorId !== 'string'
      || typeof receipt.operationId !== 'string' || !/^[0-9a-f-]{36}$/i.test(receipt.operationId)
      || !Number.isSafeInteger(receipt.revision) || receipt.revision < 0 || typeof receipt.redo !== 'boolean')
    throw Error('The saved Undo or Redo request is unreadable. Check shared history before clearing it.');
  return receipt;
}

/** Joining updates the acknowledged baseline, not the user's unresolved local
 * recipe. A draft explicitly set aside on the shared version stays parked. */
export function studioJoinDraft(
  sessionId: string,
  shared: QuickForgeDocument,
  local: QuickForgeDocument,
  pending: PendingStudioEdit | null,
) {
  const sameSession = pending?.sessionId === sessionId;
  return {
    document: sameSession ? local : shared,
    parked:
      !!pending &&
      (!sameSession ||
        (sameJson(portableForge(local), portableForge(shared)) &&
          !sameJson(portableForge(local), portableForge(pending.document)))),
  };
}
/** An uncertain acknowledgment must be resolved with its original operation,
 * baseline and bytes before a newer local draft becomes another transaction. */
export function retainedStudioProposal(
  sessionId: string,
  revision: number,
  document: QuickForgeDocument,
  pending: PendingStudioEdit | null,
  newId: () => string,
  base?: Pick<QuickForgeDocument, 'logic' | 'workshop'>,
): PendingStudioEdit {
  if (pending) {
    if (pending.sessionId !== sessionId)
      throw Error(
        'The retained edit belongs to another session. Export or review it before sharing new edits.',
      );
    return pending;
  }
  const packet = { sessionId, operationId: newId(), revision, document };
  if (!base) return packet;
  const workshopChanged = !sameJson(base.workshop, document.workshop);
  if (!workshopChanged && sameJson(base.logic, document.logic)) return packet;
  return {...packet, reviewBase: {
    logic: structuredClone(base.logic),
    ...(workshopChanged ? {workshopReviewed:true, workshop:structuredClone(base.workshop)} : {}),
  }};
}
