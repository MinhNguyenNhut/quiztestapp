import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Grid,
  Snackbar,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { store, useAppDispatch, useAppSelector } from '../features/store';
import { isQuizUnlimitedTime } from '../types/quiz';
import {
  clearAnswer,
  expireTimer,
  EXAM_SESSION_STORAGE_KEY_PREFIX,
  getExamSession,
  goToQuestion,
  hydrateSession,
  nextQuestion,
  previousQuestion,
  resetSession,
  setAutoSaveStatus,
  tickTimer,
  toggleFlag,
} from '../features/exam/examSlice';
import {
  createSubmission,
  fetchSubmission,
  saveAnswer,
  submitSubmission,
} from '../features/submissions/submissionSlice';
import { flushPendingAnswerSaves } from '../features/exam/examMiddleware';
import { fetchQuizById } from '../features/quiz/quizSlice';
import type { ExamSessionState } from '../features/exam/examSlice';
import type { Quiz, Submission } from '../types';
import { useFullscreen } from '../shared/hooks/useFullscreen';
import { useNetworkStatus } from '../shared/hooks/useNetworkStatus';
import { useKeyboardShortcuts } from '../shared/hooks/useKeyboardShortcuts';
import { useAutoSave } from '../shared/hooks/useAutoSave';
import { ExamHeader } from '../components/exam/ExamHeader';
import { ExamSidebar } from '../components/exam/ExamSidebar';
import { QuestionCard } from '../components/exam/QuestionCard';
import { QuestionPalette } from '../components/exam/QuestionPalette';
import { ExamFooter } from '../components/exam/ExamFooter';
import { TimerCard } from '../components/exam/TimerCard';
import { ProgressCard } from '../components/exam/ProgressCard';
import { CandidateMiniCard } from '../components/exam/CandidateMiniCard';
import ConfirmDialog from '../components/common/ConfirmDialog/ConfirmDialog';

