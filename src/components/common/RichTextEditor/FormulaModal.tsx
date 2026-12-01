import { useRef, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Button,
  Box,
  Stack,
  Typography,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import FunctionsIcon from '@mui/icons-material/Functions';
import { formatMathExpression } from './mathFormat.ts';

const FORMULA_CATEGORIES = [
  'powers',
  'roots',
  'algebra',
  'geometry',
  'logarithms',
  'trigonometry',
  'coordinate',
  'sequencesCalculus',
] as const;

type FormulaCategory = (typeof FORMULA_CATEGORIES)[number];

const FORMULA_PRESETS: Record<FormulaCategory, { label: string; expression: string }[]> = {
  powers: [
    { label: 'powerProduct', expression: 'a^m·a^n=a^(m+n)' },
    { label: 'powerQuotient', expression: '(a^m)/(a^n)=a^(m-n)' },
    { label: 'powerOfPower', expression: '(a^m)^n=a^(m·n)' },
    { label: 'negativeExponent', expression: 'a^(-n)=1/(a^n)' },
  ],
  roots: [
    { label: 'rootProduct', expression: 'sqrt(a·b)=sqrt(a)·sqrt(b)' },
    { label: 'nthRoot', expression: 'root(n,x)' },
    { label: 'rootOfPower', expression: 'root(n,a^n)=a' },
  ],
  algebra: [
    { label: 'squareOfSum', expression: '(a+b)^2=a^2+2·a·b+b^2' },
    { label: 'squareOfDifference', expression: '(a-b)^2=a^2-2·a·b+b^2' },
    { label: 'differenceOfSquares', expression: 'a^2-b^2=(a-b)·(a+b)' },
    { label: 'quadraticFormula', expression: 'x=(-b±sqrt(b^2-4·a·c))/(2·a)' },
  ],
  geometry: [
    { label: 'triangleArea', expression: 'A=(b·h)/2' },
    { label: 'pythagoreanTheorem', expression: 'a^2+b^2=c^2' },
    { label: 'circleArea', expression: 'A=π·r^2' },
    { label: 'cylinderVolume', expression: 'V=π·r^2·h' },
  ],
  logarithms: [
    { label: 'logDefinition', expression: 'log_b(x)=y' },
    { label: 'logProduct', expression: 'log_b(x·y)=log_b(x)+log_b(y)' },
    { label: 'logPower', expression: 'log_b(x^k)=k·log_b(x)' },
    { label: 'logChangeOfBase', expression: '(log_c(x))/(log_c(b))' },
  ],
  trigonometry: [
    { label: 'sineRatio', expression: 'sin(θ)=(opposite)/(hypotenuse)' },
    { label: 'trigIdentity', expression: 'sin^2(θ)+cos^2(θ)=1' },
    { label: 'tangentIdentity', expression: 'tan(θ)=sin(θ)/cos(θ)' },
    { label: 'lawOfCosines', expression: 'c^2=a^2+b^2-2·a·b·cos(C)' },
  ],
  coordinate: [
    { label: 'distanceFormula', expression: 'd=sqrt((x_2-x_1)^2+(y_2-y_1)^2)' },
    { label: 'slopeFormula', expression: 'm=(y_2-y_1)/(x_2-x_1)' },
    { label: 'midpointFormula', expression: 'M=((x_1+x_2)/2,(y_1+y_2)/2)' },
  ],
  sequencesCalculus: [
    { label: 'arithmeticSequence', expression: 'a_n=a_1+(n-1)·d' },
    { label: 'geometricSequence', expression: 'a_n=a_1·r^(n-1)' },
    { label: 'probability', expression: 'P(A)=(favorable outcomes)/(total outcomes)' },
    { label: 'powerRuleDerivative', expression: '(d)/(dx)(x^n)=n·x^(n-1)' },
    { label: 'powerRuleIntegral', expression: '∫x^n dx=(x^(n+1))/(n+1)+C' },
  ],
};

interface FormulaModalProps {
  open: boolean;
  onClose: () => void;
  onInsert: (expression: string) => void;
}

export default function FormulaModal({ open, onClose, onInsert }: FormulaModalProps) {
  const { t } = useTranslation();
  const [expression, setExpression] = useState('');
  const [formulaCategory, setFormulaCategory] = useState<FormulaCategory>('powers');
  const expressionRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);

  const handleInsert = () => {
    if (expression.trim()) {
      onInsert(expression.trim());
      setExpression('');
      onClose();
    }
  };

  const handleClose = () => {
    setExpression('');
    onClose();
  };

  const insertTemplate = (template: string) => {
    const input = expressionRef.current;
    const start = input?.selectionStart ?? expression.length;
    const end = input?.selectionEnd ?? expression.length;
    const nextExpression =
      expression.slice(0, start) + template + expression.slice(end);
    const placeholderStart = template.indexOf('□');
    setExpression(nextExpression);

    window.requestAnimationFrame(() => {
      if (!input) return;
      input.focus();
      if (placeholderStart >= 0) {
        input.setSelectionRange(
          start + placeholderStart,
          start + placeholderStart + 1,
        );
      } else {
        const cursor = start + template.length;
        input.setSelectionRange(cursor, cursor);
      }
    });
  };

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <FunctionsIcon color="primary" />
        {t('richTextEditor.formulaModal.title')}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, mt: 1 }}>
          {t('richTextEditor.formulaModal.description')}
        </Typography>
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ mb: 1.5, flexWrap: 'wrap' }}
        >
          {[
            ['fraction', '(□)/(□)'],
            ['exponent', '□^□'],
            ['subscript', '□_□'],
            ['squareRoot', 'sqrt(□)'],
            ['nthRoot', 'root(□,□)'],
            ['logarithm', 'log_□(□)'],
            ['trigonometry', 'sin(□)'],
          ].map(([label, template]) => (
            <Button
              key={label}
              size="small"
              variant="outlined"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertTemplate(template)}
            >
              {t(`richTextEditor.formulaModal.${label}`)}
            </Button>
          ))}
        </Stack>
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ mb: 1.5, flexWrap: 'wrap' }}
        >
          {['π', 'θ', 'α', 'β', '±', '·', '≤', '≥', '≠'].map((symbol) => (
            <Button
              key={symbol}
              size="small"
              variant="text"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertTemplate(symbol)}
              aria-label={t('richTextEditor.formulaModal.insertSymbol', { symbol })}
            >
              {symbol}
            </Button>
          ))}
        </Stack>
        <FormControl fullWidth size="small" sx={{ mb: 1.5 }}>
          <InputLabel id="formula-category-label">
            {t('richTextEditor.formulaModal.category')}
          </InputLabel>
          <Select
            labelId="formula-category-label"
            value={formulaCategory}
            label={t('richTextEditor.formulaModal.category')}
            onChange={(event) => {
              const nextCategory = event.target.value;
              if (FORMULA_CATEGORIES.some((category) => category === nextCategory)) {
                setFormulaCategory(nextCategory as FormulaCategory);
              }
            }}
          >
            {FORMULA_CATEGORIES.map((category) => (
              <MenuItem key={category} value={category}>
                {t(`richTextEditor.formulaModal.categories.${category}`)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ mb: 1.5, flexWrap: 'wrap' }}
        >
          {FORMULA_PRESETS[formulaCategory].map((preset) => (
            <Button
              key={preset.label}
              size="small"
              variant="outlined"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertTemplate(preset.expression)}
            >
              {t(`richTextEditor.formulaModal.presets.${preset.label}`)}
            </Button>
          ))}
        </Stack>
        <TextField
          autoFocus
          fullWidth
          multiline
          rows={3}
          inputRef={expressionRef}
          placeholder={t('richTextEditor.formulaModal.expressionPlaceholder')}
          value={expression}
          onChange={(e) => setExpression(e.target.value)}
          variant="outlined"
        />
        {expression.trim() && (
          <Box
            sx={{
              mt: 2,
              p: 2,
              bgcolor: 'action.hover',
              borderRadius: 2,
              border: '1px solid',
              borderColor: 'divider',
            }}
          >
            <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
              {t('richTextEditor.formulaModal.preview')}
            </Typography>
            <Box
              sx={{
                fontSize: '1.1rem',
                p: 1.5,
                bgcolor: 'background.paper',
                borderRadius: 1,
                border: '1px solid',
                borderColor: 'divider',
                overflowX: 'auto',
              }}
              dangerouslySetInnerHTML={{ __html: formatMathExpression(expression) }}
            />
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>{t('common.cancel')}</Button>
        <Button variant="contained" onClick={handleInsert} disabled={!expression.trim()}>
          {t('common.add')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
