import type { TFunction } from 'i18next';
import type { jsPDF } from 'jspdf';
import type { CandidateFieldsConfig } from '../types/candidate';
import type { AnyAnswer } from '../types/answer';
import type { Question, Quiz } from '../types/quiz';
import type { Submission } from '../types/submission';
import type { BreakdownStat } from '../shared/utils/resultStats';
import type { ScoreSummary } from '../shared/utils/scoring';
import { checkAnswer } from '../shared/utils/answerCheck';
import { formatAnswer, formatCorrectAnswer } from '../shared/utils/answerFormatting';
import { isAnswered } from '../types/answer';
import { getQuestionTypeLabel } from '../types/quiz';

import regularFontUrl from '../assets/fonts/NotoSans-Regular.ttf?url';
import boldFontUrl from '../assets/fonts/NotoSans-Bold.ttf?url';

interface ResultPdfOptions {
  quiz: Quiz;
  submission: Submission;
  summary: ScoreSummary;
  difficulties: BreakdownStat[];
  fieldsConfig: CandidateFieldsConfig;
  passed: boolean;
  timeSpentSeconds: number;
  showPassFail: boolean;
  showScores: boolean;
  showAnswers: boolean;
  showExplanations: boolean;
  locale: string;
  t: TFunction;
}

interface PdfLayout {
  pdf: jsPDF;
  margin: number;
  pageWidth: number;
  pageHeight: number;
  contentWidth: number;
  y: number;
}

interface PdfTextOptions {
  fontSize?: number;
  bold?: boolean;
  color?: [number, number, number];
  x?: number;
  width?: number;
}

interface QuestionScore {
  isCorrect: boolean;
  ungraded: boolean;
  pointsEarned: number;
  pointsPossible: number;
}

const COLORS = {
  ink: [30, 41, 59] as [number, number, number],
  muted: [100, 116, 139] as [number, number, number],
  accent: [37, 99, 235] as [number, number, number],
  rule: [226, 232, 240] as [number, number, number],
  card: [248, 250, 252] as [number, number, number],
  success: [21, 128, 61] as [number, number, number],
  successTint: [240, 253, 244] as [number, number, number],
  error: [185, 28, 28] as [number, number, number],
  errorTint: [254, 242, 242] as [number, number, number],
  warning: [161, 98, 7] as [number, number, number],
};

let fontDataPromise: Promise<{ regular: string; bold: string }> | undefined;