export default function ExamPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { t } = useTranslation();

  const quizzes = useAppSelector(state => state.quiz.quizzes);
  const sessionQuizId = useAppSelector((state) => state.exam.quizId);
  const sessionCandidate = useAppSelector((state) => state.exam.candidate);
  const sessionStartedAt = useAppSelector((state) => state.exam.startedAt);
  const sessionIsSubmitted = useAppSelector((state) => state.exam.isSubmitted);
  const sessionSubmissionId = useAppSelector((state) => state.exam.submissionId);
  const submissionId = useAppSelector((state) => state.submission.current?.id ?? null);
  const submissionQuizId = useAppSelector((state) => state.submission.current?.quizId ?? null);
  const submissionStatus = useAppSelector((state) => state.submission.current?.status ?? null);
  const [quizLoadError, setQuizLoadError] = useState<{ quizId: string; message: string } | null>(null);
  const [restoreError, setRestoreError] = useState<{ quizId: string; message: string } | null>(null);
  const [restoredQuizId, setRestoredQuizId] = useState<string | null>(null);
  const submissionRequestedForId = useRef<string | null>(null);

  const quiz: Quiz | null = useMemo(
    () => quizzes.find((q) => q.id === id) ?? null,
    [quizzes, id]
  );

  useEffect(() => {
    if (!id || quiz) return;
    let active = true;
    void dispatch(fetchQuizById(id))
      .unwrap()
      .catch((error: unknown) => {
        if (active) {
          setQuizLoadError({
            quizId: id,
            message: error instanceof Error ? error.message : t('errors.quizNotFound'),
          });
        }
      });
    return () => {
      active = false;
    };
  }, [dispatch, id, quiz, t]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (sessionQuizId === id && sessionStartedAt) {
        setRestoredQuizId(id);
        return;
      }

      try {
        const savedSession = sessionStorage.getItem(EXAM_SESSION_STORAGE_KEY_PREFIX + id);
        if (savedSession) {
          const parsed: unknown = JSON.parse(savedSession);
          if (!isStoredExamSession(parsed, id)) {
            throw new Error(t('exam.restoreFailed'));
          }
          dispatch(
            hydrateSession({
              ...parsed,
              submissionId: parsed.submissionId ?? null,
              autoSaveStatus: 'idle',
            }),
          );
        }
      } catch (error) {
        setRestoreError({
          quizId: id,
          message: error instanceof Error ? error.message : t('exam.restoreFailed'),
        });
      } finally {
        setRestoredQuizId(id);
      }
    });
    return () => {
      active = false;
    };
  }, [dispatch, id, sessionQuizId, sessionStartedAt, t]);

  useEffect(() => {
    if (!id || restoredQuizId !== id || !sessionSubmissionId) return;
    if (submissionId === sessionSubmissionId && submissionQuizId === id) return;
    if (submissionRequestedForId.current === sessionSubmissionId) return;

    submissionRequestedForId.current = sessionSubmissionId;
    void dispatch(fetchSubmission(sessionSubmissionId))
      .unwrap()
      .then((submission) => {
        if (submission.id !== sessionSubmissionId || submission.quizId !== id) {
          throw new Error(t('exam.restoreFailed'));
        }
      })
      .catch((error: unknown) => {
        setRestoreError({
          quizId: id,
          message: error instanceof Error ? error.message : t('exam.restoreFailed'),
        });
      });
  }, [dispatch, id, restoredQuizId, sessionSubmissionId, submissionId, submissionQuizId, t]);

  useEffect(() => {
    if (!quiz) return;
    if (restoredQuizId !== quiz.id || restoreError?.quizId === quiz.id) return;
    if (sessionQuizId !== quiz.id) return;
    if (submissionId && submissionQuizId === quiz.id) return;
    if (sessionSubmissionId) return;
    if (submissionRequestedForId.current === quiz.id) return;

    submissionRequestedForId.current = quiz.id;
    void dispatch(createSubmission({
        quizId: sessionQuizId,
        candidate: (sessionCandidate ?? {}) as Submission['candidate'],
      }))
      .unwrap()
      .then(async (submission) => {
        try {
          const currentSession = getExamSession(store.getState());
          if (currentSession.quizId !== quiz.id) return;
          sessionStorage.setItem(
            EXAM_SESSION_STORAGE_KEY_PREFIX + quiz.id,
            JSON.stringify({ ...currentSession, autoSaveStatus: 'idle' }),
          );
        } catch (error) {
          console.error('Unable to persist the exam session:', error);
          dispatch(setAutoSaveStatus('error'));
        }

        const savedAnswers = store.getState().exam.answers;
        const answerWrites = Object.entries(savedAnswers).flatMap(([questionId, value]) =>
          value
            ? [dispatch(saveAnswer({ submissionId: submission.id, questionId, value })).unwrap()]
            : [],
        );
        await Promise.all(answerWrites);
      })
      .catch((error: unknown) => {
        console.error('Unable to create or restore the exam submission:', error);
        setRestoreError({
          quizId: quiz.id,
          message:
            typeof error === 'string'
              ? error
              : error instanceof Error
                ? error.message
                : t('exam.restoreFailed'),
        });
      });
  }, [dispatch, quiz, restoredQuizId, restoreError, sessionQuizId, sessionCandidate, sessionSubmissionId, submissionId, submissionQuizId, t]);

  useEffect(() => {
    if (!quiz || restoredQuizId !== quiz.id || restoreError?.quizId === quiz.id) return;
    if (sessionQuizId === quiz.id) return;
    navigate(`/quiz/${quiz.id}/candidate`, { replace: true });
  }, [quiz, restoredQuizId, restoreError, sessionQuizId, navigate]);

  useEffect(() => {
    if (!quiz || restoredQuizId !== quiz.id || sessionQuizId !== quiz.id) return;
    if (!submissionId || submissionQuizId !== quiz.id) return;
    if (!sessionIsSubmitted && submissionStatus === 'in_progress') return;
    navigate(`/quiz/${quiz.id}/result/${submissionId}`);
  }, [
    navigate,
    quiz,
    restoredQuizId,
    sessionQuizId,
    sessionIsSubmitted,
    submissionId,
    submissionQuizId,
    submissionStatus,
  ]);

  const finalizeSubmission = useCallback(
    async () => {
      if (!quiz || !sessionStartedAt || !sessionQuizId) {
        throw new Error(t('exam.submitUnavailable'));
      }
      if (!submissionId || submissionQuizId !== quiz.id) {
        throw new Error(t('exam.submitUnavailable'));
      }

      const timeSpentSeconds = Math.floor(
        (Date.now() - new Date(sessionStartedAt).getTime()) / 1000,
      );
      await flushPendingAnswerSaves(submissionId, dispatch);

      await dispatch(
        submitSubmission({ submissionId, timeSpentSeconds }),
      ).unwrap();

      try {
        const session = getExamSession(store.getState());
        sessionStorage.setItem(
          EXAM_SESSION_STORAGE_KEY_PREFIX + quiz.id,
          JSON.stringify({ ...session, autoSaveStatus: 'idle' }),
        );
      } catch (error) {
        console.error('Unable to persist the completed exam session:', error);
        dispatch(setAutoSaveStatus('error'));
      }
      navigate(`/quiz/${quiz.id}/result/${submissionId}`, { replace: true });
    },
    [dispatch, navigate, quiz, sessionStartedAt, sessionQuizId, submissionId, submissionQuizId, t]
  );

  if (!quiz) {
    if (!id || quizLoadError?.quizId === id) {
      return (
        <Box sx={{ p: 4, maxWidth: 600, mx: 'auto' }}>
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => navigate('/')}>
                {t('common.goHome')}
              </Button>
            }
          >
            {quizLoadError?.message ?? t('errors.quizNotFound')}
          </Alert>
        </Box>
      );
    }
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (restoreError?.quizId === quiz.id) {
    return (
      <Box sx={{ p: 4, maxWidth: 600, mx: 'auto' }}>
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={() => navigate(`/quiz/${quiz.id}/candidate`)}>
              {t('exam.goBack')}
            </Button>
          }
        >
          {restoreError.message}
        </Alert>
      </Box>
    );
  }

  if (restoredQuizId !== quiz.id) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (
    sessionSubmissionId &&
    (submissionId !== sessionSubmissionId || submissionQuizId !== quiz.id)
  ) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (
    submissionId &&
    submissionQuizId === quiz.id &&
    (sessionIsSubmitted || submissionStatus !== 'in_progress')
  ) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (sessionQuizId !== quiz.id) {
    return (
      <Box sx={{ p: 4 }}>
        <Alert severity="info">{t('exam.loadingExam')}</Alert>
      </Box>
    );
  }

  return <ExamView quiz={quiz} onSubmit={finalizeSubmission} />;
}

