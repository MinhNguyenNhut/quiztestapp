import { memo, useCallback } from 'react';
import { Box, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PaletteCell } from './PaletteCell';
import { useAppSelector } from '../../features/store';

export type PaletteStatus = 'unanswered' | 'current' | 'answered' | 'flagged';

const LEGEND_ITEMS: { status: PaletteStatus; color: string; label: string }[] = [
  { status: 'unanswered', color: 'divider', label: 'unanswered' },
  { status: 'current', color: 'primary.main', label: 'current' },
  { status: 'answered', color: 'success.main', label: 'answered' },
  { status: 'flagged', color: 'warning.main', label: 'flagged' },
];

interface QuestionPaletteProps {
  total: number;
  currentIndex: number;
  flags: string[];
  questions: { id: string; title: string }[];
  onJump: (index: number) => void;
}

export const QuestionPalette = memo(({
  total,
  currentIndex,
  flags,
  questions,
  onJump,
}: QuestionPaletteProps) => {
  const { t } = useTranslation();
  const answeredCount = useAppSelector((state) => state.exam.answeredCount);

  return (
    <Card variant="outlined" sx={{ borderRadius: 2, overflow: 'hidden' }}>
      <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
        <Stack
          direction="row"
          sx={{ mb: 1.5, alignItems: 'center', justifyContent: 'space-between', gap: 1 }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              {t('examUi.questionPalette')}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {t('examUi.questionCount', { count: total })}
            </Typography>
          </Box>
          <Chip
            size="small"
            color="primary"
            variant="outlined"
            label={`${answeredCount}/${total}`}
            aria-label={`${answeredCount} ${t('examUi.answeredOf', { total })}`}
            sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
          />
        </Stack>
        <Box
          role="group"
          aria-label={t('examUi.questionPalette')}
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, 40px)',
            gap: 1,
            justifyContent: 'start',
            alignContent: 'start',
            maxHeight: { xs: 'min(32vh, 224px)', md: 'min(36vh, 288px)' },
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            mb: 1.5,
            py: 0.5,
            px: 0.5,
          }}
        >
          {questions.map((q, i) => (
            <QuestionPaletteCell
              key={q.id}
              question={q}
              index={i}
              isFlagged={flags.includes(q.id)}
              isCurrent={i === currentIndex}
              onJump={onJump}
            />
          ))}
        </Box>
        <Stack
          direction="row"
          useFlexGap
          spacing={1.25}
          sx={{ flexWrap: 'wrap', alignItems: 'center' }}
        >
          {LEGEND_ITEMS.map(({ status, color, label }) => (
            <LegendRow
              key={status}
              color={color}
              label={t(`examUi.legend.${label}`)}
              border={status === 'unanswered'}
            />
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
});

interface QuestionPaletteCellProps {
  question: { id: string; title: string };
  index: number;
  isFlagged: boolean;
  isCurrent: boolean;
  onJump: (index: number) => void;
}

const QuestionPaletteCell = memo(({
  question,
  index,
  isFlagged,
  isCurrent,
  onJump,
}: QuestionPaletteCellProps) => {
  const { t } = useTranslation();
  const answered = useAppSelector((state) => Boolean(state.exam.answeredQuestions[question.id]));
  const status: PaletteStatus = isCurrent
    ? 'current'
    : isFlagged && !answered
      ? 'flagged'
      : answered
        ? 'answered'
        : 'unanswered';
  const tooltip = t('examUi.questionShort', {
    number: index + 1,
    title: question.title || t('examUi.untitledQuestion'),
  });
  const handleClick = useCallback(() => onJump(index), [onJump, index]);

  return (
    <PaletteCell
      index={index}
      status={status}
      tooltip={tooltip}
      flagged={isFlagged}
      isCurrent={isCurrent}
      onClick={handleClick}
    />
  );
});

const LegendRow = ({ color, label, border }: { color: string; label: string; border?: boolean }) => (
  <Stack direction="row" sx={{ alignItems: 'center' }} spacing={0.75}>
    <Box
      sx={{
        width: 10,
        height: 10,
        borderRadius: 1,
        backgroundColor: border ? 'background.paper' : color,
        border: border ? '1px solid' : 'none',
        borderColor: border ? 'divider' : 'transparent',
        flexShrink: 0,
      }}
    />
    <Typography variant="caption" color="text.secondary">
      {label}
    </Typography>
  </Stack>
);
