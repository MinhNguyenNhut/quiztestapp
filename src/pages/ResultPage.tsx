import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Grid,
  Snackbar,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import PrintIcon from '@mui/icons-material/Print';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import ShareIcon from '@mui/icons-material/Share';
import HomeIcon from '@mui/icons-material/Home';
import { useAppDispatch, useAppSelector } from '../features/store';
import {
  clearCurrent,
  fetchSubmission,
  getSubmissionHistory,
} from '../features/submissions/submissionSlice';
import { resetSession } from '../features/exam/examSlice';
import { ResultHeader } from '../components/result/ResultHeader';
import { StatsBlock } from '../components/result/StatsBlock';
import { ScoreCircle } from '../components/result/ScoreCircle';
import { BreakdownChart } from '../components/result/BreakdownChart';
import { PerformanceRadar } from '../components/result/PerformanceRadar';
import { QuestionReviewAccordion } from '../components/result/QuestionReviewAccordion';
import { CandidateSummaryCard } from '../components/result/CandidateSummaryCard';
import { computeScore } from '../shared/utils/scoring';
import {
  difficultyBreakdown,
  estimateRankPercentile,
  summaryStats,
} from '../shared/utils/resultStats';
import type { Quiz, Submission } from '../types';
import { isAnswered } from '../types/answer';
import { getDefaultCandidateFieldsConfig } from '../shared/constants/defaultCandidateFields';
import { getSubmissionTimeSpentSeconds } from '../shared/utils/submissionTime';
import { fetchQuizById } from '../features/quiz/quizSlice';
import { getUserProfile } from '../features/user/userSlice';
import { createResultPdf, downloadResultPdf } from '../utils/resultPdf';

export default function ResultPage() {
  const { id, submissionId } = useParams<{ id: string; submissionId: string }>();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { t } = useTranslation();

  const quizzes = useAppSelector(state => state.quiz.quizzes);
  const submissions = useAppSelector(getSubmissionHistory);

  const quiz = useMemo(
    () => quizzes.find((q) => q.id === id) ?? null,
    [quizzes, id]
  );
  const submission = useMemo(
    () => submissions.find((s) => s.id === submissionId) ?? null,
    [submissions, submissionId]
  );

  // Get current user profile to check if user is the quiz owner
  const userProfile = useAppSelector(getUserProfile);
  const isQuizOwner = useMemo(
    () => Boolean(userProfile && quiz && userProfile.id === quiz.createdBy),
    [userProfile, quiz]
  );

  const [quizLoadFailed, setQuizLoadFailed] = useState(false);
  const [notFoundId, setNotFoundId] = useState<string | null>(null);

  useEffect(() => {
    if (submission || !submissionId) return;

    let cancelled = false;

    dispatch(fetchSubmission(submissionId))
      .unwrap()
      .catch(() => {
        if (!cancelled) setNotFoundId(submissionId);
      });

    return () => {
      cancelled = true;
    };
  }, [submissionId, submission, dispatch]);

  useEffect(() => {
    if (!quiz) return;
    if (submission) return;
    if (notFoundId !== submissionId) return; // hasn't failed for *this* id
    navigate(`/quiz/${quiz.id}/candidate`, { replace: true });
  }, [quiz, submission, notFoundId, submissionId, navigate]);

  useEffect(() => {
    if (!id) return;
    const existing = quizzes.find((q) => q.id === id);
    if (existing && Array.isArray(existing.questions) && existing.questions.length > 0) return;

    dispatch(fetchQuizById(id))
      .unwrap()
      .catch(() => setQuizLoadFailed(true));
  }, [id, quizzes, dispatch]);


  if (quizLoadFailed) {
    return (
      <Box sx={{ p: 4, maxWidth: 600, mx: 'auto' }}>
        <Alert severity="error">
          {t('errors.quizNotFound')}{' '}
          <Button onClick={() => navigate('/')}>{t('common.goHome')}</Button>
        </Alert>
      </Box>
    );
  }

  if (!quiz || !Array.isArray(quiz.questions)) {
    return (
      <Box sx={{ p: 4 }}>
        <Alert severity="info">{t('result.loadingResult')}</Alert>
      </Box>
    );
  }

  if (!submission) {
    return (
      <Box sx={{ p: 4 }}>
        <Alert severity="info">{t('result.loadingResult')}</Alert>
      </Box>
    );
  }

  if (submission.quizId !== quiz.id) {
    return (
      <Box sx={{ p: 4, maxWidth: 600, mx: 'auto' }}>
        <Alert
          severity="warning"
          action={<Button onClick={() => navigate('/')}>{t('common.home')}</Button>}
        >
          {t('result.differentQuiz')}
        </Alert>
      </Box>
    );
  }

  return <ResultView quiz={quiz} submission={submission} isQuizOwner={isQuizOwner} />;
}

