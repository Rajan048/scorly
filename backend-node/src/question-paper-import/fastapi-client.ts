import { z } from 'zod';
import { config } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { AppError } from '../middleware/app-error.js';

export interface ExtractedQuestion {
  text: string;
  marks: number;
  expectedAnswer: string | null;
  order: number;
}

export interface QuestionPaperExtractionOutput {
  questions: ExtractedQuestion[];
  rawQuestionCount: number;
}

export interface QuestionPaperExtractionClient {
  extract(input: { file: Buffer; includeReferenceAnswers: boolean }): Promise<QuestionPaperExtractionOutput>;
}

const extractedQuestionSchema = z.object({
  text: z.string().min(1).max(20000),
  marks: z.number().finite(),
  expected_answer: z.string().max(20000).nullable().optional(),
  order: z.number().int().min(1).max(200),
});

const extractionResponseSchema = z.object({
  questions: z.array(extractedQuestionSchema).min(1).max(200),
  raw_question_count: z.number().int().min(0).max(1000),
}).strict();

export interface FastApiQuestionExtractionOptions {
  baseUrl?: string;
  internalSecret?: string;
  timeoutMs?: number;
}

export class FastApiQuestionExtractionClient implements QuestionPaperExtractionClient {
  private readonly baseUrl: string | undefined;
  private readonly internalSecret: string | undefined;
  private readonly timeoutMs: number;

  constructor(options: FastApiQuestionExtractionOptions = {}) {
    this.baseUrl = options.baseUrl ?? config.fastapiInternalUrl;
    this.internalSecret = options.internalSecret ?? config.internalServiceSecret;
    this.timeoutMs = options.timeoutMs ?? config.evaluationRequestTimeoutMs;
  }

  async extract(input: { file: Buffer; includeReferenceAnswers: boolean }): Promise<QuestionPaperExtractionOutput> {
    if (!this.baseUrl || !this.internalSecret) {
      throw new AppError(503, 'AI_EXTRACTION_UNAVAILABLE', 'AI question extraction service is not configured');
    }

    const endpoint = `${this.baseUrl.replace(/\/+$/, '')}/api/internal/question-paper/extract`;
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Service-Secret': this.internalSecret,
        },
        body: JSON.stringify({
          file_base64: input.file.toString('base64'),
          format: 'pdf',
          include_reference_answers: input.includeReferenceAnswers,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      logger.warn({ endpoint: '/api/internal/question-paper/extract' }, 'Question-paper extraction request failed');
      throw new AppError(502, 'AI_EXTRACTION_UNAVAILABLE', 'AI question extraction service is unavailable');
    }

    if (!response.ok) {
      logger.warn(
        { endpoint: '/api/internal/question-paper/extract', statusCode: response.status },
        'Internal question-paper extraction rejected the request',
      );
      if (response.status === 413) {
        throw new AppError(413, 'FILE_TOO_LARGE', 'Question-paper PDF exceeds the maximum allowed size');
      }
      if (response.status === 401 || response.status === 503) {
        throw new AppError(503, 'AI_EXTRACTION_UNAVAILABLE', 'AI question extraction service is unavailable');
      }
      if (response.status === 400 || response.status === 422) {
        throw new AppError(422, 'EXTRACTION_FAILED', 'Could not extract valid questions from the PDF');
      }
      throw new AppError(502, 'AI_EXTRACTION_FAILED', 'AI question extraction failed');
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch {
      throw new AppError(502, 'AI_EXTRACTION_FAILED', 'AI question extraction returned invalid JSON');
    }

    const parsed = extractionResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new AppError(502, 'AI_EXTRACTION_FAILED', 'AI question extraction returned an invalid payload');
    }

    return {
      rawQuestionCount: parsed.data.raw_question_count,
      questions: parsed.data.questions.map((question) => ({
        text: question.text,
        marks: question.marks,
        expectedAnswer: question.expected_answer?.trim() || null,
        order: question.order,
      })),
    };
  }
}
