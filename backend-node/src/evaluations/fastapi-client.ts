import { z } from 'zod';
import { config } from '../config/env.js';
import type { EvaluationQuestionContext } from './types.js';

export interface AiEvaluationRequest {
  documentUrl: string;
  format: string;
  questions: EvaluationQuestionContext[];
  requestId?: string;
}

export interface AiEvaluationOutput {
  answers: Record<string, string>;
  similarityScores: Record<string, number>;
  marks: Record<string, number>;
  totalMarks: number;
}

export interface AiEvaluationClient {
  evaluate(input: AiEvaluationRequest): Promise<AiEvaluationOutput>;
}

export class EvaluationClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'EvaluationClientError';
  }
}

const fastApiResponseSchema = z.object({
  answers: z.record(z.string(), z.string()),
  similarity_scores: z.record(z.string(), z.number().finite().min(0).max(1)),
  marks: z.record(z.string(), z.number().finite().min(0)),
  total_marks: z.number().finite().min(0),
});

export interface FastApiClientOptions {
  baseUrl?: string;
  internalSecret?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

export class FastApiEvaluationClient implements AiEvaluationClient {
  private readonly baseUrl: string | undefined;
  private readonly internalSecret: string | undefined;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;

  constructor(options: FastApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? config.fastapiInternalUrl;
    this.internalSecret = options.internalSecret ?? config.internalServiceSecret;
    this.timeoutMs = options.timeoutMs ?? config.evaluationRequestTimeoutMs;
    this.maxRetries = options.maxRetries ?? config.evaluationMaxRetries;
    this.retryDelayMs = options.retryDelayMs ?? 150;
  }

  async evaluate(input: AiEvaluationRequest): Promise<AiEvaluationOutput> {
    if (!this.baseUrl || !this.internalSecret) {
      throw new EvaluationClientError(
        'EVALUATION_SERVICE_UNCONFIGURED',
        'AI evaluation service is not configured',
        false,
      );
    }

    const endpoint = `${this.baseUrl.replace(/\/+$/, '')}/api/internal/evaluate`;
    let lastError: EvaluationClientError | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        return await this.sendOnce(endpoint, this.internalSecret, input);
      } catch (error) {
        const classified = error instanceof EvaluationClientError
          ? error
          : new EvaluationClientError('EVALUATION_UPSTREAM_ERROR', 'AI evaluation request failed', true);
        lastError = classified;
        if (!classified.retryable || attempt >= this.maxRetries) {
          throw classified;
        }
        if (this.retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * (attempt + 1)));
        }
      }
    }

    throw lastError ?? new EvaluationClientError('EVALUATION_UPSTREAM_ERROR', 'AI evaluation request failed', false);
  }

  private async sendOnce(
    endpoint: string,
    internalSecret: string,
    input: AiEvaluationRequest,
  ): Promise<AiEvaluationOutput> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Service-Secret': internalSecret,
          ...(input.requestId ? { 'X-Request-ID': input.requestId } : {}),
        },
        body: JSON.stringify({
          document_url: input.documentUrl,
          format: input.format,
          questions: input.questions.map((q) => ({
            id: q.id,
            order: q.order,
            text: q.text,
            marks: q.marks,
            expected_answer: q.expectedAnswer,
          })),
        }),
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new EvaluationClientError('EVALUATION_TIMEOUT', 'AI evaluation service timed out', true);
      }
      throw new EvaluationClientError('EVALUATION_UNREACHABLE', 'Unable to reach AI evaluation service', true);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      throw new EvaluationClientError(
        retryable ? 'EVALUATION_UPSTREAM_FAILED' : 'EVALUATION_REJECTED',
        retryable ? 'AI evaluation service returned a temporary error' : 'AI evaluation request was rejected',
        retryable,
      );
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch {
      throw new EvaluationClientError('INVALID_AI_RESPONSE', 'AI evaluation service returned invalid JSON', false);
    }

    const parsed = fastApiResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new EvaluationClientError('INVALID_AI_RESPONSE', 'AI evaluation service returned an invalid payload', false);
    }

    return {
      answers: parsed.data.answers,
      similarityScores: parsed.data.similarity_scores,
      marks: parsed.data.marks,
      totalMarks: parsed.data.total_marks,
    };
  }
}