interface ResultViewProps {
  quiz: Quiz;
  submission: Submission;
  isQuizOwner: boolean;
}

function ResultView({ quiz, submission, isQuizOwner }: ResultViewProps) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  // Get quiz settings
  const settings = quiz.settings;
  const submissionWithDuration = useMemo(() => {
    return {
      ...submission,
      timeSpentSeconds: getSubmissionTimeSpentSeconds(submission),
    };
  }, [submission]);

  // ---------------------------------------------------------------------
  // IMPORTANT: All hooks below must run on every render, in the same
  // order, regardless of which branch eventually returns. That's why
  // every useMemo is grouped here, ABOVE the early "showResultsPage"
  // return below. Never put a hook call after a conditional return.
  // ---------------------------------------------------------------------

  const safeAnswers = useMemo(() => submission.answers ?? {}, [submission.answers]);

  const summary = useMemo(
    () => computeScore(quiz, safeAnswers),
    [quiz, safeAnswers]
  );

  const stats = useMemo(() => {
    return summaryStats(
      quiz,
      summary.perQuestion,
      safeAnswers,
      submissionWithDuration.timeSpentSeconds ?? 0
    );
  }, [quiz, summary, safeAnswers, submissionWithDuration.timeSpentSeconds]);

  const difficulties = useMemo(
    () => difficultyBreakdown(quiz, summary.perQuestion),
    [quiz, summary.perQuestion]
  );

  const participation = useMemo(() => {
    const total = quiz.questionCount ?? quiz.questions.length ?? 0;
    if (total === 0) return 0;
    let n = 0;
    for (const q of quiz.questions) {
      if (isAnswered(safeAnswers[q.id] ?? null)) n += 1;
    }
    return n / total;
  }, [quiz, safeAnswers]);

  const timeUsedRatio = useMemo(() => {
    if (!quiz.estimatedTime || quiz.estimatedTime <= 0) return 0;
    return Math.min(1, (submissionWithDuration.timeSpentSeconds ?? 0) / (quiz.estimatedTime * 60));
  }, [quiz.estimatedTime, submissionWithDuration.timeSpentSeconds]);

  // Plain derived values (not hooks) — fine wherever they sit.
  const passed = (submission.percentage ?? 0) >= (quiz.passingScore ?? 0);
  const rankPercentile = estimateRankPercentile(submission.percentage ?? 0);

  // Check retry settings
  const canRetry = settings?.allowRetry !== false;
  const maxAttempts = settings?.maxAttempts ?? 1;
  // For simplicity, we'll track attempt count from the submission history
  // In a real app, this would come from the backend or be computed from submission history
  const attemptCount = 1; // First attempt by default
  const canRetryNow = canRetry && (maxAttempts === 0 || attemptCount < maxAttempts);
  const candidateFieldsConfig =
    quiz.candidateFieldsConfig ?? getDefaultCandidateFieldsConfig(i18n.language);
  const resultPdfOptions = {
    quiz,
    submission,
    summary,
    difficulties,
    fieldsConfig: candidateFieldsConfig,
    passed,
    timeSpentSeconds: submissionWithDuration.timeSpentSeconds ?? 0,
    showPassFail: isQuizOwner || settings?.showPassFailStatus !== false,
    showScores: isQuizOwner || settings?.showScore !== false,
    showAnswers: isQuizOwner || settings?.showCorrectAnswers !== false,
    showExplanations: isQuizOwner || !!settings?.showExplanations,
    locale: i18n.language,
    t,
  };

  // If showResultsPage is false, show simple completion screen.
  // Quiz owners can always see the full results regardless of this setting.
  // This early return now happens AFTER all hooks have been called,
  // so hook order stays consistent across renders.
  const isOwnerView = isQuizOwner;
  if (settings && settings.showResultsPage === false && !isOwnerView) {
    return (
      <Box
        sx={{
          minHeight: '100vh',
          backgroundColor: 'background.default',
          py: { xs: 2, md: 4 },
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Box sx={{ maxWidth: 600, mx: 'auto', px: 3, textAlign: 'center' }}>
          <Typography variant="h3" sx={{ fontWeight: 700, mb: 2, color: 'success.main' }}>
            {t('result.thankYou')}
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
            {t('result.quizCompleted')}
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ justifyContent: 'center' }}>
            <Button
              variant="contained"
              color="primary"
              startIcon={<HomeIcon />}
              onClick={() => {
                dispatch(clearCurrent());
                dispatch(resetSession());
                navigate('/');
              }}
            >
              {t('result.returnHome')}
            </Button>
          </Stack>
        </Box>
      </Box>
    );
  }

  const handleRetry = () => {
    if (!canRetryNow) return;
    dispatch(clearCurrent());
    dispatch(resetSession());
    navigate(`/quiz/${quiz.id}/candidate`);
  };

  const handlePrint = () => {
    if (isDownloadingPdf) return;
    const pdfWindow = window.open('', '_blank');
    if (!pdfWindow) {
      setPdfError(t('result.pdfPopupBlocked'));
      return;
    }

    setPdfError(null);
    setIsDownloadingPdf(true);
    void createResultPdf(resultPdfOptions)
      .then((pdf) => {
        pdfWindow.location.href = pdf.output('bloburl').toString();
      })
      .catch((error: unknown) => {
        pdfWindow.close();
        setPdfError(error instanceof Error ? error.message : t('result.pdfDownloadFailed'));
      })
      .finally(() => setIsDownloadingPdf(false));
  };

  const handleDownloadPdf = async () => {
    if (isDownloadingPdf) return;
    setPdfError(null);
    setIsDownloadingPdf(true);
    try {
      await downloadResultPdf(resultPdfOptions);
      setFeedbackMessage(t('result.pdfDownloaded'));
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : t('result.pdfDownloadFailed'));
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleShare = async () => {
    const text = t('result.shareText', {
      percentage: submission.percentage ?? 0,
      title: quiz.title,
    });
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await (
          navigator as Navigator & {
            share: (data: { title: string; text: string }) => Promise<void>;
          }
        ).share({
          title: quiz.title,
          text,
        });
        return;
      } catch {
        // fall through to clipboard
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(text);
        setFeedbackMessage(t('result.shareCopied'));
        return;
      } catch {
        // ignore
      }
    }
    setFeedbackMessage(t('result.shareUnsupported'));
  };

  const handleHome = () => {
    dispatch(clearCurrent());
    dispatch(resetSession());
    navigate('/');
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        backgroundColor: 'background.default',
        py: { xs: 2, md: 4 },
      }}
    >
      <Box
        sx={{ mx: 'auto', px: { xs: 2, md: 3 } }}
      >
        <Stack spacing={{ xs: 2.5, md: 3 }}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="overline"
                color="primary.main"
                sx={{ fontWeight: 700, letterSpacing: 1.2 }}
              >
                {t('result.title')}
              </Typography>
              <Typography
                variant="h4"
                component="h1"
                sx={{ fontWeight: 750, letterSpacing: '-0.03em', overflowWrap: 'anywhere' }}
              >
                {quiz.title || t('quizList.untitledQuiz')}
              </Typography>
            </Box>
            <Button
              variant="outlined"
              startIcon={<HomeIcon />}
              onClick={handleHome}
              sx={{ flexShrink: 0 }}
            >
              {t('result.returnHome')}
            </Button>
          </Stack>

          {isQuizOwner || settings?.showPassFailStatus !== false ? (
            <ResultHeader
              submission={submissionWithDuration}
              passed={passed}
              rankPercentile={rankPercentile}
            />
          ) : null}

          <Card variant="outlined" sx={{ borderRadius: 3, '@media print': { display: 'none' } }}>
            <CardContent sx={{ px: { xs: 1.5, sm: 2 }, py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={1}
                useFlexGap
                sx={{ alignItems: { xs: 'stretch', md: 'center' }, justifyContent: 'space-between' }}
              >
                <Typography variant="subtitle2" color="text.secondary" sx={{ fontWeight: 700 }}>
                  {t('common.actions')}
                </Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                  {canRetryNow && (
                    <Button
                      variant="contained"
                      color="primary"
                      startIcon={<RefreshIcon />}
                      onClick={handleRetry}
                    >
                      {t('result.retryQuiz')}
                    </Button>
                  )}
                  <Tooltip title={t('result.downloadPdfTooltip')}>
                    <Button
                      variant="outlined"
                      startIcon={isDownloadingPdf ? <CircularProgress size={18} /> : <PictureAsPdfIcon />}
                      onClick={() => void handleDownloadPdf()}
                      disabled={isDownloadingPdf}
                    >
                      {t('result.downloadPdf')}
                    </Button>
                  </Tooltip>
                  <Button
                    variant="outlined"
                    startIcon={isDownloadingPdf ? <CircularProgress size={18} /> : <PrintIcon />}
                    onClick={handlePrint}
                    disabled={isDownloadingPdf}
                  >
                    {t('result.printResult')}
                  </Button>
                  <Button
                    variant="outlined"
                    startIcon={<ShareIcon />}
                    onClick={handleShare}
                  >
                    {t('result.shareResult')}
                  </Button>
                </Stack>
              </Stack>
              {pdfError && <Alert severity="error" sx={{ mt: 1.5 }}>{pdfError}</Alert>}
            </CardContent>
          </Card>

          {isQuizOwner || settings?.showScore !== false ? (
            <StatsBlock
              total={summary.perQuestion.length}
              correct={summary.correct}
              wrong={summary.wrong}
              skipped={summary.skipped}
              accuracy={summary.percentage / 100}
              timeUsedSeconds={submissionWithDuration.timeSpentSeconds ?? 0}
            />
          ) : null}

          {isQuizOwner || settings?.showScore !== false ? (
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 5 }}>
                <ScoreCircle
                  percentage={submission.percentage ?? 0}
                  passed={passed}
                  score={submission.score ?? 0}
                  total={summary.totalPoints}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 7 }}>
                <PerformanceRadar
                  difficulty={difficulties}
                  accuracyOverall={stats.accuracy}
                  participation={participation}
                  timeUsedRatio={timeUsedRatio}
                />
              </Grid>
              <Grid size={{ xs: 12 }}>
                <BreakdownChart title={t('result.byDifficulty')} stats={difficulties} />
              </Grid>
            </Grid>
          ) : null}

          <CandidateSummaryCard
            candidate={submission.candidate}
            fieldsConfig={candidateFieldsConfig}
          />

          {isQuizOwner || settings?.showCorrectAnswers !== false ? (
            <Card variant="outlined" sx={{ borderRadius: 3 }}>
              <CardContent sx={{ p: { xs: 1.5, sm: 2.5 } }}>
                <QuestionReviewAccordion
                  results={summary.perQuestion}
                  candidateAnswers={safeAnswers}
                  showCorrectAnswers={isQuizOwner || !!settings?.showCorrectAnswers}
                  showExplanations={isQuizOwner || !!settings?.showExplanations}
                />
              </CardContent>
            </Card>
          ) : null}
        </Stack>
      </Box>

      <Snackbar
        open={Boolean(feedbackMessage)}
        autoHideDuration={2500}
        onClose={() => setFeedbackMessage(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        message={feedbackMessage ?? ''}
      />
    </Box>
  );
}