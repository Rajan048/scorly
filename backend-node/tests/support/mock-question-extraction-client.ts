import type {
  QuestionPaperExtractionClient,
  QuestionPaperExtractionOutput,
} from '../../src/question-paper-import/fastapi-client.js';

export class MockQuestionExtractionClient implements QuestionPaperExtractionClient {
  readonly calls: Array<{ file: Buffer; includeReferenceAnswers: boolean }> = [];
  readonly nextResponses: Array<QuestionPaperExtractionOutput | Error> = [];

  queueResponse(response: QuestionPaperExtractionOutput | Error): void {
    this.nextResponses.push(response);
  }

  async extract(input: { file: Buffer; includeReferenceAnswers: boolean }): Promise<QuestionPaperExtractionOutput> {
    this.calls.push(input);
    const queued = this.nextResponses.shift();
    if (queued instanceof Error) throw queued;
    if (queued) return queued;
    return {
      rawQuestionCount: 2,
      questions: [
        { text: 'Explain Newton\'s first law', marks: 10, expectedAnswer: 'Inertia', order: 1 },
        { text: 'Define momentum', marks: 10, expectedAnswer: 'Mass times velocity', order: 2 },
      ],
    };
  }
}
