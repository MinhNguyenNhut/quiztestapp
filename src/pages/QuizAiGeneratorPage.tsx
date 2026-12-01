import { useMemo, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';
import { z } from 'zod/v4';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  FormControl,
  FormControlLabel,
  FormGroup,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tab,
  Tabs,
  Typography,
} from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import { v4 as uuidv4 } from 'uuid';
import type { QuestionFormValues, QuestionType, QuizFormValues } from '../types';
import { formValuesToQuiz, quizToFormValues } from '../utils/quizMappers';
import {
  formatMathExpression,
  normalizeMathNotation,
} from '../components/common/RichTextEditor/mathFormat.ts';
import { useAppDispatch, useAppSelector } from '../features/store';
import {
  DocumentTextError,
  cropPdfPageRegions,
  extractDocumentMaterial,
  renderPdfSourcePages,
  type PdfImageCropRequest,
  type PdfSourcePage,
} from '../utils/documentText';
import {
  clearGeneratedQuiz,
  generateAiQuiz,
  removeGeneratedQuestion,
  setGeneratedQuiz,
} from '../features/aiQuiz/aiQuizSlice';
import {
  aiQuizApi,
  toAiQuizRequestError,
  type AiQuizGenerationResult,
  type AiQuizGeneratedQuestion,
  type GenerateAiQuizRequest,
} from '../api/aiQuizApi';
import { getQuestionTypeLabel } from '../types/quiz';

type GenerationMode = 'prompt' | 'pdf';

const QUESTION_TYPES = [
  'single_choice',
  'multiple_choice',
  'true_false',
  'fill_in_blank',
  'matching',
  'reading_comprehension',
  'short_answer',
  'essay',
] as const satisfies readonly QuestionType[];
const MAX_SOURCE_LENGTH = 12000;
const MAX_EMBEDDED_PDF_IMAGE_DATA_LENGTH = 6 * 1024 * 1024;

