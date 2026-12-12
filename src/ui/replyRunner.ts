import {
  analyzeReply as engineAnalyzeReply,
  applyReply as engineApplyReply,
  type Conversation,
  type Draft,
  type EditChoice,
  type ReplyAnalysis,
  type Review,
} from '../engine';

export interface ReplyEngineApi {
  analyzeReply: (
    conv: Conversation,
    review: Review,
    draft: Draft,
    replyText: string,
    opts?: { scopeId?: string },
  ) => ReplyAnalysis;
  applyReply: (
    conv: Conversation,
    review: Review,
    draft: Draft,
    analysis: ReplyAnalysis,
    acceptedIds: string[],
    choices?: Record<string, EditChoice>,
  ) => { conversation: Conversation; review: Review; draft: Draft };
}

declare global {
  interface Window {
    __briefReadyReplyEngine?: Partial<ReplyEngineApi>;
  }
}

export function getReplyEngine(): ReplyEngineApi {
  const custom = typeof window !== 'undefined' ? window.__briefReadyReplyEngine : undefined;
  return {
    analyzeReply: custom?.analyzeReply ?? engineAnalyzeReply,
    applyReply: custom?.applyReply ?? engineApplyReply,
  };
}
