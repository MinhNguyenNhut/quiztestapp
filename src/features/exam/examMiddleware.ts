/**
 * Exam-session middleware.
 *
 * Bridges the local exam slice to the submissions API:
 *
 *  - answer updates   -> debounce-dispatch `saveAnswer(submissionId, ...)`
 *                        to persist answers as the candidate types. The
 *                        submissionSlice tracks the lifecycle and examSlice
 *                        mirrors it into `autoSaveStatus`.
 * `saveAnswer` requires a `submissionId` which the exam slice doesn't
 * track locally. The middleware looks at `submission.current?.id` from
 * the store, so candidates MUST dispatch `createSubmission` before the
 * first answer update. Without a current submission the local answer is
 * still preserved in the exam slice.
 */
import { createListenerMiddleware, isAnyOf } from '@reduxjs/toolkit';
import type { TypedStartListening } from '@reduxjs/toolkit';
import type { AnyAnswer } from '../../types/answer.ts';
import type { AppDispatch, RootState } from '../store.ts';
import { saveAnswer } from '../submissions/submissionSlice.ts';
import { setAnswer, setReadingChildAnswer } from './examSlice.ts';

export const examMiddleware = createListenerMiddleware();

const AUTOSAVE_DEBOUNCE_MS = 600;

type StartAppListening = TypedStartListening<RootState, AppDispatch>;

const startAppListening = examMiddleware.startListening as unknown as StartAppListening;

interface PendingAnswerSave {
  timer: ReturnType<typeof setTimeout>;
  payload: { submissionId: string; questionId: string; value: AnyAnswer };
}

const pendingTimers = new Map<string, Map<string, PendingAnswerSave>>();
const inFlightWrites = new Map<string, Set<Promise<unknown>>>();
const failedWrites = new Map<
  string,
  Map<string, PendingAnswerSave['payload']>
>();

const isAnswerAction = isAnyOf(setAnswer, setReadingChildAnswer);

function saveAndTrack(
  dispatch: AppDispatch,
  payload: { submissionId: string; questionId: string; value: AnyAnswer },
): Promise<unknown> {
  const write = dispatch(saveAnswer(payload)).unwrap();
  const writes = inFlightWrites.get(payload.submissionId) ?? new Set<Promise<unknown>>();
  writes.add(write);
  inFlightWrites.set(payload.submissionId, writes);
  const removeWrite = () => {
    writes.delete(write);
    if (writes.size === 0) inFlightWrites.delete(payload.submissionId);
  };
  void write.then(
    () => {
      const failed = failedWrites.get(payload.submissionId);
      if (failed?.get(payload.questionId) === payload) {
        failed.delete(payload.questionId);
        if (failed.size === 0) failedWrites.delete(payload.submissionId);
      }
      removeWrite();
    },
    () => {
      const failed = failedWrites.get(payload.submissionId) ?? new Map();
      failed.set(payload.questionId, payload);
      failedWrites.set(payload.submissionId, failed);
      removeWrite();
    },
  );
  return write;
}

export async function flushPendingAnswerSaves(
  submissionId: string,
  dispatch: AppDispatch,
): Promise<void> {
  const pendingSaves = pendingTimers.get(submissionId);
  const pendingPayloads = new Map<string, PendingAnswerSave['payload']>();
  if (pendingSaves) {
    for (const pending of pendingSaves.values()) {
      clearTimeout(pending.timer);
      pendingPayloads.set(pending.payload.questionId, pending.payload);
    }
    pendingTimers.delete(submissionId);
  }

  await Promise.all(
    [...(inFlightWrites.get(submissionId) ?? [])].map((write) =>
      write.catch(() => undefined),
    ),
  );

  const failed = failedWrites.get(submissionId);
  failed?.forEach((payload, questionId) => {
    if (!pendingPayloads.has(questionId)) pendingPayloads.set(questionId, payload);
  });
  await Promise.all(
    [...pendingPayloads.values()].map((payload) => saveAndTrack(dispatch, payload)),
  );
}

startAppListening({
  matcher: isAnswerAction,
  effect: async (action, api) => {
    const state = api.getState();
    const submission = state.submission.current;
    if (!submission) return; // not yet submitted to backend
    if (!isAnswerAction(action)) return;
    const { questionId } = action.payload;
    const value = state.exam.answers[questionId];
    if (!value) return;
    const submissionId = submission.id;
    const submissionTimers = pendingTimers.get(submissionId) ?? new Map();
    const existing = submissionTimers.get(questionId);
    if (existing) clearTimeout(existing.timer);

    const timer = setTimeout(() => {
      submissionTimers.delete(questionId);
      if (submissionTimers.size === 0) pendingTimers.delete(submissionId);
      void saveAndTrack(api.dispatch, { submissionId, questionId, value }).catch(() => undefined);
    }, AUTOSAVE_DEBOUNCE_MS);

    submissionTimers.set(questionId, {
      timer,
      payload: { submissionId, questionId, value },
    });
    pendingTimers.set(submissionId, submissionTimers);
  },
});

/** Silence unused-isAnyOf import — kept exported for callers that want a
 *  combined matcher for tests. */
export const _examActionMatchers = isAnyOf;
