import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { AuthService } from '../auth/auth-service.js';
import { requireAuth, requireRole } from '../auth/auth-middleware.js';
import { sendSuccess } from '../lib/api-response.js';
import { validateRequest } from '../middleware/validate-request.js';
import {
  examCreateSchema,
  examIdParamsSchema,
  examUpdateSchema,
  paperIdParamsSchema,
  questionCreateSchema,
  questionIdParamsSchema,
  questionPaperCreateSchema,
  questionPaperUpdateSchema,
  questionUpdateSchema,
  subjectCreateSchema,
  subjectIdParamsSchema,
  subjectUpdateSchema,
  type ExamCreateInput,
  type ExamUpdateInput,
  type QuestionCreateInput,
  type QuestionPaperCreateInput,
  type QuestionPaperUpdateInput,
  type QuestionUpdateInput,
  type SubjectCreateInput,
  type SubjectUpdateInput,
} from './schemas.js';
import type { AcademicService } from './service.js';

export function createAcademicRouter(authService: AuthService, academicService: AcademicService): Router {
  const router = Router();
  const authenticate = requireAuth(authService);
  const academicRoles = requireRole('institution_admin', 'teacher');
  const adminOnly = requireRole('institution_admin');

  const subjectParams = validateRequest({ params: subjectIdParamsSchema });
  const examParams = validateRequest({ params: examIdParamsSchema });
  const paperParams = validateRequest({ params: paperIdParamsSchema });
  const questionParams = validateRequest({
    params: paperIdParamsSchema.merge(questionIdParamsSchema),
  });

  const getParam = (res: Parameters<RequestHandler>[1], key: string): string =>
    (res.locals.validated?.params as Record<string, string>)[key]!;
  const getBody = <T>(res: Parameters<RequestHandler>[1]): T =>
    res.locals.validated?.body as T;

  router.use(authenticate, academicRoles);

  // ── Subjects ────────────────────────────────────────────────────────────────
  router.get('/subjects', async (_req, res) => {
    const subjects = await academicService.listSubjects(res.locals.authPrincipal!);
    sendSuccess(res, { subjects });
  });

  router.get('/subjects/:subjectId', subjectParams, async (_req, res) => {
    const subject = await academicService.getSubject(res.locals.authPrincipal!, getParam(res, 'subjectId'));
    sendSuccess(res, { subject });
  });

  router.post(
    '/subjects',
    adminOnly,
    validateRequest({ body: subjectCreateSchema }),
    async (_req, res) => {
      const subject = await academicService.createSubject(
        res.locals.authPrincipal!,
        getBody<SubjectCreateInput>(res),
      );
      sendSuccess(res, { subject }, 201);
    },
  );

  router.patch(
    '/subjects/:subjectId',
    adminOnly,
    validateRequest({ params: subjectIdParamsSchema, body: subjectUpdateSchema }),
    async (_req, res) => {
      const subject = await academicService.updateSubject(
        res.locals.authPrincipal!,
        getParam(res, 'subjectId'),
        getBody<SubjectUpdateInput>(res),
      );
      sendSuccess(res, { subject });
    },
  );

  router.delete('/subjects/:subjectId', adminOnly, subjectParams, async (_req, res) => {
    const result = await academicService.deleteSubject(res.locals.authPrincipal!, getParam(res, 'subjectId'));
    sendSuccess(res, result);
  });

  // ── Exams ───────────────────────────────────────────────────────────────────
  router.get('/exams', async (_req, res) => {
    const exams = await academicService.listExams(res.locals.authPrincipal!);
    sendSuccess(res, { exams });
  });

  router.get('/exams/:examId', examParams, async (_req, res) => {
    const exam = await academicService.getExam(res.locals.authPrincipal!, getParam(res, 'examId'));
    sendSuccess(res, { exam });
  });

  router.post(
    '/exams',
    validateRequest({ body: examCreateSchema }),
    async (_req, res) => {
      const exam = await academicService.createExam(
        res.locals.authPrincipal!,
        getBody<ExamCreateInput>(res),
      );
      sendSuccess(res, { exam }, 201);
    },
  );

  router.patch(
    '/exams/:examId',
    validateRequest({ params: examIdParamsSchema, body: examUpdateSchema }),
    async (_req, res) => {
      const exam = await academicService.updateExam(
        res.locals.authPrincipal!,
        getParam(res, 'examId'),
        getBody<ExamUpdateInput>(res),
      );
      sendSuccess(res, { exam });
    },
  );

  router.delete('/exams/:examId', examParams, async (_req, res) => {
    const result = await academicService.deleteExam(res.locals.authPrincipal!, getParam(res, 'examId'));
    sendSuccess(res, result);
  });

  // ── Question Papers ─────────────────────────────────────────────────────────
  router.get('/question-papers', async (_req, res) => {
    const questionPapers = await academicService.listQuestionPapers(res.locals.authPrincipal!);
    sendSuccess(res, { questionPapers });
  });

  router.get('/question-papers/:paperId', paperParams, async (_req, res) => {
    const questionPaper = await academicService.getQuestionPaper(
      res.locals.authPrincipal!,
      getParam(res, 'paperId'),
    );
    sendSuccess(res, { questionPaper });
  });

  router.post(
    '/question-papers',
    validateRequest({ body: questionPaperCreateSchema }),
    async (_req, res) => {
      const questionPaper = await academicService.createQuestionPaper(
        res.locals.authPrincipal!,
        getBody<QuestionPaperCreateInput>(res),
      );
      sendSuccess(res, { questionPaper }, 201);
    },
  );

  router.patch(
    '/question-papers/:paperId',
    validateRequest({ params: paperIdParamsSchema, body: questionPaperUpdateSchema }),
    async (_req, res) => {
      const questionPaper = await academicService.updateQuestionPaper(
        res.locals.authPrincipal!,
        getParam(res, 'paperId'),
        getBody<QuestionPaperUpdateInput>(res),
      );
      sendSuccess(res, { questionPaper });
    },
  );

  router.delete('/question-papers/:paperId', paperParams, async (_req, res) => {
    const result = await academicService.deleteQuestionPaper(
      res.locals.authPrincipal!,
      getParam(res, 'paperId'),
    );
    sendSuccess(res, result);
  });

  // ── Questions ───────────────────────────────────────────────────────────────
  router.get('/question-papers/:paperId/questions', paperParams, async (_req, res) => {
    const questions = await academicService.listQuestions(
      res.locals.authPrincipal!,
      getParam(res, 'paperId'),
    );
    sendSuccess(res, { questions });
  });

  router.get('/question-papers/:paperId/questions/:questionId', questionParams, async (_req, res) => {
    const question = await academicService.getQuestion(
      res.locals.authPrincipal!,
      getParam(res, 'paperId'),
      getParam(res, 'questionId'),
    );
    sendSuccess(res, { question });
  });

  router.post(
    '/question-papers/:paperId/questions',
    validateRequest({ params: paperIdParamsSchema, body: questionCreateSchema }),
    async (_req, res) => {
      const question = await academicService.createQuestion(
        res.locals.authPrincipal!,
        getParam(res, 'paperId'),
        getBody<QuestionCreateInput>(res),
      );
      sendSuccess(res, { question }, 201);
    },
  );

  router.patch(
    '/question-papers/:paperId/questions/:questionId',
    validateRequest({
      params: paperIdParamsSchema.merge(questionIdParamsSchema),
      body: questionUpdateSchema,
    }),
    async (_req, res) => {
      const question = await academicService.updateQuestion(
        res.locals.authPrincipal!,
        getParam(res, 'paperId'),
        getParam(res, 'questionId'),
        getBody<QuestionUpdateInput>(res),
      );
      sendSuccess(res, { question });
    },
  );

  router.delete('/question-papers/:paperId/questions/:questionId', questionParams, async (_req, res) => {
    const result = await academicService.deleteQuestion(
      res.locals.authPrincipal!,
      getParam(res, 'paperId'),
      getParam(res, 'questionId'),
    );
    sendSuccess(res, result);
  });

  return router;
}