export default function QuizAiGeneratorPage() {
  const { t, i18n } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const generated = useAppSelector((state) => state.aiQuiz.generated);
  const generatedQuizzes = useMemo(
    () => generated ? [generated, ...(generated.additionalQuizzes ?? [])] : [],
    [generated],
  );
  const isGenerating = useAppSelector((state) => state.aiQuiz.isGenerating);
  const generationError = useAppSelector((state) => state.aiQuiz.error);
  const [generationMode, setGenerationMode] = useState<GenerationMode>('prompt');
  const [sourcePdfFile, setSourcePdfFile] = useState<File | null>(null);
  const [sourcePdfPages, setSourcePdfPages] = useState<
    Array<Pick<PdfSourcePage, 'pageNumber' | 'text'>>
  >([]);
  const [isReadingSource, setIsReadingSource] = useState(false);
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number } | null>(null);
  const [pdfGenerationError, setPdfGenerationError] = useState<{
    status: number | null;
    message: string;
  } | null>(null);
  const [pdfLanguage, setPdfLanguage] = useState<'vi' | 'en'>(
    i18n.language.toLowerCase().startsWith('en') ? 'en' : 'vi',
  );

  const formSchema = useMemo(
    () =>
      z.object({
        prompt: z.string()
          .max(2000, t('aiQuiz.promptTooLong'))
          .refine((value) => Boolean(value.trim()), t('aiQuiz.requiredPrompt')),
        questionCount: z.number().int()
          .min(1, t('aiQuiz.questionCountRange'))
          .max(50, t('aiQuiz.questionCountRange')),
        difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']),
        language: z.enum(['vi', 'en']),
        questionTypes: z.array(z.enum(QUESTION_TYPES)).min(1, t('aiQuiz.selectQuestionType')),
        sourceMaterial: z.string().max(MAX_SOURCE_LENGTH, t('aiQuiz.sourceTooLong')),
      }),
    [t],
  );
  type GeneratorFormValues = z.infer<typeof formSchema>;
  const {
    control,
    setValue,
    handleSubmit,
    formState: { errors, isValid },
  } = useForm<GeneratorFormValues>({
    resolver: zodResolver(formSchema) as Resolver<GeneratorFormValues>,
    defaultValues: {
      prompt: '',
      questionCount: 10,
      difficulty: 'mixed',
      language: 'vi',
      questionTypes: [...QUESTION_TYPES],
      sourceMaterial: '',
    },
    mode: 'onChange',
  });
  const prompt = useWatch({ control, name: 'prompt' });
  const sourceMaterial = useWatch({ control, name: 'sourceMaterial' });
  const [sourceError, setSourceError] = useState<string | null>(null);

  const runPdfGeneration = async () => {
    if (!sourcePdfFile) return;
    dispatch(clearGeneratedQuiz());
    setPdfGenerationError(null);
    setIsExtractingPdf(true);
    setPdfProgress(null);

    try {
      const sourcePages = await renderPdfSourcePages(
        sourcePdfFile,
        sourcePdfPages,
        (current, total) => setPdfProgress({ current, total }),
      );
      setPdfProgress(null);
      const result = await aiQuizApi.generate({
        prompt: 'Extract all questions from the uploaded PDF.',
        questionCount: 1,
        difficulty: 'mixed',
        language: pdfLanguage,
        questionTypes: [...QUESTION_TYPES],
        autoExtractQuestions: true,
        sourcePages,
      });

      if (result.questions.length === 0) {
        throw new Error(t('aiQuiz.noPdfQuestions'));
      }
      const resultQuizzes = [result, ...(result.additionalQuizzes ?? [])];
      const cropRequests: PdfImageCropRequest[] = [];
      resultQuizzes.forEach((quiz, quizIndex) =>
        quiz.questions.forEach((question, questionIndex) =>
          collectPdfImageRequests(
            question,
            `${quizIndex}.${questionIndex}`,
            cropRequests,
          ),
        ),
      );
      const crops = await cropPdfPageRegions(
        sourcePdfFile,
        cropRequests,
        (current, total) => setPdfProgress({ current, total }),
      );
      const imageBudget = { remaining: MAX_EMBEDDED_PDF_IMAGE_DATA_LENGTH, exceeded: false };
      const generatedGroups = resultQuizzes.map((quiz, quizIndex) => ({
        ...quiz,
        questions: quiz.questions.map((question, questionIndex) =>
          attachPdfImageCrops(
            question,
            `${quizIndex}.${questionIndex}`,
            crops,
            imageBudget,
          ),
        ),
      }));
      const [primaryQuiz, ...additionalQuizzes] = generatedGroups;
      dispatch(setGeneratedQuiz({
        ...primaryQuiz,
        title: primaryQuiz.title || sourcePdfFile.name.replace(/\.pdf$/i, ''),
        estimatedTime: Math.max(primaryQuiz.estimatedTime ?? 0, primaryQuiz.questions.length),
        description: imageBudget.exceeded
          ? `${primaryQuiz.description}${t('aiQuiz.somePdfImagesOmitted')}`
          : primaryQuiz.description,
        ...(imageBudget.exceeded
          ? {
              additionalQuizzes: additionalQuizzes.map((quiz) => ({
                ...quiz,
                description: `${quiz.description}${t('aiQuiz.somePdfImagesOmitted')}`,
              })),
            }
          : additionalQuizzes.length > 0
            ? { additionalQuizzes }
            : {}),
      }));
    } catch (error) {
      setPdfGenerationError(
        error instanceof DocumentTextError
          ? { status: null, message: t(`aiQuiz.${error.code}`) }
          : toAiQuizRequestError(error),
      );
    } finally {
      setIsExtractingPdf(false);
      setPdfProgress(null);
    }
  };

  const canGenerate =
    isValid && !isGenerating && !isExtractingPdf && !isReadingSource;
  const canGenerateFromPdf =
    Boolean(sourcePdfFile) && !isGenerating && !isExtractingPdf && !isReadingSource;
  const generate = handleSubmit(async (values) => {
    const request: GenerateAiQuizRequest = {
      ...values,
      ...(values.sourceMaterial.trim()
        ? { sourceMaterial: values.sourceMaterial.trim() }
        : {}),
    };
    void dispatch(generateAiQuiz(request));
  });

  const handleSourceFile = async (file: File | undefined) => {
    if (!file) return;
    setSourceError(null);
    const fileName = file.name.toLowerCase();
    if (!fileName.endsWith('.docx') && !fileName.endsWith('.txt')) {
      setSourceError('unsupportedAiSource');
      return;
    }
    setIsReadingSource(true);
    try {
      const material = await extractDocumentMaterial(file);
      setValue('sourceMaterial', material.text, {
        shouldDirty: true,
        shouldValidate: true,
      });
    } catch (error) {
      setSourceError(
        error instanceof DocumentTextError ? error.code : 'readFailed',
      );
    } finally {
      setIsReadingSource(false);
    }
  };

  const handlePdfFile = async (file: File | undefined) => {
    if (!file) return;
    setSourceError(null);
    setPdfGenerationError(null);
    setSourcePdfFile(null);
    setSourcePdfPages([]);
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setSourceError('unsupportedPdfSource');
      return;
    }
    setIsReadingSource(true);
    try {
      const material = await extractDocumentMaterial(file);
      setSourcePdfFile(file);
      setSourcePdfPages(material.sourcePages);
    } catch (error) {
      setSourceError(
        error instanceof DocumentTextError ? error.code : 'readFailed',
      );
    } finally {
      setIsReadingSource(false);
    }
  };

  const handleModeChange = (_event: SyntheticEvent, mode: string) => {
    if (mode !== 'prompt' && mode !== 'pdf') return;
    setGenerationMode(mode);
    setPdfGenerationError(null);
    setSourceError(null);
  };

  const handleOpenEditor = (quiz: AiQuizGenerationResult) => {
    if (!quiz.questions.length) return;
    const now = new Date().toISOString();
    const safeValues = sanitizeQuizText({
      title: quiz.title,
      description: quiz.description,
      estimatedTime: quiz.estimatedTime,
      settings: quiz.settings,
      questions: quiz.questions,
    });
    const mappedValues = quizToFormValues(
      formValuesToQuiz(safeValues, {
        id: uuidv4(),
        createdAt: now,
        updatedAt: now,
      }),
    );
    if (generatedQuizzes.length <= 1) dispatch(clearGeneratedQuiz());
    navigate('/quiz/new', { state: { aiDraft: mappedValues } });
  };

  const activeError = generationMode === 'pdf' ? pdfGenerationError : generationError;
  const displayError =
    activeError?.status === 429
      ? t('aiQuiz.rateLimit')
      : activeError
        ? activeError.message || t('aiQuiz.generationFailed')
        : null;
  const isBusy = isGenerating || isExtractingPdf || isReadingSource;
  const canRetry = generationMode === 'pdf' ? canGenerateFromPdf : canGenerate;

  return (
    <Box sx={{ mx: 'auto', pb: 4 }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 3 }}>
        <AutoAwesomeIcon color="primary" sx={{ fontSize: 32 }} />
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            {t('aiQuiz.title')}
          </Typography>
          <Typography color="text.secondary">{t('aiQuiz.subtitle')}</Typography>
        </Box>
      </Stack>

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 5 }}>
          <Card variant="outlined">
            <Tabs
              value={generationMode}
              onChange={handleModeChange}
              variant="fullWidth"
              aria-label={t('aiQuiz.generationMode')}
            >
              <Tab value="prompt" label={t('aiQuiz.promptMode')} />
              <Tab value="pdf" label={t('aiQuiz.pdfMode')} />
            </Tabs>
            <CardContent
              component="form"
              onSubmit={(event) => {
                if (generationMode === 'prompt') void generate(event);
                else event.preventDefault();
              }}
            >
              <Stack spacing={2.25} useFlexGap>
                {generationMode === 'prompt' ? (
                  <>
                    <Controller
                      control={control}
                      name="prompt"
                      render={({ field }) => (
                        <TextField
                          {...field}
                          label={t('aiQuiz.promptLabel')}
                          placeholder={t('aiQuiz.promptPlaceholder')}
                          multiline
                          minRows={4}
                          maxRows={8}
                          required
                          slotProps={{ htmlInput: { maxLength: 2000 } }}
                          error={Boolean(errors.prompt)}
                          helperText={
                            errors.prompt?.message ??
                            t('aiQuiz.promptCharacterCount', { count: prompt.length })
                          }
                        />
                      )}
                    />

                    <Controller
                      control={control}
                      name="questionCount"
                      render={({ field }) => (
                        <TextField
                          {...field}
                          value={Number.isNaN(field.value) ? '' : field.value}
                          onChange={(event) => {
                            const value = event.target.value;
                            field.onChange(value === '' ? Number.NaN : Number(value));
                          }}
                          label={t('aiQuiz.questionCount')}
                          type="number"
                          error={Boolean(errors.questionCount)}
                          helperText={errors.questionCount?.message ?? t('aiQuiz.questionCountRange')}
                          slotProps={{ htmlInput: { min: 1, max: 50, step: 1 } }}
                        />
                      )}
                    />

                    <Controller
                      control={control}
                      name="difficulty"
                      render={({ field }) => (
                        <FormControl fullWidth>
                          <InputLabel id="ai-quiz-difficulty-label">{t('aiQuiz.difficulty')}</InputLabel>
                          <Select {...field} labelId="ai-quiz-difficulty-label" label={t('aiQuiz.difficulty')}>
                            {(['easy', 'medium', 'hard', 'mixed'] as const).map((level) => (
                              <MenuItem key={level} value={level}>{t(`aiQuiz.${level}`)}</MenuItem>
                            ))}
                          </Select>
                        </FormControl>
                      )}
                    />

                    <Controller
                      control={control}
                      name="language"
                      render={({ field }) => (
                        <FormControl fullWidth>
                          <InputLabel id="ai-quiz-language-label">{t('aiQuiz.language')}</InputLabel>
                          <Select {...field} labelId="ai-quiz-language-label" label={t('aiQuiz.language')}>
                            <MenuItem value="en">{t('aiQuiz.english')}</MenuItem>
                            <MenuItem value="vi">{t('aiQuiz.vietnamese')}</MenuItem>
                          </Select>
                        </FormControl>
                      )}
                    />

                    <Box>
                      <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }}>
                        {t('aiQuiz.questionTypes')}
                      </Typography>
                      <Controller
                        control={control}
                        name="questionTypes"
                        render={({ field }) => (
                          <FormGroup>
                            {QUESTION_TYPES.map((type) => (
                              <FormControlLabel
                                key={type}
                                control={
                                  <Checkbox
                                    checked={field.value.includes(type)}
                                    onChange={(_, checked) => {
                                      const updated = checked
                                        ? [...field.value, type]
                                        : field.value.filter((selected) => selected !== type);
                                      field.onChange(updated);
                                    }}
                                  />
                                }
                                label={getQuestionTypeLabel(type, t)}
                              />
                            ))}
                          </FormGroup>
                        )}
                      />
                      {errors.questionTypes?.message && (
                        <FormHelperMessage>{errors.questionTypes.message}</FormHelperMessage>
                      )}
                    </Box>

                    <Box>
                      <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                        {t('aiQuiz.sourceMaterial')}
                      </Typography>
                      <Controller
                        control={control}
                        name="sourceMaterial"
                        render={({ field }) => (
                          <TextField
                            {...field}
                            onChange={(event) => {
                              field.onChange(event);
                              setSourceError(null);
                            }}
                            placeholder={t('aiQuiz.sourcePlaceholder')}
                            multiline
                            minRows={3}
                            fullWidth
                            error={Boolean(errors.sourceMaterial) || Boolean(sourceError)}
                            helperText={
                              sourceError
                                ? t(`aiQuiz.${sourceError}`)
                                : errors.sourceMaterial?.message ??
                                  t('aiQuiz.sourceCharacterCount', { count: sourceMaterial.length })
                            }
                            slotProps={{ htmlInput: { maxLength: MAX_SOURCE_LENGTH } }}
                          />
                        )}
                      />
                      <Button
                        component="label"
                        size="small"
                        startIcon={<DescriptionOutlinedIcon />}
                        sx={{ mt: 1 }}
                        disabled={isReadingSource}
                      >
                        {t('aiQuiz.uploadSourceFile')}
                        <input
                          hidden
                          type="file"
                          accept=".txt,.docx,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                          onChange={(event) => {
                            void handleSourceFile(event.currentTarget.files?.[0]);
                            event.currentTarget.value = '';
                          }}
                        />
                      </Button>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        {t('aiQuiz.aiSourceFileFormats')}
                      </Typography>
                      {isReadingSource && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {t('aiQuiz.readingSource')}
                        </Typography>
                      )}
                    </Box>

                    <Button
                      type="submit"
                      variant="contained"
                      size="large"
                      startIcon={isBusy ? <CircularProgress size={18} color="inherit" /> : <AutoAwesomeIcon />}
                      disabled={!canGenerate}
                    >
                      {isBusy ? t('aiQuiz.generating') : generated ? t('aiQuiz.regenerate') : t('aiQuiz.generate')}
                    </Button>
                  </>
                ) : (
                  <>
                    <Typography color="text.secondary">
                      {t('aiQuiz.pdfModeDescription')}
                    </Typography>
                    <FormControl fullWidth>
                      <InputLabel id="pdf-quiz-language-label">{t('aiQuiz.language')}</InputLabel>
                      <Select
                        value={pdfLanguage}
                        onChange={(event) => {
                          const language = event.target.value;
                          if (language === 'vi' || language === 'en') {
                            setPdfLanguage(language);
                          }
                        }}
                        labelId="pdf-quiz-language-label"
                        label={t('aiQuiz.language')}
                      >
                        <MenuItem value="en">{t('aiQuiz.english')}</MenuItem>
                        <MenuItem value="vi">{t('aiQuiz.vietnamese')}</MenuItem>
                      </Select>
                    </FormControl>
                    <Button
                      component="label"
                      variant="outlined"
                      size="large"
                      startIcon={<DescriptionOutlinedIcon />}
                      disabled={isReadingSource || isExtractingPdf}
                    >
                      {sourcePdfFile ? t('aiQuiz.replacePdf') : t('aiQuiz.uploadPdf')}
                      <input
                        hidden
                        type="file"
                        accept=".pdf,application/pdf"
                        onChange={(event) => {
                          void handlePdfFile(event.currentTarget.files?.[0]);
                          event.currentTarget.value = '';
                        }}
                      />
                    </Button>
                    {sourcePdfFile && (
                      <Alert severity="success">
                        {t('aiQuiz.pdfPageCount', { count: sourcePdfPages.length })}
                      </Alert>
                    )}
                    {sourceError && (
                      <Alert severity="error">{t(`aiQuiz.${sourceError}`)}</Alert>
                    )}
                    <Typography variant="caption" color="text.secondary">
                      {t('aiQuiz.pdfFileFormats')}
                    </Typography>
                    <Button
                      type="button"
                      variant="contained"
                      size="large"
                      startIcon={isBusy ? <CircularProgress size={18} color="inherit" /> : <AutoAwesomeIcon />}
                      disabled={!canGenerateFromPdf}
                      onClick={() => void runPdfGeneration()}
                    >
                      {isBusy ? t('aiQuiz.extractingPdf') : t('aiQuiz.createFromPdf')}
                    </Button>
                  </>
                )}
              </Stack>
            </CardContent>
          </Card>
        </Grid>

        <Grid size={{ xs: 12, md: 7 }}>
          {displayError && (
            <Alert
              severity="error"
              action={
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => {
                    if (generationMode === 'pdf') void runPdfGeneration();
                    else void generate();
                  }}
                  disabled={!canRetry}
                >
                  {t('aiQuiz.retry')}
                </Button>
              }
              sx={{ mb: 2 }}
            >
              {displayError}
            </Alert>
          )}

          {isBusy ? (
            <Card variant="outlined">
              <CardContent sx={{ minHeight: 240, display: 'grid', placeItems: 'center' }}>
                <Stack spacing={2} sx={{ alignItems: 'center' }}>
                  <CircularProgress />
                  <Typography color="text.secondary">
                    {generationMode === 'pdf' && pdfProgress
                      ? t('aiQuiz.pdfProgress', pdfProgress)
                      : generationMode === 'pdf'
                        ? t('aiQuiz.pdfAiProgress')
                        : t('aiQuiz.generating')}
                  </Typography>
                </Stack>
              </CardContent>
            </Card>
          ) : generated ? (
            <Stack spacing={2}>
              {generatedQuizzes.length > 1 && (
                <Alert severity="info">
                  {t('aiQuiz.separateExamsFound', { count: generatedQuizzes.length })}
                </Alert>
              )}
              {generatedQuizzes.map((quiz, quizIndex) => (
                <Card variant="outlined" key={`${quiz.title}-${quizIndex}`}>
                  <CardContent>
                    <Stack
                      direction={{ xs: 'column', sm: 'row' }}
                      spacing={1.5}
                      sx={{ alignItems: { xs: 'stretch', sm: 'center' }, mb: 2 }}
                    >
                      <Box sx={{ flex: 1 }}>
                        {generatedQuizzes.length > 1 && (
                          <Typography variant="overline" color="text.secondary">
                            {t('aiQuiz.examGroup', { number: quizIndex + 1 })}
                          </Typography>
                        )}
                        <Typography variant="h6" sx={{ fontWeight: 700 }}>
                          {quiz.title}
                        </Typography>
                        {quiz.description && (
                          <Typography variant="body2" color="text.secondary">
                            {quiz.description}
                          </Typography>
                        )}
                        <Typography variant="body2" color="text.secondary">
                          {t('aiQuiz.previewDescription')}
                        </Typography>
                      </Box>
                      <Chip label={t('quizList.questions', { count: quiz.questions.length })} />
                    </Stack>
                    <Stack spacing={1.5}>
                      {quiz.questions.map((question, index) => (
                        <QuestionPreview
                          key={question.id ?? `${question.type}-${index}`}
                          question={question}
                          index={index}
                          onRemove={() =>
                            dispatch(removeGeneratedQuestion({
                              quizIndex,
                              questionIndex: index,
                            }))
                          }
                        />
                      ))}
                      {quiz.questions.length === 0 && (
                        <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                          {t('aiQuiz.noQuestions')}
                        </Typography>
                      )}
                    </Stack>
                    <Stack
                      direction={{ xs: 'column-reverse', sm: 'row' }}
                      spacing={1.5}
                      sx={{ justifyContent: 'flex-end', mt: 2.5 }}
                    >
                      {quizIndex === 0 && (
                        <Button
                          variant="outlined"
                          startIcon={<AutoAwesomeIcon />}
                          onClick={() => {
                            if (generationMode === 'pdf') void runPdfGeneration();
                            else void generate();
                          }}
                          disabled={!canRetry}
                        >
                          {t('aiQuiz.regenerate')}
                        </Button>
                      )}
                      <Button
                        variant="contained"
                        onClick={() => handleOpenEditor(quiz)}
                        disabled={quiz.questions.length === 0}
                      >
                        {t('aiQuiz.openInEditor')}
                      </Button>
                    </Stack>
                  </CardContent>
                </Card>
              ))}
            </Stack>
          ) : (
            <Card variant="outlined" sx={{ height: '100%', minHeight: 240 }}>
              <CardContent sx={{ height: '100%', display: 'grid', placeItems: 'center', textAlign: 'center' }}>
                <Typography color="text.secondary">{t('aiQuiz.previewDescription')}</Typography>
              </CardContent>
            </Card>
          )}
        </Grid>
      </Grid>
    </Box>
  );
}

