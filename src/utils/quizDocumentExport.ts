import {
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import type { Question, Quiz } from '../types/quiz';

export interface QuizExportLabels {
  studentName: string;
  date: string;
  answerKey: string;
  correctAnswer: string;
  manualGrading: string;
  emptyQuiz: string;
}

function contentRuns(html: string, fallbackText: string) {
  if (!html) return [new TextRun(fallbackText)];

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const runs: (TextRun | ImageRun)[] = [];

  const visit = (
    node: Node,
    style: { bold?: boolean; italics?: boolean; underline?: object; superScript?: boolean; subScript?: boolean } = {},
  ) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent) runs.push(new TextRun({ text: node.textContent, ...style }));
      return;
    }

    if (!(node instanceof HTMLElement)) return;

    if (node.tagName === 'IMG') {
      const source = node.getAttribute('src') ?? '';
      const match = source.match(/^data:image\/(png|jpe?g|gif|bmp);base64,/i);
      if (match) {
        const type = match[1].toLowerCase().replace('jpeg', 'jpg') as 'png' | 'jpg' | 'gif' | 'bmp';
        runs.push(
          new ImageRun({
            data: source,
            type,
            transformation: { width: 360, height: 240 },
            altText: { name: node.getAttribute('alt') ?? '' },
          }),
        );
      } else {
        const alt = node.getAttribute('alt');
        if (alt) runs.push(new TextRun(`[${alt}]`));
      }
      return;
    }

    const tag = node.tagName.toLowerCase();
    const childStyle = {
      ...style,
      ...(tag === 'strong' || tag === 'b' ? { bold: true } : {}),
      ...(tag === 'em' || tag === 'i' ? { italics: true } : {}),
      ...(tag === 'u' ? { underline: {} } : {}),
      ...(tag === 'sup' ? { superScript: true } : {}),
      ...(tag === 'sub' ? { subScript: true } : {}),
    };

    if (tag === 'br' || tag === 'p' || tag === 'div' || tag === 'li') {
      if (tag !== 'br' && runs.length > 0) runs.push(new TextRun('\n'));
      if (tag === 'br') {
        runs.push(new TextRun('\n'));
        return;
      }
    }
    node.childNodes.forEach((child) => visit(child, childStyle));
  };

  parsed.body.childNodes.forEach((node) => visit(node));
  return runs.length ? runs : [new TextRun(fallbackText)];
}

function correctAnswer(question: Question, labels: QuizExportLabels): string {
  switch (question.type) {
    case 'single_choice':
    case 'multiple_choice':
    case 'true_false':
      return question.options.filter((option) => option.isCorrect).map((option) => option.text).join(', ') || '—';
    case 'fill_in_blank':
      return (question.blanks ?? []).map((blank, index) => `${index + 1}. ${blank.correctAnswer ?? '—'}`).join('\n');
    case 'matching':
      return (question.matchingPairs ?? []).map((pair) => `${pair.left} → ${pair.right}`).join('\n');
    case 'short_answer':
      return question.expectedAnswer || labels.manualGrading;
    case 'essay':
      return labels.manualGrading;
    case 'reading_comprehension':
      return '';
  }
}

function questionParagraphs(
  question: Question,
  number: string,
): Paragraph[] {
  const paragraphs = [
    new Paragraph({
      children: [
        new TextRun({ text: `${number}. `, bold: true }),
        ...contentRuns(question.content.html, question.content.text),
      ],
      spacing: { before: 160, after: 80 },
    }),
  ];

  if (question.passage) {
    paragraphs.push(
      new Paragraph({
        children: contentRuns(question.passage.html, question.passage.text),
        indent: { left: 360 },
        spacing: { after: 120 },
      }),
    );
  }

  if (question.options.length) {
    question.options
      .slice()
      .sort((a, b) => a.order - b.order)
      .forEach((option, index) => {
        paragraphs.push(new Paragraph({ text: `[${String.fromCharCode(65 + index)}] ${option.text}`, indent: { left: 360 } }));
      });
  }

  if (question.type === 'matching') {
    (question.matchingPairs ?? []).forEach((pair) => {
      paragraphs.push(new Paragraph({ text: `${pair.left}    ____________________`, indent: { left: 360 } }));
    });
  } else if (question.type === 'fill_in_blank') {
    (question.blanks ?? []).forEach((_, index) => {
      paragraphs.push(new Paragraph({ text: `${index + 1}. ____________________`, indent: { left: 360 } }));
    });
  } else if (question.type === 'short_answer' || question.type === 'essay') {
    const lineCount = question.type === 'essay' ? 6 : 3;
    for (let index = 0; index < lineCount; index += 1) {
      paragraphs.push(new Paragraph({ text: '________________________________________________________________________' }));
    }
  }

  (question.childQuestions ?? []).forEach((child, index) => {
    paragraphs.push(...questionParagraphs(child, `${number}.${index + 1}`));
  });

  return paragraphs;
}

function answerKeyParagraphs(
  question: Question,
  number: string,
  labels: QuizExportLabels,
): Paragraph[] {
  const answer = correctAnswer(question, labels);
  const paragraphs = answer
    ? [
        new Paragraph({
          children: [
            new TextRun({ text: `${number}. `, bold: true }),
            ...contentRuns(question.content.html, question.content.text),
          ],
        }),
        new Paragraph({
          children: [
            new TextRun({ text: `${labels.correctAnswer}: `, bold: true }),
            new TextRun(answer),
          ],
          spacing: { after: 120 },
        }),
      ]
    : [];

  (question.childQuestions ?? []).forEach((child, index) => {
    paragraphs.push(...answerKeyParagraphs(child, `${number}.${index + 1}`, labels));
  });
  return paragraphs;
}

export async function downloadQuizAsWord(
  quiz: Quiz,
  questions: Question[],
  includeAnswerKey: boolean,
  labels: QuizExportLabels,
): Promise<void> {
  if (!questions.length) throw new Error(labels.emptyQuiz);

  const children = [
    new Paragraph({ text: quiz.title, heading: HeadingLevel.TITLE }),
    ...(quiz.description ? [new Paragraph({ text: quiz.description })] : []),
    new Paragraph({ text: `${labels.studentName}: ______________________________` }),
    new Paragraph({ text: `${labels.date}: ____________________`, spacing: { after: 200 } }),
    ...questions.flatMap((question, index) =>
      questionParagraphs(question, String(index + 1)),
    ),
  ];

  if (includeAnswerKey) {
    children.push(new Paragraph({ text: labels.answerKey, heading: HeadingLevel.HEADING_1 }));
    questions.forEach((question, index) => {
      children.push(...answerKeyParagraphs(question, String(index + 1), labels));
    });
  }

  const document = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(document);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = `${quiz.title.trim().replace(/[<>:"/\\|?*]/g, '-') || 'quiz'}.docx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