interface ExamViewProps {
  quiz: Quiz;
  onSubmit: () => Promise<void>;
}

function ExamView({ quiz, onSubmit }: ExamViewProps) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const currentIndex = useAppSelector((state) => state.exam.currentIndex);
  const answeredCount = useAppSelector((state) => state.exam.answeredCount);
  const flags = useAppSelector((state) => state.exam.flags);
  const questionIds = useAppSelector((state) => state.exam.questionIds);
  const remainingSeconds = useAppSelector((state) => state.exam.remainingSeconds);
  const startedAt = useAppSelector((state) => state.exam.startedAt);
  const durationSeconds = useAppSelector((state) => state.exam.durationSeconds);
  const isSubmitted = useAppSelector((state) => state.exam.isSubmitted);
  const quizId = useAppSelector((state) => state.exam.quizId);
  const candidate = useAppSelector((state) => state.exam.candidate);
  const autoSaveStatus = useAppSelector((state) => state.exam.autoSaveStatus);
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const submissionAttemptRef = useRef(false);
  const fullscreen = useFullscreen();
  const online = useNetworkStatus();

  // Get quiz settings
  const settings = quiz.settings;

  const orderedQuestions = useMemo(() => {
    const questionsById = new Map(quiz.questions.map((item) => [item.id, item]));
    const restoredQuestions = questionIds
      .map((questionId) => questionsById.get(questionId))
      .filter((item): item is Quiz['questions'][number] => item !== undefined);
    const includedIds = new Set(restoredQuestions.map((item) => item.id));
    return [
      ...restoredQuestions,
      ...quiz.questions.filter((item) => !includedIds.has(item.id)),
    ];
  }, [quiz.questions, questionIds]);

  const question = useMemo(
    () => orderedQuestions[currentIndex] ?? null,
    [orderedQuestions, currentIndex]
  );

  const remaining = quiz.questions.length - answeredCount;

  const hasAnswer = useAppSelector((state) =>
    question ? Boolean(state.exam.answeredQuestions[question.id]) : false
  );
  const isCurrentFlagged = question ? flags.includes(question.id) : false;

  // Check if unlimited time is enabled
  const isUnlimitedTime = isQuizUnlimitedTime(quiz);

  const attemptSubmission = useCallback(
    () => {
      if (submissionAttemptRef.current) return;
      submissionAttemptRef.current = true;
      setErrorMessage(null);
      void onSubmit()
        .catch((error: unknown) => {
          setErrorMessage(
            error === 'SUBMISSION_STATUS_NOT_CONFIRMED'
              ? t('exam.submitStatusNotConfirmed')
              : error instanceof Error
                ? error.message
                : typeof error === 'string' && error.length > 0
                  ? error
                  : t('exam.submitFailed'),
          );
        })
        .finally(() => {
          submissionAttemptRef.current = false;
        });
    },
    [onSubmit, t],
  );

  useEffect(() => {
    if (isUnlimitedTime || !startedAt) return;
    if (isSubmitted) return;
    const updateRemainingTime = () => {
      const startTime = new Date(startedAt).getTime();
      if (!Number.isFinite(startTime)) return;
      const elapsedSeconds = Math.max(0, Math.floor((Date.now() - startTime) / 1000));
      dispatch(tickTimer(Math.max(0, durationSeconds - elapsedSeconds)));
    };

    updateRemainingTime();
    const intervalId = window.setInterval(updateRemainingTime, 1000);
    return () => window.clearInterval(intervalId);
  }, [dispatch, durationSeconds, startedAt, isSubmitted, isUnlimitedTime]);

  useEffect(() => {
    // If unlimited time is enabled, don't expire the timer
    if (isUnlimitedTime) return;
    if (isSubmitted) return;
    if (remainingSeconds > 0) return;
    dispatch(expireTimer());
    attemptSubmission();
  }, [dispatch, remainingSeconds, isSubmitted, attemptSubmission, isUnlimitedTime]);

  const questionSummaries = useMemo(
    () => orderedQuestions.map(({ id, title }) => ({ id, title })),
    [orderedQuestions]
  );

  const handleNext = useCallback(() => {
    dispatch(nextQuestion());
  }, [dispatch]);

  const handlePrevious = useCallback(() => {
    // Check if backward navigation is allowed
    if (settings?.allowBackwardNavigation === false) {
      return;
    }
    dispatch(previousQuestion());
  }, [dispatch, settings]);

  const handleJump = useCallback(
    (index: number) => dispatch(goToQuestion(index)),
    [dispatch]
  );

  const handleToggleFlag = useCallback(() => {
    if (!question) return;
    dispatch(toggleFlag(question.id));
  }, [dispatch, question]);

  const handleClear = useCallback(() => {
    if (!question) return;
    dispatch(clearAnswer(question.id));
  }, [dispatch, question]);

  const handleSubmit = useCallback(() => setConfirmOpen(true), []);
  const handleConfirmSubmit = useCallback(() => {
    setConfirmOpen(false);
    attemptSubmission();
  }, [attemptSubmission]);

  const handleSaveNow = useCallback(() => {
    try {
      const session = getExamSession(store.getState());
      dispatch(setAutoSaveStatus('saving'));
      sessionStorage.setItem(
        EXAM_SESSION_STORAGE_KEY_PREFIX + (session.quizId ?? ''),
        JSON.stringify({ ...session, autoSaveStatus: 'idle' })
      );
      dispatch(setAutoSaveStatus('saved'));
    } catch {
      dispatch(setAutoSaveStatus('error'));
    }
  }, [dispatch]);

  const handleBack = useCallback(() => {
    if (isSubmitted) {
      navigate('/');
      return;
    }
    if (window.confirm(t('exam.goBackConfirm'))) {
      navigate(`/quiz/${quizId}/candidate`);
    }
  }, [navigate, quizId, isSubmitted, t]);

  const handleRetry = useCallback(() => {
    dispatch(resetSession());
    navigate(`/quiz/${quizId}/candidate`);
  }, [dispatch, navigate, quizId]);

  useKeyboardShortcuts({
    ArrowLeft: () => handlePrevious(),
    ArrowRight: () => handleNext(),
    'Ctrl+Enter': () => handleSubmit(),
    'Cmd+Enter': () => handleSubmit(),
  });

  if (!question) {
    return (
      <Box sx={{ p: 4, textAlign: 'center' }}>
        <Alert
          severity="warning"
          action={
            <button onClick={handleRetry}>{t('exam.startOver')}</button>
          }
        >
          {t('exam.noQuestionsTitle')}{' '}
          <button onClick={handleRetry}>{t('exam.goBack')}</button>
        </Alert>
      </Box>
    );
  }

  const unanswered = quiz.questions.length - answeredCount;
  const candidateName =
    typeof candidate?.firstname === 'string'
      ? `${candidate.firstname} ${candidate.lastname ?? ''}`.trim()
      : t('exam.candidateFallback');
  const sidebarContent = (
    <>
      <CandidateMiniCard
        name={candidateName}
        email={
          typeof candidate?.email === 'string'
            ? candidate.email
            : undefined
        }
        score={answeredCount}
        total={quiz.questions.length}
        timeLeftSeconds={isUnlimitedTime ? 0 : remainingSeconds}
      />
      {!isUnlimitedTime && (
        <TimerCard remainingSeconds={remainingSeconds} />
      )}
      <ProgressCard
        answered={answeredCount}
        total={quiz.questions.length}
        flagged={flags.length}
        remaining={remaining}
      />
      <QuestionPalette
        total={quiz.questions.length}
        currentIndex={currentIndex}
        flags={flags}
        questions={questionSummaries}
        onJump={handleJump}
      />
    </>
  );

  return (
    <Box
      sx={{
        height: '100%',
        minHeight: 0,
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'background.default',
        overflow: 'hidden',
      }}
    >
      <ExamSessionAutoSave />
      <ExamHeader
        quizTitle={quiz.title}
        candidateName={candidateName}
        fullscreen={fullscreen.isFullscreen}
        fullscreenSupported={fullscreen.supported}
        onToggleFullscreen={() => {
          fullscreen.toggle();
          setErrorMessage(null);
        }}
        onBack={handleBack}
        autoSaveStatus={autoSaveStatus}
        online={online}
        trailing={
          !isUnlimitedTime && !isMobile ? (
            <HeaderTimer remainingSeconds={remainingSeconds} />
          ) : undefined
        }
      />

      {!isUnlimitedTime && isMobile && (
        <Box sx={{ p: 2, flexShrink: 0 }}>
          <TimerCard remainingSeconds={remainingSeconds} dense />
        </Box>
      )}

      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          mx: 'auto',
          width: '100%',
          p: { xs: 1.5, md: 3 },
          overflow: 'hidden',
        }}
      >
        <Grid container spacing={2} sx={{ height: '100%', minHeight: 0, overflow: 'hidden' }}>
          {!isMobile && (
            <Grid size={{ xs: 12, md: 4, lg: 3.5 }} sx={{ minHeight: 0, overflow: 'hidden' }}>
              <Box sx={{ height: '100%', minHeight: 0, overflow: 'hidden' }}>
                <ExamSidebar>{sidebarContent}</ExamSidebar>
              </Box>
            </Grid>
          )}

          <Grid
            size={{ xs: 12, md: 8, lg: 8.5 }}
            sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
          >
            {isMobile && (
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', pb: 1 }}>
                <ExamSidebar>{sidebarContent}</ExamSidebar>
              </Box>
            )}
            <QuestionCard
              question={question}
              index={currentIndex}
              total={quiz.questions.length}
              contentHtml={question.content.html || question.content.text}
            />
            <ExamFooter
              isFirst={currentIndex === 0}
              isLast={currentIndex === quiz.questions.length - 1}
              isFlagged={isCurrentFlagged}
              hasAnswer={hasAnswer}
              onPrevious={handlePrevious}
              onNext={handleNext}
              onToggleFlag={handleToggleFlag}
              onClear={handleClear}
              onSubmit={handleSubmit}
              onSaveNow={handleSaveNow}
            />
          </Grid>
        </Grid>
      </Box>

      <ConfirmDialog
        open={confirmOpen}
        title={t('exam.submitTitle')}
        message={
          unanswered > 0
            ? t('exam.submitUnanswered', { count: unanswered })
            : t('exam.submitAllAnswered')
        }
        confirmLabel={t('common.submit')}
        onConfirm={handleConfirmSubmit}
        onCancel={() => setConfirmOpen(false)}
      />

      <Snackbar
        open={Boolean(errorMessage)}
        autoHideDuration={4000}
        onClose={() => setErrorMessage(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <Alert severity="error" onClose={() => setErrorMessage(null)} variant="filled">
          {errorMessage}
        </Alert>
      </Snackbar>
    </Box>
  );
}

