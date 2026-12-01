import type { TFunction } from 'i18next';
import type { AnyAnswer } from '../../types/answer';
import type { Question } from '../../types/quiz';

export const formatAnswer = (
  question: Question,
  answer: AnyAnswer,
  t: TFunction,
): string => {
  if (!answer) return '—';
  switch (answer.type) {
    case 'single_choice': {
      const option = question.options.find((item) => item.id === answer.optionId);
      return option?.text ?? t('common.unknown');
    }
    case 'multiple_choice':
      return question.options
        .filter((option) => answer.optionIds.includes(option.id))
        .map((option) => option.text)
        .join(', ') || t('common.none');
    case 'true_false':
      return answer.value ? t('common.true') : t('common.false');
    case 'fill_in_blank':
      return (question.blanks ?? [])
        .map((blank, index) => `${index + 1}. ${answer.values?.[blank.id] ?? ''}`)
        .join('\n');
    case 'matching':
      return (question.matchingPairs ?? [])
        .map((pair) => `${pair.left} → ${answer.pairs?.[pair.id] ?? '?'}`)
        .join('\n');
    case 'short_answer':
    case 'essay':
      return answer.text;
    case 'reading_comprehension':
      return t('common.seeSubQuestions', { count: Object.keys(answer.childAnswers ?? {}).length });
    default:
      return '—';
  }
};

export const formatCorrectAnswer = (
  question: Question,
  t: TFunction,
): string => {
  switch (question.type) {
    case 'single_choice':
    case 'multiple_choice': {
      const correct = question.options.filter((option) => option.isCorrect).map((option) => option.text);
      return correct.length > 0 ? correct.join(', ') : '—';
    }
    case 'true_false':
      return question.options.find((option) => option.isCorrect)?.text ?? '—';
    case 'fill_in_blank':
      return (question.blanks ?? [])
        .map((blank, index) => `${index + 1}. ${blank.correctAnswer ?? '—'}`)
        .join('\n');
    case 'matching':
      return (question.matchingPairs ?? [])
        .map((pair) => `${pair.left} → ${pair.right}`)
        .join('\n');
    case 'short_answer':
      return question.expectedAnswer ?? t('common.manualGrading');
    case 'essay':
      return t('common.manualGradingRubric');
    case 'reading_comprehension':
      return t('common.seeSubQuestionsOnly');
    default:
      return '—';
  }
};
