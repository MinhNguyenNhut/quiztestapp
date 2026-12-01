import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  Typography,
  Stack,
  Chip,
  Alert,
  CircularProgress,
  Checkbox,
  FormControlLabel,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import EditIcon from '@mui/icons-material/Edit';
import AssessmentIcon from '@mui/icons-material/Assessment';
import HomeIcon from '@mui/icons-material/Home';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import QuizOutlinedIcon from '@mui/icons-material/QuizOutlined';
import TimerOutlinedIcon from '@mui/icons-material/TimerOutlined';
import EmojiEventsOutlinedIcon from '@mui/icons-material/EmojiEventsOutlined';
import { useAppDispatch, useAppSelector } from '../features/store';
import { isQuizUnlimitedTime } from '../types/quiz';
import { QuestionReviewAccordion } from '../components/result/QuestionReviewAccordion';
import { fetchQuizById } from '../features/quiz/quizSlice';
import { fetchQuestionsForQuiz } from '../features/questions/questionThunks';
import type { Quiz } from '../types';
import type { PerQuestionResult } from '../shared/utils/scoring';
import type { Question } from '../types/quiz';
import { downloadQuizAsWord } from '../utils/quizDocumentExport';

const EMPTY_QUESTIONS: Question[] = [];

function getPaperAnswer(question: Question, manualGradingLabel: string): string {
  switch (question.type) {
    case 'single_choice':
    case 'multiple_choice':
    case 'true_false':
      return question.options.filter((option) => option.isCorrect).map((option) => option.text).join(', ');
    case 'fill_in_blank':
      return (question.blanks ?? []).map((blank, index) => `${index + 1}. ${blank.correctAnswer ?? '—'}`).join('; ');
    case 'matching':
      return (question.matchingPairs ?? []).map((pair) => `${pair.left} → ${pair.right}`).join('; ');
    case 'short_answer':
      return question.expectedAnswer || manualGradingLabel;
    case 'essay':
      return manualGradingLabel;
    case 'reading_comprehension':
      return '';
  }
}

function PaperQuestion({
  question,
  number,
}: {
  question: Question;
  number: string;
}) {
  return (
    <article className="quiz-paper-question">
      <div className="quiz-paper-prompt">
        <strong>{number}.</strong>{' '}
        {question.content.html ? (
          <span dangerouslySetInnerHTML={{ __html: question.content.html }} />
        ) : (
          <span>{question.content.text}</span>
        )}
      </div>
      {question.passage && (
        <div className="quiz-paper-passage">
          {question.passage.html ? (
            <div dangerouslySetInnerHTML={{ __html: question.passage.html }} />
          ) : (
            <div>{question.passage.text}</div>
          )}
        </div>
      )}
      {question.options.length > 0 && (
        <ul className="quiz-paper-options">
          {question.options
            .slice()
            .sort((a, b) => a.order - b.order)
            .map((option, index) => (
              <li key={option.id}>
                <span className="quiz-paper-option-marker">
                  {question.type === 'multiple_choice' ? '[ ]' : '( )'}
                </span>
                {String.fromCharCode(65 + index)}. {option.text}
              </li>
            ))}
        </ul>
      )}
      {question.type === 'matching' && (
        <ul className="quiz-paper-options">
          {(question.matchingPairs ?? []).map((pair) => (
            <li key={pair.id}>{pair.left} — ____________________</li>
          ))}
        </ul>
      )}
      {(question.type === 'short_answer' || question.type === 'essay') && (
        <div className={`quiz-paper-writing-lines ${question.type === 'essay' ? 'essay' : ''}`} />
      )}
      {question.childQuestions?.map((child, index) => (
        <PaperQuestion
          key={child.id}
          question={child}
          number={`${number}.${index + 1}`}
        />
      ))}
    </article>
  );
}

