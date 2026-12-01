import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
  Chip,
  Divider,
  Stack,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import HelpIcon from '@mui/icons-material/Help';
import PendingIcon from '@mui/icons-material/Pending';
import type { PerQuestionResult } from '../../shared/utils/scoring';
import { formatAnswer, formatCorrectAnswer } from '../../shared/utils/answerFormatting';
import { DifficultyChip } from '../../shared/components/DifficultyChip';
import { PointsBadge } from '../../shared/components/PointsBadge';
import { getQuestionTypeLabel } from '../../types';

interface QuestionReviewAccordionProps {
  results: PerQuestionResult[];
  candidateAnswers: Record<string, import('../../types/answer').AnyAnswer>;
  showCorrectAnswers?: boolean;
  showExplanations?: boolean;
  /** Preview mode: only show correct answers, hide candidate answers */
  preview?: boolean;
}

const statusMeta = (
  isCorrect: boolean,
  isSkipped: boolean,
  ungraded: boolean,
  t: (key: string, options?: { count?: number }) => string,
): { color: 'success' | 'error' | 'default' | 'warning'; icon: React.ReactNode; label: string } => {
  if (ungraded) return { color: 'warning', icon: <PendingIcon fontSize="small" />, label: t('common.pendingReview') };
  if (isCorrect) return { color: 'success', icon: <CheckCircleIcon fontSize="small" />, label: t('common.correct') };
  if (isSkipped) return { color: 'default', icon: <HelpIcon fontSize="small" />, label: t('common.skipped') };
  return { color: 'error', icon: <CancelIcon fontSize="small" />, label: t('common.incorrect') };
};

export const QuestionReviewAccordion = ({
  results,
  candidateAnswers,
  showCorrectAnswers = true,
  showExplanations = true,
  preview = false
}: QuestionReviewAccordionProps) => {
  const { t } = useTranslation();

  if (results.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary">
        {t('common.noQuestionsToReview')}
      </Typography>
    );
  }

  return (
    <Box>
      <Typography variant="h6" sx={{ fontWeight: 600, mb: 1.5 }}>
        {t('common.questionReview')}
      </Typography>
      <Stack spacing={1}>
        {results.map((r, i) => {
          const meta = statusMeta(
            r.result.isCorrect,
            candidateAnswers[r.questionId] === null || candidateAnswers[r.questionId] === undefined,
            r.result.ungraded ?? false,
            t,
          );
          const candidateText = formatAnswer(r.question, candidateAnswers[r.questionId] ?? null, t);
          const correctText = formatCorrectAnswer(r.question, t);
          return (
            <Accordion
              key={r.questionId}
              disableGutters
              sx={{
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1.5,
                '&:before': { display: 'none' },
                borderLeftWidth: 4,
                borderLeftColor: preview ? 'primary.main' :
                  meta.color === 'success'
                    ? 'success.main'
                    : meta.color === 'error'
                      ? 'error.main'
                      : meta.color === 'warning'
                        ? 'warning.main'
                        : 'grey.500',
              }}
            >
              <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{
                  minWidth: 0,
                  '& .MuiAccordionSummary-content': { minWidth: 0, overflow: 'hidden' },
                }}
              >
                <Stack
                  direction="row"
                  spacing={1.5}
                  sx={{ width: '100%', flex: 1, minWidth: 0, alignItems: 'center', overflow: 'hidden' }}
                >
                  <Typography
                    variant="overline"
                    sx={{ fontWeight: 700, color: 'primary.main', minWidth: 40, flexShrink: 0 }}
                  >
                    Q{i + 1}
                  </Typography>
                  <Typography
                    sx={{
                      fontWeight: 600,
                      flex: '1 1 0%',
                      minWidth: 0,
                      overflow: 'hidden',
                      overflowWrap: 'anywhere',
                      display: '-webkit-box',
                      WebkitBoxOrient: 'vertical',
                      WebkitLineClamp: 2,
                    }}
                  >
                    {r.question.title || t('common.untitledQuestion')}
                  </Typography>
                  {!preview && (
                    <Stack direction="row" spacing={0.75} sx={{ display: { xs: 'none', md: 'flex' }, alignItems: "center", flexShrink: 0 }}>
                      <Chip
                        label={meta.label}
                        color={meta.color}
                        size="small"
                        icon={meta.icon as React.ReactElement}
                      />
                      <Typography variant="caption" color="text.secondary">
                        {r.pointsEarned}/{r.pointsPossible} {t('common.pointsAbbrev')}
                      </Typography>
                    </Stack>
                  )}
                </Stack>
              </AccordionSummary>
              <AccordionDetails>
                <Divider sx={{ mb: 2 }} />
                <Stack direction="row" spacing={0.75} useFlexGap sx={{ mb: 1.5, flexWrap: "wrap" }}>
                  <Chip label={getQuestionTypeLabel(r.question.type, t)} size="small" variant="outlined" />
                  <DifficultyChip difficulty={r.question.difficulty} />
                  <PointsBadge points={r.pointsPossible} />
                </Stack>
                {r.question.content.html && (
                  <Box
                    sx={{
                      mb: 2,
                      fontSize: '0.95rem',
                      lineHeight: 1.7,
                      '& pre': {
                        backgroundColor: '#0f172a',
                        color: '#e2e8f0',
                        p: 1.5,
                        borderRadius: 1,
                        overflowX: 'auto',
                      },
                    }}
                    dangerouslySetInnerHTML={{ __html: r.question.content.html }}
                  />
                )}
                {showCorrectAnswers && (
                  <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                    {!preview && (
                      <Box sx={{ flex: 1 }}>
                        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                          {t('common.yourAnswer')}
                        </Typography>
                        <Box
                          sx={{
                            mt: 0.5,
                            p: 1.5,
                            border: '1px solid',
                            borderColor: 'divider',
                            borderRadius: 1.5,
                            backgroundColor: 'background.default',
                            whiteSpace: 'pre-wrap',
                            fontSize: '0.9rem',
                            minHeight: 40,
                          }}
                        >
                          {candidateText || <em>{t('common.noAnswer')}</em>}
                        </Box>
                      </Box>
                    )}
                    <Box sx={{ flex: 1 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                        {preview ? t('common.answer') : t('common.correctAnswer')}
                      </Typography>
                      <Box
                        sx={{
                          mt: 0.5,
                          p: 1.5,
                          border: '1px solid',
                          borderColor: 'success.light',
                          borderRadius: 1.5,
                          backgroundColor: 'rgba(34,197,94,0.06)',
                          whiteSpace: 'pre-wrap',
                          fontSize: '0.9rem',
                          minHeight: 40,
                        }}
                      >
                        {correctText}
                      </Box>
                    </Box>
                  </Stack>
                )}
                {showExplanations && r.question.explanation && (
                  <Box sx={{ mt: 2, p: 2, borderRadius: 1.5, backgroundColor: 'rgba(99,102,241,0.06)' }}>
                    <Typography variant="caption" color="primary.main" sx={{ fontWeight: 700 }}>
                      {t('common.explanation')}
                    </Typography>
                    <Box
                      sx={{ mt: 0.5, fontSize: '0.9rem' }}
                      dangerouslySetInnerHTML={{ __html: r.question.explanation.html || r.question.explanation.text }}
                    />
                  </Box>
                )}
              </AccordionDetails>
            </Accordion>
          );
        })}
      </Stack>
    </Box>
  );
};
