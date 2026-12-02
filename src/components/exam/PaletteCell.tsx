import { Box, Tooltip } from '@mui/material';
import { useTranslation } from 'react-i18next';
import FlagIcon from '@mui/icons-material/Flag';
import type { PaletteStatus } from './QuestionPalette';

interface PaletteCellProps {
  index: number;
  status: PaletteStatus;
  tooltip: string;
  flagged: boolean;
  isCurrent: boolean;
  onClick: () => void;
}

export const PaletteCell = ({
  index,
  status,
  tooltip,
  flagged,
  isCurrent,
  onClick,
}: PaletteCellProps) => {
  const { t } = useTranslation();
  const backgroundColor = isCurrent
    ? 'primary.main'
    : status === 'answered'
      ? 'success.main'
      : status === 'flagged'
        ? 'warning.main'
        : 'background.paper';
  const foregroundColor = isCurrent
    ? 'primary.contrastText'
    : status === 'answered'
      ? 'success.contrastText'
      : status === 'flagged'
        ? 'warning.contrastText'
        : 'text.primary';
  const ariaLabel = flagged
    ? t('examUi.goToQuestionFlagged', { number: index + 1 })
    : t('examUi.goToQuestion', { number: index + 1 });

  return (
    <Tooltip title={tooltip} arrow placement="top">
      <Box
        component="button"
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        aria-current={isCurrent ? 'true' : undefined}
        sx={{
          position: 'relative',
          width: 40,
          height: 40,
          borderRadius: 1.25,
          backgroundColor,
          color: foregroundColor,
          border: '1px solid',
          borderColor: isCurrent
            ? 'primary.dark'
            : status === 'unanswered'
              ? 'divider'
              : 'transparent',
          cursor: 'pointer',
          fontWeight: 700,
          fontSize: 13,
          fontFamily: 'inherit',
          transition: 'transform 0.15s ease, box-shadow 0.15s ease',
          '&:hover': {
            transform: 'translateY(-1px)',
            boxShadow: 2,
          },
          '&:focus-visible': {
            outline: '2px solid',
            outlineColor: 'primary.main',
            outlineOffset: 2,
          },
        }}
      >
        {index + 1}
        {flagged && (
          <Box
            component="span"
            sx={{
              position: 'absolute',
              top: -5,
              right: -5,
              color: 'warning.main',
              backgroundColor: 'background.paper',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 18,
              height: 18,
              border: '1px solid',
              borderColor: 'background.paper',
            }}
          >
            <FlagIcon sx={{ fontSize: 12 }} />
          </Box>
        )}
        {status === 'answered' && !flagged && (
          <Box
            component="span"
            sx={{
              position: 'absolute',
              top: -5,
              right: -5,
              color: 'success.main',
              backgroundColor: 'background.paper',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 18,
              height: 18,
              fontSize: 10,
              fontWeight: 700,
              border: '1px solid',
              borderColor: 'background.paper',
            }}
          >
            ✓
          </Box>
        )}
      </Box>
    </Tooltip>
  );
};