function FormHelperMessage({ children }: { children: string }) {
  return <Typography variant="caption" color="error.main">{children}</Typography>;
}

function collectPdfImageRequests(
  question: AiQuizGeneratedQuestion,
  key: string,
  requests: PdfImageCropRequest[],
): void {
  if (question.sourceImagePageNumber && question.sourceImageRegion) {
    requests.push({
      key,
      pageNumber: question.sourceImagePageNumber,
      region: question.sourceImageRegion,
      relatedText: [
        question.title,
        question.description,
        question.content.text,
        question.explanation?.text,
        question.expectedAnswer,
        question.passage?.text,
        question.rubric?.text,
        question.scoringGuide,
        ...question.options.map(({ text }) => text),
        ...(question.blanks ?? []).map(({ correctAnswer }) => correctAnswer ?? ''),
        ...(question.matchingPairs ?? []).flatMap(({ left, right }) => [left, right]),
      ].filter((text): text is string => Boolean(text?.trim())),
    });
  }
  question.childQuestions?.forEach((child, index) =>
    collectPdfImageRequests(child, `${key}.${index}`, requests),
  );
}

function attachPdfImageCrops(
  question: AiQuizGeneratedQuestion,
  key: string,
  crops: Map<string, string>,
  budget: { remaining: number; exceeded: boolean },
): QuestionFormValues {
  const {
    sourceImagePageNumber,
    sourceImageRegion,
    childQuestions,
    ...questionValues
  } = question;
  const imageData =
    sourceImagePageNumber && sourceImageRegion ? crops.get(key) : undefined;
  let content = question.content;
  if (imageData) {
    if (imageData.length <= budget.remaining) {
      budget.remaining -= imageData.length;
      content = {
        ...question.content,
        html: `${question.content.html}<p><img src="${imageData}" alt="Diagram from PDF page ${sourceImagePageNumber}" style="max-width:100%;height:auto;"></p>`,
      };
    } else {
      budget.exceeded = true;
    }
  }

  return {
    ...questionValues,
    content,
    ...(childQuestions
      ? {
          childQuestions: childQuestions.map((child, index) =>
            attachPdfImageCrops(child, `${key}.${index}`, crops, budget),
          ),
        }
      : {}),
  };
}