function PaperAnswer({
  question,
  number,
  answerLabel,
  manualGradingLabel,
}: {
  question: Question;
  number: string;
  answerLabel: string;
  manualGradingLabel: string;
}) {
  const answer = getPaperAnswer(question, manualGradingLabel);
  return (
    <>
      {answer && (
        <p className="quiz-paper-answer">
          <strong>{number}. </strong>
          {question.content.text || question.title}
          <br />
          <strong>{answerLabel}:</strong> {answer}
        </p>
      )}
      {question.childQuestions?.map((child, index) => (
        <PaperAnswer
          key={child.id}
          question={child}
          number={`${number}.${index + 1}`}
          answerLabel={answerLabel}
          manualGradingLabel={manualGradingLabel}
        />
      ))}
    </>
  );
}

export default function QuizPreviewPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { t } = useTranslation();
  const [includeAnswerKey, setIncludeAnswerKey] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExportingWord, setIsExportingWord] = useState(false);

  const quizzes = useAppSelector(state => state.quiz.quizzes);
  const user = useAppSelector(state => state.user);
  const questions = useAppSelector((state) =>
    id ? state.questions.questionsByQuizId[id] ?? EMPTY_QUESTIONS : EMPTY_QUESTIONS
  );
  const isLoading = useAppSelector((state) => state.quiz.isLoading || state.questions.isLoading);
  const quiz: Quiz | null = useMemo(
    () => quizzes.find((q) => q.id === id) ?? null,
    [quizzes, id]
  );

  useEffect(() => {
    if (id) {
      void dispatch(fetchQuizById(id));
      void dispatch(fetchQuestionsForQuiz(id));
    }
  }, [dispatch, id]);

  // Create a fake submission with all answers as null to show the correct answers
  const safeAnswers = useMemo(() => ({}), []);

  // Create mock results showing correct answers for preview
  const previewResults = useMemo((): PerQuestionResult[] => {
    return questions.map((q: Question) => ({
      questionId: q.id,
      question: q,
      pointsPossible: q.points,
      pointsEarned: q.points, // Show full points for correct answers
      result: {
        isCorrect: true,
        isPartial: false,
        pointsEarned: 1,
        ungraded: false,
      },
    }));
  }, [questions]);

  if (isLoading && !quiz) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 'calc(100vh - 64px)' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (!quiz) {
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
          {t('errors.quizNotFound')}
        </Alert>
      </Box>
    );
  }

  const settings = quiz.settings;
  const questionCount = quiz.questionCount ?? questions.length ?? 0;
  const unlimitedTime = isQuizUnlimitedTime(quiz);
  const estimatedMinutes = quiz.estimatedTime ?? 0;
  const manualGradingLabel = t('common.manualGrading');

  const exportWord = async () => {
    setExportError(null);
    setIsExportingWord(true);
    try {
      await downloadQuizAsWord(quiz, questions, includeAnswerKey, {
        studentName: t('quizPreview.studentName'),
        date: t('quizPreview.date'),
        answerKey: t('quizPreview.answerKey'),
        correctAnswer: t('common.correctAnswer'),
        manualGrading: manualGradingLabel,
        emptyQuiz: t('common.noQuestionsToReview'),
      });
    } catch (error) {
      setExportError(error instanceof Error ? error.message : t('quizPreview.exportFailed'));
    } finally {
      setIsExportingWord(false);
    }
  };

  const previewStats = [
    {
      icon: <QuizOutlinedIcon fontSize="small" />,
      label: t('quizList.questions', { count: questionCount }),
    },
    {
      icon: <TimerOutlinedIcon fontSize="small" />,
      label: unlimitedTime
        ? t('quizList.unlimitedTime')
        : t('quizList.minutes', { count: estimatedMinutes }),
    },
    {
      icon: <EmojiEventsOutlinedIcon fontSize="small" />,
      label: t('quizPreview.passingScore', { score: settings?.passingScorePercentage ?? 70 }),
    },
  ];

  return (
    <Box>
      <Box
        className="quiz-preview-screen"
        sx={{
          minHeight: '100vh',
          backgroundColor: 'background.default',
          py: { xs: 2, md: 4 },
        }}
      >
        <Box sx={{ mx: 'auto', px: { xs: 2, md: 3 } }}>
          <Stack spacing={{ xs: 2.5, md: 3 }}>
            <Button
              variant="text"
              startIcon={<ArrowBackIcon />}
              onClick={() => navigate('/quizzes')}
              sx={{ alignSelf: 'flex-start', textTransform: 'none', fontWeight: 600, px: 1 }}
            >
              {t('quizPreview.backToList')}
            </Button>

            <Card
              variant="outlined"
              sx={{
                borderRadius: 4,
                overflow: 'hidden',
                background: (theme) =>
                  `radial-gradient(circle at 90% 0%, ${alpha(theme.palette.primary.main, 0.14)}, transparent 38%), ${theme.palette.background.paper}`,
              }}
            >
              <CardContent sx={{ p: { xs: 2.5, md: 4 } }}>
                <Stack spacing={3}>
                  <Box sx={{ maxWidth: 900 }}>
                    <Chip
                      size="small"
                      color="primary"
                      label={t('quizPreview.title')}
                      sx={{ mb: 1.5, fontWeight: 600 }}
                    />
                    <Typography
                      variant="h3"
                      component="h1"
                      sx={{
                        fontSize: { xs: '1.8rem', sm: '2.35rem', md: '3rem' },
                        fontWeight: 750,
                        letterSpacing: '-0.035em',
                        lineHeight: 1.15,
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {quiz.title || t('quizList.untitledQuiz')}
                    </Typography>
                    {quiz.description && (
                      <Typography variant="body1" color="text.secondary" sx={{ mt: 1.25, maxWidth: 760 }}>
                        {quiz.description}
                      </Typography>
                    )}
                  </Box>

                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} useFlexGap>
                    {previewStats.map(({ icon, label }) => (
                      <Box
                        key={label}
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.25,
                          flex: '1 1 180px',
                          minWidth: 0,
                          p: 1.5,
                          border: 1,
                          borderColor: 'divider',
                          borderRadius: 2.5,
                          bgcolor: (theme) => alpha(theme.palette.background.paper, 0.72),
                        }}
                      >
                        <Box
                          sx={{
                            display: 'grid',
                            placeItems: 'center',
                            width: 38,
                            height: 38,
                            flexShrink: 0,
                            borderRadius: 2,
                            color: 'primary.main',
                            bgcolor: (theme) => alpha(theme.palette.primary.main, 0.1),
                          }}
                        >
                          {icon}
                        </Box>
                        <Typography variant="body2" sx={{ fontWeight: 650 }}>
                          {label}
                        </Typography>
                      </Box>
                    ))}
                  </Stack>
                </Stack>
              </CardContent>
            </Card>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 320px' },
                gap: { xs: 2.5, md: 3 },
                alignItems: 'start',
              }}
            >
              <Stack spacing={2}>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{ alignItems: 'center', justifyContent: 'space-between', px: 0.5 }}
                >
                  <Typography variant="h5" component="h2" sx={{ fontWeight: 700 }}>
                    {t('quizList.questions', { count: questionCount })}
                  </Typography>
                  {settings?.showExplanations !== false && (
                    <Chip
                      size="small"
                      variant="outlined"
                      label={t('common.explanation')}
                    />
                  )}
                </Stack>
                <Card variant="outlined" sx={{ borderRadius: 3 }}>
                  <CardContent sx={{ p: { xs: 1.5, sm: 2.5 } }}>
                    <QuestionReviewAccordion
                      results={previewResults}
                      candidateAnswers={safeAnswers}
                      showCorrectAnswers={true}
                      showExplanations={settings?.showExplanations !== false}
                      preview={true}
                    />
                  </CardContent>
                </Card>
              </Stack>

              <Stack
                spacing={2}
                sx={{
                  position: { lg: 'sticky' },
                  top: { lg: 24 },
                  alignSelf: 'start',
                }}
              >
                <Card variant="outlined" sx={{ borderRadius: 3 }}>
                  <CardContent sx={{ p: 2.5 }}>
                    <Stack spacing={1.5}>
                      <Box>
                        <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
                          {t('common.actions')}
                        </Typography>
                      </Box>
                      <Button
                        fullWidth
                        size="large"
                        variant="contained"
                        startIcon={<AssessmentIcon />}
                        onClick={() => navigate(`/quiz/${quiz.id}/candidate`)}
                      >
                        {t('quizPreview.startExam')}
                      </Button>
                      {quiz.createdBy == user?.profile?.id && (
                        <Button
                          fullWidth
                          variant="outlined"
                          startIcon={<EditIcon />}
                          onClick={() => navigate(`/quiz/${quiz.id}/edit`)}
                        >
                          {t('common.edit')}
                        </Button>
                      )}
                      <FormControlLabel
                        sx={{ mx: 0, pt: 0.5 }}
                        control={
                          <Checkbox
                            checked={includeAnswerKey}
                            onChange={(event) => setIncludeAnswerKey(event.target.checked)}
                          />
                        }
                        label={t('quizPreview.includeAnswerKey')}
                      />
                      <Button
                        fullWidth
                        variant="outlined"
                        startIcon={<PrintOutlinedIcon />}
                        onClick={() => window.print()}
                        disabled={!questions.length}
                      >
                        {t('quizPreview.printPdf')}
                      </Button>
                      <Button
                        fullWidth
                        variant="outlined"
                        startIcon={isExportingWord ? <CircularProgress size={18} /> : <DownloadOutlinedIcon />}
                        onClick={() => void exportWord()}
                        disabled={!questions.length || isExportingWord}
                      >
                        {t('quizPreview.downloadWord')}
                      </Button>
                      {exportError && <Alert severity="error">{exportError}</Alert>}
                      <Button
                        fullWidth
                        variant="text"
                        startIcon={<HomeIcon />}
                        onClick={() => navigate('/')}
                      >
                        {t('common.goHome')}
                      </Button>
                    </Stack>
                  </CardContent>
                </Card>

                <Card variant="outlined" sx={{ borderRadius: 3 }}>
                  <CardContent sx={{ p: 2.5 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
                      {t('quizSettings.title')}
                    </Typography>
                    <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                      {settings?.shuffleQuestions && (
                        <Chip
                          size="small"
                          label={t('quizPreview.shuffleQuestions')}
                          color="primary"
                          variant="outlined"
                        />
                      )}
                      {settings?.shuffleOptions && (
                        <Chip
                          size="small"
                          label={t('quizPreview.shuffleOptions')}
                          color="primary"
                          variant="outlined"
                        />
                      )}
                      <Chip
                        size="small"
                        label={settings?.allowBackwardNavigation !== false
                          ? t('quizPreview.backwardNavigation')
                          : t('quizPreview.noBackwardNavigation')}
                        variant="outlined"
                      />
                    </Stack>
                  </CardContent>
                </Card>
              </Stack>
            </Box>
          </Stack>
        </Box>
      </Box>
      <Box className="quiz-paper-print">
        <header className="quiz-paper-header">
          <h1>{quiz.title || t('quizList.untitledQuiz')}</h1>
          {quiz.description && <p>{quiz.description}</p>}
          <div className="quiz-paper-identification">
            <span>{t('quizPreview.studentName')}: ________________________________</span>
            <span>{t('quizPreview.date')}: ____________________</span>
          </div>
        </header>
        {questions.map((question, index) => (
          <PaperQuestion
            key={question.id}
            question={question}
            number={String(index + 1)}
          />
        ))}
        {includeAnswerKey && (
          <section className="quiz-paper-key">
            <h2>{t('quizPreview.answerKey')}</h2>
            {questions.map((question, index) => (
              <PaperAnswer
                key={question.id}
                question={question}
                number={String(index + 1)}
                answerLabel={t('common.correctAnswer')}
                manualGradingLabel={manualGradingLabel}
              />
            ))}
          </section>
        )}
      </Box>
    </Box>
  );
}
