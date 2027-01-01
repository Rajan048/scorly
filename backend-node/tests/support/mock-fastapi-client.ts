import { EvaluationClientError, type AiEvaluationClient, type AiEvaluationOutput, type AiEvaluationRequest } from '../../src/evaluations/fastapi-client.js';

export class MockFastApiClient implements AiEvaluationClient {
  readonly calls: AiEvaluationRequest[] = [];
  nextResponses: Array<AiEvaluationOutput | Error> = [];
  gate?: Promise<void>;

  queueResponse(response: AiEvaluationOutput | Error): void {
    this.nextResponses.push(response);
  }

  async evaluate(input: AiEvaluationRequest): Promise<AiEvaluationOutput> {
    this.calls.push(input);
    if (this.gate) await this.gate;
    const queued = this.nextResponses.shift();
    if (queued instanceof Error) {
      throw queued;
    }
    if (queued) {
      return queued;
    }

    const answers: Record<string, string> = {};
    const similarityScores: Record<string, number> = {};
    const marks: Record<string, number> = {};
    let totalMarks = 0;

    for (const q of input.questions) {
      answers[q.id] = `Mock answer for Q${q.order}`;
      similarityScores[q.id] = 0.85;
      marks[q.id] = q.marks;
      totalMarks += q.marks;
    }

    return {
      answers,
      similarityScores,
      marks,
      totalMarks,
    };
  }

  static transientError(code = 'EVALUATION_TIMEOUT', message = 'AI evaluation service timed out'): EvaluationClientError {
    return new EvaluationClientError(code, message, true);
  }

  static fatalError(code = 'INVALID_AI_RESPONSE', message = 'AI evaluation service returned an invalid payload'): EvaluationClientError {
    return new EvaluationClientError(code, message, false);
  }
}