function QuestionPreview({
  question,
  index,
  onRemove,
}: {
  question: QuestionFormValues;
  index: number;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Card variant="outlined">
      <CardContent>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                {t('aiQuiz.questionNumber', { number: index + 1 })}
              </Typography>
              <Chip size="small" label={getQuestionTypeLabel(question.type, t)} />
            </Stack>
            <Typography
              sx={{ fontWeight: 600, mb: 0.5 }}
              dangerouslySetInnerHTML={{ __html: formatMathExpression(question.title) }}
            />
            <Typography
              component="div"
              variant="body2"
              sx={{ whiteSpace: 'pre-wrap' }}
              dangerouslySetInnerHTML={{
                __html: question.content.html?.includes('blank-placeholder') ||
                  /<img\b/i.test(question.content.html ?? '')
                  ? question.content.html
                  : formatMathExpression(question.content.text),
              }}
            />
            {question.options.length > 0 && (
              <Box sx={{ mt: 1 }}>
                <Typography variant="caption" sx={{ fontWeight: 700 }}>
                  {t('aiQuiz.options')}
                </Typography>
                <Stack spacing={0.5} sx={{ mt: 0.5 }}>
                  {question.options.map((option, optionIndex) => (
                    <Stack
                      key={option.id ?? `${option.text}-${optionIndex}`}
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: 'center' }}
                    >
                      <Typography
                        variant="body2"
                        sx={{ flex: 1 }}
                        dangerouslySetInnerHTML={{ __html: formatMathExpression(option.text) }}
                      />
                      {option.isCorrect && (
                        <Chip size="small" color="success" label={t('aiQuiz.correctAnswer')} />
                      )}
                    </Stack>
                  ))}
                </Stack>
              </Box>
            )}
            {question.blanks && question.blanks.length > 0 && (
              <PreviewDetails
                title={t('aiQuiz.blanks')}
                lines={question.blanks.map((blank) => `${blank.label}: ${blank.correctAnswer ?? ''}`)}
              />
            )}
            {question.matchingPairs && question.matchingPairs.length > 0 && (
              <PreviewDetails
                title={t('aiQuiz.matchingPairs')}
                lines={question.matchingPairs.map((pair) => `${pair.left} ↔ ${pair.right}`)}
              />
            )}
            {question.passage?.text && (
              <PreviewDetails title={t('aiQuiz.passage')} lines={[question.passage.text]} />
            )}
            {question.childQuestions && question.childQuestions.length > 0 && (
              <Box sx={{ mt: 1 }}>
                <Typography variant="caption" sx={{ fontWeight: 700 }}>
                  {t('aiQuiz.childQuestions')}
                </Typography>
                {question.childQuestions.map((child, childIndex) => (
                  <Box key={child.id ?? `${child.type}-${childIndex}`} sx={{ mt: 0.5 }}>
                    <Typography
                      variant="body2"
                      sx={{ fontWeight: 600 }}
                      dangerouslySetInnerHTML={{
                        __html: `${childIndex + 1}. ${formatMathExpression(child.title)}`,
                      }}
                    />
                    <Typography
                      variant="body2"
                      dangerouslySetInnerHTML={{
                        __html: formatMathExpression(child.content.text),
                      }}
                    />
                    {child.options.map((option, optionIndex) => (
                      <Typography
                        key={option.id ?? `${option.text}-${optionIndex}`}
                        variant="body2"
                        dangerouslySetInnerHTML={{
                          __html: `${formatMathExpression(option.text)}${option.isCorrect ? ` — ${t('aiQuiz.correctAnswer')}` : ''}`,
                        }}
                      />
                    ))}
                    {child.expectedAnswer && (
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        dangerouslySetInnerHTML={{
                          __html: `${t('aiQuiz.expectedAnswer')}: ${formatMathExpression(child.expectedAnswer)}`,
                        }}
                      />
                    )}
                  </Box>
                ))}
              </Box>
            )}
            {question.expectedAnswer && (
              <PreviewDetails
                title={t('aiQuiz.expectedAnswer')}
                lines={[question.expectedAnswer]}
              />
            )}
            {(question.scoringGuide || question.rubric?.text) && (
              <PreviewDetails
                title={t('aiQuiz.scoringGuide')}
                lines={[question.scoringGuide || question.rubric?.text || '']}
              />
            )}
            {question.explanation?.text && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                <Box component="span" sx={{ fontWeight: 600 }}>
                  {t('aiQuiz.explanation')}:{' '}
                </Box>
                <Box
                  component="span"
                  dangerouslySetInnerHTML={{
                    __html: formatMathExpression(question.explanation.text),
                  }}
                />
              </Typography>
            )}
          </Box>
          <IconButton
            aria-label={t('aiQuiz.removeQuestion', { number: index + 1 })}
            color="error"
            onClick={onRemove}
            size="small"
          >
            <DeleteOutlinedIcon />
          </IconButton>
        </Stack>
      </CardContent>
    </Card>
  );
}