function ExamSessionAutoSave() {
  const dispatch = useAppDispatch();
  const session = useAppSelector(getExamSession);
  const key = EXAM_SESSION_STORAGE_KEY_PREFIX + (session.quizId ?? '');
  const sessionForSave = useMemo(
    () => ({
      quizId: session.quizId,
      submissionId: session.submissionId,
      questionIds: session.questionIds,
      currentIndex: session.currentIndex,
      answers: session.answers,
      answeredQuestions: session.answeredQuestions,
      answeredCount: session.answeredCount,
      flags: session.flags,
      bookmarks: session.bookmarks,
      startedAt: session.startedAt,
      durationSeconds: session.durationSeconds,
      remainingSeconds: session.remainingSeconds,
      autoSaveStatus: 'idle' as const,
      isFullscreen: session.isFullscreen,
      reviewMode: session.reviewMode,
      isSubmitted: session.isSubmitted,
      candidate: session.candidate,
    }),
    [
      session.quizId,
      session.submissionId,
      session.questionIds,
      session.currentIndex,
      session.answers,
      session.answeredQuestions,
      session.answeredCount,
      session.flags,
      session.bookmarks,
      session.startedAt,
      session.durationSeconds,
      session.remainingSeconds,
      session.isFullscreen,
      session.reviewMode,
      session.isSubmitted,
      session.candidate,
    ],
  );

  useAutoSave(key, sessionForSave, {
    onSave: () => {
      try {
        dispatch(setAutoSaveStatus('saving'));
        sessionStorage.setItem(key, JSON.stringify(sessionForSave));
        dispatch(setAutoSaveStatus('saved'));
      } catch {
        dispatch(setAutoSaveStatus('error'));
      }
    },
  });

  return null;
}