async function fetchFontAsBase64(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load PDF font (${response.status}).`);

  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function loadFontData(): Promise<{ regular: string; bold: string }> {
  if (!fontDataPromise) {
    fontDataPromise = Promise.all([
      fetchFontAsBase64(regularFontUrl),
      fetchFontAsBase64(boldFontUrl),
    ])
      .then(([regular, bold]) => ({ regular, bold }))
      .catch((error: unknown) => {
        fontDataPromise = undefined;
        throw error;
      });
  }
  return fontDataPromise;
}

function ensureSpace(layout: PdfLayout, height: number): void {
  if (layout.y + height <= layout.pageHeight - layout.margin) return;
  layout.pdf.addPage();
  layout.y = layout.margin;
}

function writeText(
  layout: PdfLayout,
  text: string,
  options: PdfTextOptions = {},
): void {
  const { pdf, margin, contentWidth } = layout;
  const fontSize = options.fontSize ?? 9;
  const x = options.x ?? margin;
  const width = options.width ?? contentWidth - (x - margin);
  const lineHeight = fontSize * 1.5;

  pdf.setFont('NotoSans', options.bold ? 'bold' : 'normal');
  pdf.setFontSize(fontSize);
  pdf.setTextColor(...(options.color ?? COLORS.ink));
  const lines = pdf.splitTextToSize(text.trim() || '—', width);

  for (const line of lines) {
    ensureSpace(layout, lineHeight);
    pdf.text(line, x, layout.y);
    layout.y += lineHeight;
  }
}

function writeSectionTitle(layout: PdfLayout, title: string): void {
  ensureSpace(layout, 34);
  writeText(layout, title, { fontSize: 12, bold: true, color: COLORS.ink });
  layout.pdf.setDrawColor(...COLORS.rule);
  layout.pdf.line(layout.margin, layout.y + 2, layout.pageWidth - layout.margin, layout.y + 2);
  layout.y += 14;
}

function writeField(layout: PdfLayout, label: string, value: string): void {
  writeText(layout, label, { fontSize: 8, bold: true, color: COLORS.muted });
  writeText(layout, value || '—', { fontSize: 9 });
  layout.y += 3;
}

function formatValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  return Array.isArray(value) ? value.join(', ') : String(value);
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—';
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  if (minutes === 0) return `${remainingSeconds}s`;
  return `${minutes}m ${remainingSeconds}s`;
}

function cleanRichText(html: string): string {
  if (!html) return '';
  return new DOMParser()
    .parseFromString(html, 'text/html')
    .body.textContent?.replace(/\s+/g, ' ')
    .trim() ?? '';
}

function drawMetricCards(
  layout: PdfLayout,
  metrics: Array<{ label: string; value: string }>,
): void {
  const columns = 2;
  const gap = 10;
  const cardWidth = (layout.contentWidth - gap) / columns;
  const cardHeight = 48;

  for (let index = 0; index < metrics.length; index += columns) {
    ensureSpace(layout, cardHeight + gap);
    const cardY = layout.y;
    for (let column = 0; column < columns; column += 1) {
      const metric = metrics[index + column];
      if (!metric) continue;

      const x = layout.margin + column * (cardWidth + gap);
      layout.pdf.setFillColor(...COLORS.card);
      layout.pdf.setDrawColor(...COLORS.rule);
      layout.pdf.roundedRect(x, cardY, cardWidth, cardHeight, 6, 6, 'FD');
      layout.pdf.setFont('NotoSans', 'normal');
      layout.pdf.setFontSize(8);
      layout.pdf.setTextColor(...COLORS.muted);
      layout.pdf.text(metric.label, x + 10, cardY + 15);
      layout.pdf.setFont('NotoSans', 'bold');
      layout.pdf.setFontSize(11);
      layout.pdf.setTextColor(...COLORS.ink);
      layout.pdf.text(
        layout.pdf.splitTextToSize(metric.value, cardWidth - 20).slice(0, 2),
        x + 10,
        cardY + 33,
      );
    }
    layout.y = cardY + cardHeight + gap;
  }
}

function drawDifficultyRows(
  layout: PdfLayout,
  difficulties: BreakdownStat[],
  t: TFunction,
): void {
  for (const difficulty of difficulties) {
    ensureSpace(layout, 36);
    const label = t(`difficulty.${difficulty.key}`);
    const percentage = Math.round(difficulty.accuracy * 100);
    writeText(
      layout,
      `${label}  ·  ${difficulty.correct}/${difficulty.total}  ·  ${percentage}%`,
      { fontSize: 9, bold: true },
    );

    const barY = layout.y + 1;
    const barHeight = 7;
    const barWidth = layout.contentWidth;
    layout.pdf.setFillColor(...COLORS.rule);
    layout.pdf.roundedRect(layout.margin, barY, barWidth, barHeight, 3.5, 3.5, 'F');
    if (difficulty.total > 0) {
      const fillWidth = Math.max(2, barWidth * difficulty.accuracy);
      const barColor = difficulty.accuracy >= 0.8
        ? COLORS.success
        : difficulty.accuracy >= 0.5
          ? [161, 98, 7] as [number, number, number]
          : COLORS.error;
      layout.pdf.setFillColor(...barColor);
      layout.pdf.roundedRect(layout.margin, barY, fillWidth, barHeight, 3.5, 3.5, 'F');
    }
    layout.y += 18;
  }
}

function questionStatus(
  score: QuestionScore,
  answer: AnyAnswer,
  t: TFunction,
): { label: string; color: [number, number, number] } {
  if (score.ungraded) return { label: t('common.pendingReview'), color: COLORS.warning };
  if (score.isCorrect) return { label: t('common.correct'), color: COLORS.success };
  if (!isAnswered(answer)) return { label: t('common.skipped'), color: COLORS.muted };
  return { label: t('common.incorrect'), color: COLORS.error };
}

function writeQuestion(
  layout: PdfLayout,
  question: Question,
  answer: AnyAnswer,
  number: string,
  score: QuestionScore,
  options: ResultPdfOptions,
): void {
  const { t } = options;
  ensureSpace(layout, 48);
  layout.y += 5;
  writeText(layout, `${number}. ${question.title || t('common.untitledQuestion')}`, {
    fontSize: 10,
    bold: true,
  });

  const status = questionStatus(score, answer, t);
  const pointsEarned = Math.round(score.pointsEarned * 10) / 10;
  const pointsPossible = Math.round(score.pointsPossible * 10) / 10;
  writeText(
    layout,
    `${getQuestionTypeLabel(question.type, t)}  ·  ${t(`difficulty.${question.difficulty}`)}  ·  ${status.label}  ·  ${pointsEarned}/${pointsPossible} ${t('common.pointsAbbrev')}`,
    { fontSize: 8, color: status.color },
  );

  const content = question.content.text || cleanRichText(question.content.html);
  if (content) writeText(layout, content, { fontSize: 9 });

  if (question.passage) {
    const passage = question.passage.text || cleanRichText(question.passage.html);
    if (passage) writeField(layout, t('result.passage'), passage);
  }

  if (options.showAnswers) {
    const candidateAnswer = isAnswered(answer) ? formatAnswer(question, answer, t) : t('common.noAnswer');
    writeField(layout, t('common.yourAnswer'), candidateAnswer);
    writeField(layout, t('common.correctAnswer'), formatCorrectAnswer(question, t));
  }

  if (options.showExplanations && question.explanation) {
    const explanation = question.explanation.text || cleanRichText(question.explanation.html);
    if (explanation) writeField(layout, t('common.explanation'), explanation);
  }

  layout.pdf.setDrawColor(...COLORS.rule);
  layout.pdf.line(layout.margin, layout.y + 3, layout.pageWidth - layout.margin, layout.y + 3);
  layout.y += 13;

  if (question.childQuestions?.length) {
    const childAnswers = answer?.type === 'reading_comprehension'
      ? answer.childAnswers
      : {};
    question.childQuestions.forEach((child, index) => {
      const childAnswer = childAnswers[child.id] ?? null;
      const result = checkAnswer(child, childAnswer);
      writeQuestion(
        layout,
        child,
        childAnswer,
        `${number}.${index + 1}`,
        {
          isCorrect: result.isCorrect,
          ungraded: !!result.ungraded,
          pointsEarned: result.ungraded ? 0 : result.pointsEarned * child.points,
          pointsPossible: child.points,
        },
        options,
      );
    });
  }
}

function drawFooter(pdf: jsPDF, t: TFunction): void {
  const pageCount = pdf.getNumberOfPages();
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 42;

  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    pdf.setDrawColor(...COLORS.rule);
    pdf.line(margin, pageHeight - 32, pageWidth - margin, pageHeight - 32);
    pdf.setFont('NotoSans', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(...COLORS.muted);
    pdf.text(t('result.title'), margin, pageHeight - 18);
    pdf.text(`${page} / ${pageCount}`, pageWidth - margin, pageHeight - 18, { align: 'right' });
  }
}

export async function createResultPdf(options: ResultPdfOptions): Promise<jsPDF> {
  const { jsPDF } = await import('jspdf');
  const fonts = await loadFontData();
  const answers = options.submission.answers ?? {};
  const candidate = options.submission.candidate ?? {};
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  pdf.addFileToVFS('NotoSans-Regular.ttf', fonts.regular);
  pdf.addFileToVFS('NotoSans-Bold.ttf', fonts.bold);
  pdf.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal');
  pdf.addFont('NotoSans-Bold.ttf', 'NotoSans', 'bold');
  pdf.setProperties({ title: `${options.quiz.title} — ${options.t('result.title')}` });

  const margin = 42;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - margin * 2;
  const title = options.quiz.title || options.t('quizList.untitledQuiz');
  pdf.setFont('NotoSans', 'bold');
  pdf.setFontSize(18);
  const titleLines = pdf.splitTextToSize(title, contentWidth - 28);
  const headerHeight = 34 + titleLines.length * 24;
  pdf.setFillColor(239, 246, 255);
  pdf.roundedRect(margin, margin, contentWidth, headerHeight, 8, 8, 'F');
  pdf.setFontSize(8);
  pdf.setTextColor(...COLORS.accent);
  pdf.text(options.t('result.title').toUpperCase(), margin + 14, margin + 17);
  pdf.setFont('NotoSans', 'bold');
  pdf.setFontSize(18);
  pdf.setTextColor(...COLORS.ink);
  pdf.text(titleLines, margin + 14, margin + 42);

  const layout: PdfLayout = {
    pdf,
    margin,
    pageWidth,
    pageHeight,
    contentWidth,
    y: margin + headerHeight + 18,
  };

  const submittedAt = options.submission.submittedAt
    ? new Date(options.submission.submittedAt)
    : null;
  if (submittedAt && Number.isFinite(submittedAt.getTime())) {
    const date = new Intl.DateTimeFormat(options.locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(submittedAt);
    writeText(layout, `${options.t('result.submittedAt')}: ${date}`, {
      fontSize: 8,
      color: COLORS.muted,
    });
    layout.y += 8;
  }

  if (options.showPassFail) {
    const statusLabel = options.passed
      ? options.t('common.passed')
      : options.t('common.didNotPass');
    const statusColor = options.passed ? COLORS.success : COLORS.error;
    const statusFill = options.passed ? COLORS.successTint : COLORS.errorTint;
    ensureSpace(layout, 34);
    pdf.setFillColor(...statusFill);
    pdf.roundedRect(margin, layout.y, contentWidth, 30, 6, 6, 'F');
    pdf.setFont('NotoSans', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(...statusColor);
    pdf.text(statusLabel, margin + 12, layout.y + 19);
    layout.y += 42;
  }

  if (options.showScores) {
    writeSectionTitle(layout, options.t('common.overallScore'));
    drawMetricCards(layout, [
      {
        label: options.t('common.score'),
        value: `${Math.round(options.summary.earnedPoints * 10) / 10} / ${options.summary.totalPoints} ${options.t('common.pointsAbbrev')}`,
      },
      {
        label: options.t('common.percentage'),
        value: `${options.summary.percentage}%`,
      },
      {
        label: options.t('common.correct'),
        value: String(options.summary.correct),
      },
      {
        label: options.t('common.wrong'),
        value: String(options.summary.wrong),
      },
      {
        label: options.t('common.skipped'),
        value: String(options.summary.skipped),
      },
      {
        label: options.t('common.timeUsed'),
        value: formatDuration(options.timeSpentSeconds),
      },
    ]);

    writeSectionTitle(layout, options.t('result.byDifficulty'));
    drawDifficultyRows(layout, options.difficulties, options.t);
  }

  writeSectionTitle(layout, options.t('common.candidateInformation'));
  const fields = options.fieldsConfig.fields;
  if (options.fieldsConfig.sections?.length) {
    options.fieldsConfig.sections.forEach((section) => {
      const sectionFields = fields.filter((field) => field.section === section.id);
      if (sectionFields.length === 0) return;
      writeText(layout, section.title, { fontSize: 9, bold: true, color: COLORS.accent });
      sectionFields.forEach((field) => {
        writeField(layout, field.label, formatValue(candidate[field.id]));
      });
    });
  } else {
    fields.forEach((field) => {
      writeField(layout, field.label, formatValue(candidate[field.id]));
    });
  }

  if (options.showAnswers || options.showExplanations) {
    writeSectionTitle(layout, options.t('common.questionReview'));
    options.summary.perQuestion.forEach((item, index) => {
      const answer = answers[item.questionId] ?? null;
      writeQuestion(
        layout,
        item.question,
        answer,
        String(index + 1),
        {
          isCorrect: item.result.isCorrect,
          ungraded: !!item.result.ungraded,
          pointsEarned: item.pointsEarned,
          pointsPossible: item.pointsPossible,
        },
        options,
      );
    });
  }

  drawFooter(pdf, options.t);
  return pdf;
}

export async function downloadResultPdf(options: ResultPdfOptions): Promise<void> {
  const pdf = await createResultPdf(options);
  const title = options.quiz.title || options.t('quizList.untitledQuiz');
  const fileBase = (title || 'quiz')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 100) || 'quiz';
  pdf.save(`${fileBase}-result.pdf`);
}