function PreviewDetails({ title, lines }: { title: string; lines: string[] }) {
  return (
    <Box sx={{ mt: 1 }}>
      <Typography variant="caption" sx={{ fontWeight: 700 }}>{title}</Typography>
      {lines.map((line, index) => (
        <Typography
          key={`${index}-${line}`}
          variant="body2"
          sx={{ whiteSpace: 'pre-wrap' }}
          dangerouslySetInnerHTML={{ __html: formatMathExpression(line) }}
        />
      ))}
    </Box>
  );
}

function sanitizeQuizText(values: QuizFormValues): QuizFormValues {
  return {
    ...values,
    questions: values.questions.map(sanitizeQuestionText),
  };
}

function sanitizeQuestionText(question: QuestionFormValues): QuestionFormValues {
  const safeRichText = (content: QuestionFormValues['content'] | undefined) => {
    if (!content) return undefined;
    const text = normalizeMathNotation(content.text);
    const imageMarkup = extractPdfImageMarkup(content.html);
    return {
      ...content,
      text,
      html: `${formatMathExpression(text)}${imageMarkup}`,
    };
  };
  const content = safeRichText(question.content) ?? { html: '', text: '' };
  if (question.type === 'fill_in_blank' && question.blanks?.length) {
    let blankIndex = 0;
    const imageMarkup = extractPdfImageMarkup(content.html);
    const formattedWithBlanks = formatMathExpression(content.text).replace(
      /\[BLANK_\d+\]/g,
      () => {
        blankIndex += 1;
        const blank = question.blanks?.[blankIndex - 1];
        if (!blank) return '';
        return `<span contenteditable="false" class="blank-placeholder" data-blank-id="${escapeHtml(blank.id)}">[BLANK_${blankIndex}]</span>`;
      },
    );
    content.html = `${formattedWithBlanks}${imageMarkup}`;
    content.blanks = question.blanks;
  }
  return {
    ...question,
    title: normalizeMathNotation(question.title),
    description: question.description
      ? normalizeMathNotation(question.description)
      : undefined,
    content,
    options: question.options.map((option) => ({
      ...option,
      text: normalizeMathNotation(option.text),
    })),
    blanks: question.blanks?.map((blank) => ({
      ...blank,
      label: normalizeMathNotation(blank.label),
      correctAnswer: blank.correctAnswer
        ? normalizeMathNotation(blank.correctAnswer)
        : undefined,
    })),
    matchingPairs: question.matchingPairs?.map((pair) => ({
      ...pair,
      left: normalizeMathNotation(pair.left),
      right: normalizeMathNotation(pair.right),
    })),
    explanation: safeRichText(question.explanation),
    passage: safeRichText(question.passage),
    rubric: safeRichText(question.rubric),
    expectedAnswer: question.expectedAnswer
      ? normalizeMathNotation(question.expectedAnswer)
      : undefined,
    scoringGuide: question.scoringGuide
      ? normalizeMathNotation(question.scoringGuide)
      : undefined,
    childQuestions: question.childQuestions?.map(sanitizeQuestionText),
  };
}

function extractPdfImageMarkup(html: string): string {
  if (!html.includes('<img')) return '';

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const images = Array.from(parsed.querySelectorAll('img')).flatMap((image) => {
    const src = image.getAttribute('src') ?? '';
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(src)) return [];
    const alt = escapeHtml(image.getAttribute('alt') ?? '');
    return [`<p><img src="${src}" alt="${alt}" style="max-width:100%;height:auto;"></p>`];
  });
  return images.join('');
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character] ?? character;
  });
}