const HeaderTimer = ({ remainingSeconds }: { remainingSeconds: number }) => {
  const m = Math.floor(remainingSeconds / 60);
  const s = remainingSeconds % 60;
  const formatted = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return <span>{formatted}</span>;
};

type StoredExamSession = Omit<ExamSessionState, 'submissionId'> & {
  submissionId?: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStoredExamSession(value: unknown, quizId: string): value is StoredExamSession {
  if (!isRecord(value)) return false;
  return (
    value.quizId === quizId &&
    (value.submissionId === undefined ||
      value.submissionId === null ||
      typeof value.submissionId === 'string') &&
    Array.isArray(value.questionIds) &&
    value.questionIds.every((questionId) => typeof questionId === 'string') &&
    Number.isInteger(value.currentIndex) &&
    isRecord(value.answers) &&
    isRecord(value.answeredQuestions) &&
    typeof value.answeredCount === 'number' &&
    Array.isArray(value.flags) &&
    value.flags.every((flag) => typeof flag === 'string') &&
    Array.isArray(value.bookmarks) &&
    value.bookmarks.every((bookmark) => typeof bookmark === 'string') &&
    (typeof value.startedAt === 'string' || value.startedAt === null) &&
    typeof value.durationSeconds === 'number' &&
    typeof value.remainingSeconds === 'number' &&
    typeof value.isFullscreen === 'boolean' &&
    typeof value.reviewMode === 'boolean' &&
    typeof value.isSubmitted === 'boolean' &&
    (value.candidate === null || isRecord(value.candidate))
  );
}
