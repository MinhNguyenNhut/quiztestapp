import type { Difficulty, QuestionFormValues, QuestionType, QuizFormValues } from '../types/quiz';
import { apiPost, HttpError } from './httpClient';

export type AiQuizDifficulty = Difficulty | 'mixed';
export type AiQuizLanguage = 'vi' | 'en';

export interface AiQuizSourceImage {
  pageNumber: number;
  data: string;
}

export interface AiQuizSourcePage {
  pageNumber: number;
  text: string;
  imageData?: string;
}

export interface AiQuizSourceImageRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type AiQuizGeneratedQuestion = QuestionFormValues & {
  sourceImagePageNumber?: number;
  sourceImageRegion?: AiQuizSourceImageRegion;
  childQuestions?: AiQuizGeneratedQuestion[];
};

export interface GenerateAiQuizRequest {
  prompt: string;
  questionCount: number;
  difficulty: AiQuizDifficulty;
  language: AiQuizLanguage;
  questionTypes: QuestionType[];
  sourceMaterial?: string;
  sourceImages?: AiQuizSourceImage[];
  sourcePages?: AiQuizSourcePage[];
  autoExtractQuestions?: boolean;
}

export interface AiQuizGenerationResult extends Omit<QuizFormValues, 'questions'> {
  questions: AiQuizGeneratedQuestion[];
  additionalQuizzes?: AiQuizGenerationResult[];
}

export interface AiQuizRequestError {
  status: number | null;
  message: string;
}

export const aiQuizApi = {
  generate: (request: GenerateAiQuizRequest) =>
    apiPost<AiQuizGenerationResult>('/ai/quiz/generate', request),
};

export function toAiQuizRequestError(error: unknown): AiQuizRequestError {
  if (error instanceof HttpError) {
    return { status: error.status, message: error.message };
  }
  return {
    status: null,
    message: error instanceof Error ? error.message : 'AI quiz generation failed.',
  };
}
