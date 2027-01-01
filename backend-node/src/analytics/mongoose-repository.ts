import { Types, type PipelineStage } from 'mongoose';
import { SUBMISSION_STATUSES, type SubmissionStatus } from '../models/answer-sheet.js';
import { AnswerSheetModel } from '../models/answer-sheet.js';
import { EVALUATION_JOB_STATUSES, type EvaluationJobStatus } from '../models/evaluation-job.js';
import { EvaluationJobModel } from '../models/evaluation-job.js';
import { EvaluationResultModel } from '../models/evaluation-result.js';
import { EXAM_STATUSES, QUESTION_PAPER_STATUSES, type ExamStatus, type QuestionPaperStatus } from '../academic/types.js';
import { ExamModel } from '../models/exam.js';
import { QuestionPaperModel } from '../models/question-paper.js';
import { QuestionModel } from '../models/question.js';
import { UserModel } from '../models/user.js';
import type {
  AnswerSheetProcessingStats,
  AnalyticsFilter,
  AnalyticsRepository,
  AnalyticsScope,
  AnalyticsSummary,
  ExamStatistics,
  EvaluationStatusStats,
  MarksStats,
  PaginatedStats,
  QuestionPaperStatistics,
  StatusCounts,
  TeacherStatistics,
} from './types.js';

const oid = (value: string): Types.ObjectId => new Types.ObjectId(value);
const isValidId = (value: string): boolean => Types.ObjectId.isValid(value);
const round2 = (value: number): number => Math.round(value * 100) / 100;
const round4 = (value: number): number => Math.round(value * 10000) / 10000;
const rate = (part: number, total: number): number => (total > 0 ? round2((part / total) * 100) : 0);

interface MongoMatch {
  [key: string]: unknown;
}

interface GroupedRow {
  _id: string | Types.ObjectId | null;
  count: number;
  statuses?: string[];
  totalMarksObtained?: number;
  totalMaxMarks?: number;
  percentSum?: number;
  percentCount?: number;
  similaritySum?: number;
  similarityCount?: number;
}

interface MarksRow {
  _id: null;
  resultCount: number;
  totalMarksObtained: number;
  totalMaxMarks: number;
  percentSum: number;
  percentCount: number;
  similaritySum: number;
  similarityCount: number;
}

type AggregationModel = {
  aggregate<R = GroupedRow>(pipeline: PipelineStage[]): PromiseLike<R[]>;
};

function emptyAnswerSheetStats(): AnswerSheetProcessingStats {
  return {
    total: 0,
    pending: 0,
    succeeded: 0,
    failed: 0,
    successRate: 0,
    failureRate: 0,
    pendingRate: 0,
    byStatus: { uploaded: 0, processing: 0, processed: 0, failed: 0 },
  };
}

function emptyEvaluationStats(): EvaluationStatusStats {
  return {
    total: 0,
    pending: 0,
    processing: 0,
    succeeded: 0,
    failed: 0,
    successRate: 0,
    failureRate: 0,
    pendingRate: 0,
    byStatus: { pending: 0, processing: 0, completed: 0, failed: 0 },
  };
}

function emptyMarksStats(): MarksStats {
  return {
    resultCount: 0,
    totalMarksObtained: 0,
    totalMaxMarks: 0,
    averageMarksObtained: 0,
    averagePercentage: 0,
    averageSimilarityScore: 0,
  };
}

function toAnswerSheetStats(row: GroupedRow | undefined): AnswerSheetProcessingStats {
  const byStatus = { uploaded: 0, processing: 0, processed: 0, failed: 0 };
  if (row?.statuses) {
    for (const status of row.statuses) {
      if (status in byStatus) byStatus[status as SubmissionStatus] += 1;
    }
  }
  const total = row?.count ?? 0;
  const pending = byStatus.uploaded + byStatus.processing;
  const succeeded = byStatus.processed;
  const failed = byStatus.failed;
  return {
    total,
    pending,
    succeeded,
    failed,
    successRate: rate(succeeded, total),
    failureRate: rate(failed, total),
    pendingRate: rate(pending, total),
    byStatus,
  };
}

function toEvaluationStats(row: GroupedRow | undefined): EvaluationStatusStats {
  const byStatus = { pending: 0, processing: 0, completed: 0, failed: 0 };
  if (row?.statuses) {
    for (const status of row.statuses) {
      if (status in byStatus) byStatus[status as EvaluationJobStatus] += 1;
    }
  }
  const total = row?.count ?? 0;
  const succeeded = byStatus.completed;
  const failed = byStatus.failed;
  return {
    total,
    pending: byStatus.pending,
    processing: byStatus.processing,
    succeeded,
    failed,
    successRate: rate(succeeded, total),
    failureRate: rate(failed, total),
    pendingRate: rate(byStatus.pending + byStatus.processing, total),
    byStatus,
  };
}

function toMarksStats(row: MarksRow | undefined | null): MarksStats {
  if (!row || row.resultCount === 0) return emptyMarksStats();
  return {
    resultCount: row.resultCount,
    totalMarksObtained: round2(row.totalMarksObtained),
    totalMaxMarks: round2(row.totalMaxMarks),
    averageMarksObtained: round2(row.totalMarksObtained / row.resultCount),
    averagePercentage: row.percentCount > 0 ? round2(row.percentSum / row.percentCount) : 0,
    averageSimilarityScore: row.similarityCount > 0 ? round4(row.similaritySum / row.similarityCount) : 0,
  };
}

function createdAtMatch(filter: AnalyticsFilter): MongoMatch {
  if (!filter.from && !filter.to) return {};
  return {
    createdAt: {
      ...(filter.from ? { $gte: filter.from } : {}),
      ...(filter.to ? { $lte: filter.to } : {}),
    },
  };
}

interface SubjectRefs {
  examIds: Types.ObjectId[] | null;
  questionPaperIds: Types.ObjectId[] | null;
}

const NO_SUBJECT_REFS: SubjectRefs = { examIds: null, questionPaperIds: null };

function tenantMatch(scope: AnalyticsScope, filter: AnalyticsFilter, subjectRefs: SubjectRefs = NO_SUBJECT_REFS): MongoMatch {
  const and: MongoMatch[] = [];
  if (filter.examId) and.push({ examId: oid(filter.examId) });
  if (filter.questionPaperId) and.push({ questionPaperId: oid(filter.questionPaperId) });
  if (subjectRefs.examIds) and.push({ examId: { $in: subjectRefs.examIds } });
  if (subjectRefs.questionPaperIds) and.push({ questionPaperId: { $in: subjectRefs.questionPaperIds } });
  if (filter.teacherId) and.push({ teacherId: oid(filter.teacherId) });

  return {
    institutionId: oid(scope.institutionId),
    ...createdAtMatch(filter),
    ...(and.length > 0 ? { $and: and } : {}),
  };
}

function groupStage(statuses: readonly string[] | null, includeMarks: boolean, statusField = 'status'): Record<string, unknown> {
  const statusAccumulators: Record<string, unknown> = {};
  if (statuses) {
    statusAccumulators.statuses = { $push: `$${statusField}` };
  }
  const marksAccumulators = includeMarks ? {
    resultCount: { $sum: 1 },
    totalMarksObtained: { $sum: '$totalMarksObtained' },
    totalMaxMarks: { $sum: '$maxTotalMarks' },
    percentSum: {
      $sum: {
        $cond: [
          { $gt: ['$maxTotalMarks', 0] },
          { $multiply: [{ $divide: ['$totalMarksObtained', '$maxTotalMarks'] }, 100] },
          0,
        ],
      },
    },
    percentCount: { $sum: { $cond: [{ $gt: ['$maxTotalMarks', 0] }, 1, 0] } },
    similaritySum: {
      $sum: {
        $reduce: {
          input: { $ifNull: ['$questionResults', []] },
          initialValue: 0,
          in: { $add: ['$$value', { $ifNull: ['$$this.similarityScore', 0] }] },
        },
      },
    },
    similarityCount: { $sum: { $size: { $ifNull: ['$questionResults', []] } } },
  } : {};

  return {
    $group: {
      _id: null,
      count: { $sum: 1 },
      ...statusAccumulators,
      ...marksAccumulators,
    },
  };
}

async function aggregateOne(
  model: AggregationModel,
  match: MongoMatch,
  statuses: readonly string[] | null = null,
  includeMarks = false,
  statusField = 'status',
): Promise<GroupedRow> {
  const rows = await model.aggregate<GroupedRow>([
    { $match: match },
    groupStage(statuses, includeMarks, statusField),
  ] as unknown as PipelineStage[]);
  return rows[0] ?? { _id: null, count: 0 };
}

async function aggregateByKey(
  model: AggregationModel,
  match: MongoMatch,
  key: 'examId' | 'questionPaperId' | 'teacherId',
  statuses: readonly string[] | null,
  includeMarks = false,
  statusField = 'status',
): Promise<Map<string, GroupedRow>> {
  const stage = groupStage(statuses, includeMarks, statusField);
  const group = stage.$group as Record<string, unknown>;
  const rows = await model.aggregate<GroupedRow>([
    { $match: match },
    { $group: { ...group, _id: `$${key}` } },
  ] as unknown as PipelineStage[]);
  const result = new Map<string, GroupedRow>();
  for (const row of rows) {
    if (row._id) result.set(row._id.toString(), row);
  }
  return result;
}

function keyArrayMatch(key: 'examId' | 'questionPaperId' | 'teacherId', ids: string[]): MongoMatch {
  return { [key]: { $in: ids.map(oid) } };
}

export class MongooseAnalyticsRepository implements AnalyticsRepository {
  async getTeacherUser(
    institutionId: string,
    teacherId: string,
  ): Promise<{ id: string; name: string; email: string } | null> {
    if (!isValidId(institutionId) || !isValidId(teacherId)) return null;
    const doc = await UserModel.findOne({
      _id: oid(teacherId),
      institutionId: oid(institutionId),
      role: 'teacher',
    }).select('name email').lean();
    return doc ? { id: doc._id.toString(), name: doc.name, email: doc.email } : null;
  }

  async getSummary(scope: AnalyticsScope, filter: AnalyticsFilter): Promise<AnalyticsSummary> {
    const isTeacher = scope.role === 'teacher';
    const subjectRefs = await this.resolveSubjectRefs(scope, filter);
    const base = tenantMatch(scope, {
      ...filter,
      ...(isTeacher ? { teacherId: filter.teacherId ?? scope.actorId } : {}),
    }, subjectRefs);
    const [paperIds, examIds] = isTeacher
      ? await this.relevantPaperAndExamIds(scope, filter, subjectRefs)
      : [null, null];

    const examMatch: MongoMatch = {
      institutionId: oid(scope.institutionId),
      ...createdAtMatch(filter),
      ...(filter.examId ? { _id: oid(filter.examId) } : {}),
      ...(filter.subjectId ? { subjectId: oid(filter.subjectId) } : {}),
      ...(examIds ? { _id: { $in: examIds.map(oid) } } : {}),
    };

    const paperMatch: MongoMatch = {
      institutionId: oid(scope.institutionId),
      ...createdAtMatch(filter),
      ...(filter.examId ? { examId: oid(filter.examId) } : {}),
      ...(filter.subjectId ? { subjectId: oid(filter.subjectId) } : {}),
      ...(filter.questionPaperId ? { _id: oid(filter.questionPaperId) } : {}),
      ...(paperIds ? { _id: { $in: paperIds.map(oid) } } : {}),
    };

    const questionMatch: MongoMatch = {
      institutionId: oid(scope.institutionId),
      ...createdAtMatch(filter),
      ...(filter.questionPaperId ? { questionPaperId: oid(filter.questionPaperId) } : {}),
      ...(paperIds ? { questionPaperId: { $in: paperIds.map(oid) } } : {}),
      ...(filter.examId || filter.subjectId
        ? { questionPaperId: { $in: await this.paperIdsMatching(paperMatch) } }
        : {}),
    };

    const [examRows, paperRows, questionCount, subjectIds, sheets, jobs, results] = await Promise.all([
      aggregateOne(ExamModel, examMatch, EXAM_STATUSES),
      aggregateOne(QuestionPaperModel, paperMatch, QUESTION_PAPER_STATUSES),
      QuestionModel.countDocuments(questionMatch),
      ExamModel.distinct('subjectId', examMatch),
      aggregateOne(AnswerSheetModel, base, SUBMISSION_STATUSES, false, 'submissionStatus'),
      aggregateOne(EvaluationJobModel, base, EVALUATION_JOB_STATUSES),
      aggregateOne(EvaluationResultModel, base, null, true),
    ]);

    const examByStatus = toStatusCounts(examRows, EXAM_STATUSES);
    const paperByStatus = toStatusCounts(paperRows, QUESTION_PAPER_STATUSES);

    return {
      scope: {
        institutionId: scope.institutionId,
        teacherId: isTeacher ? (filter.teacherId ?? scope.actorId) : null,
      },
      period: { from: filter.from, to: filter.to },
      filters: {
        examId: filter.examId ?? null,
        subjectId: filter.subjectId ?? null,
        questionPaperId: filter.questionPaperId ?? null,
      },
      academic: {
        subjectCount: subjectIds.length,
        exams: examByStatus,
        questionPapers: paperByStatus,
        questionCount,
      },
      answerSheetProcessing: toAnswerSheetStats(sheets),
      evaluations: toEvaluationStats(jobs),
      marks: toMarksStats(results as unknown as MarksRow),
    };
  }

  async listExamStatistics(
    scope: AnalyticsScope,
    filter: AnalyticsFilter,
    page: number,
    pageSize: number,
  ): Promise<PaginatedStats<ExamStatistics>> {
    const isTeacher = scope.role === 'teacher';
    const subjectRefs = await this.resolveSubjectRefs(scope, filter);
    const [, examIds] = (isTeacher || filter.teacherId)
      ? await this.relevantPaperAndExamIds(scope, filter, subjectRefs)
      : [null, null];
    const examMatch: MongoMatch = {
      institutionId: oid(scope.institutionId),
      ...createdAtMatch(filter),
      ...(filter.examId ? { _id: oid(filter.examId) } : {}),
      ...(filter.subjectId ? { subjectId: oid(filter.subjectId) } : {}),
      ...(examIds ? { _id: { $in: examIds.map(oid) } } : {}),
    };

    const total = await ExamModel.countDocuments(examMatch);
    const exams = await ExamModel.find(examMatch)
      .sort({ name: 1, _id: 1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .select('name status subjectId')
      .lean();

    if (exams.length === 0) return { items: [], pagination: this.pagination(page, pageSize, total) };
    const selectedIds = exams.map((exam) => exam._id.toString());
    const common = tenantMatch(scope, filter, subjectRefs);
    const selectedExamMatch = { ...common, ...keyArrayMatch('examId', selectedIds) };
    const paperAggregateMatch: MongoMatch = {
      institutionId: oid(scope.institutionId),
      ...createdAtMatch(filter),
      ...keyArrayMatch('examId', selectedIds),
      ...(filter.questionPaperId ? { _id: oid(filter.questionPaperId) } : {}),
      ...(subjectRefs.questionPaperIds ? { _id: { $in: subjectRefs.questionPaperIds } } : {}),
    };

    const [paperRows, sheetRows, jobRows, resultRows] = await Promise.all([
      aggregateByKey(QuestionPaperModel, paperAggregateMatch, 'examId', QUESTION_PAPER_STATUSES),
      aggregateByKey(AnswerSheetModel, selectedExamMatch, 'examId', SUBMISSION_STATUSES, false, 'submissionStatus'),
      aggregateByKey(EvaluationJobModel, selectedExamMatch, 'examId', EVALUATION_JOB_STATUSES),
      aggregateByKey(EvaluationResultModel, selectedExamMatch, 'examId', null, true),
    ]);

    const paperDocs = await QuestionPaperModel.find(paperAggregateMatch)
      .select('examId questionCount').lean();
    const questionTotalByExam = new Map<string, number>();
    for (const paper of paperDocs) {
      const key = paper.examId.toString();
      questionTotalByExam.set(key, (questionTotalByExam.get(key) ?? 0) + (paper.questionCount ?? 0));
    }

    const items: ExamStatistics[] = exams.map((exam) => {
      const id = exam._id.toString();
      return {
        examId: id,
        name: exam.name,
        status: exam.status as ExamStatus,
        subjectId: exam.subjectId.toString(),
        questionPaperCount: paperRows.get(id)?.count ?? 0,
        questionCount: questionTotalByExam.get(id) ?? 0,
        answerSheetProcessing: toAnswerSheetStats(sheetRows.get(id)),
        evaluations: toEvaluationStats(jobRows.get(id)),
        marks: toMarksStats(resultRows.get(id) as unknown as MarksRow | undefined),
      };
    });

    return { items, pagination: this.pagination(page, pageSize, total) };
  }

  async listQuestionPaperStatistics(
    scope: AnalyticsScope,
    filter: AnalyticsFilter,
    page: number,
    pageSize: number,
  ): Promise<PaginatedStats<QuestionPaperStatistics>> {
    const isTeacher = scope.role === 'teacher';
    const subjectRefs = await this.resolveSubjectRefs(scope, filter);
    const [paperIds] = (isTeacher || filter.teacherId)
      ? await this.relevantPaperAndExamIds(scope, filter, subjectRefs)
      : [null, null];
    const paperMatch: MongoMatch = {
      institutionId: oid(scope.institutionId),
      ...createdAtMatch(filter),
      ...(filter.examId ? { examId: oid(filter.examId) } : {}),
      ...(filter.subjectId ? { subjectId: oid(filter.subjectId) } : {}),
      ...(filter.questionPaperId ? { _id: oid(filter.questionPaperId) } : {}),
      ...(paperIds ? { _id: { $in: paperIds.map(oid) } } : {}),
    };

    const total = await QuestionPaperModel.countDocuments(paperMatch);
    const papers = await QuestionPaperModel.find(paperMatch)
      .sort({ title: 1, _id: 1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .select('title examId subjectId status maxMarks totalQuestionMarks questionCount')
      .lean();

    if (papers.length === 0) return { items: [], pagination: this.pagination(page, pageSize, total) };
    const common = tenantMatch(scope, filter, subjectRefs);
    const selectedPaperMatch = {
      ...common,
      ...keyArrayMatch('questionPaperId', papers.map((paper) => paper._id.toString())),
    };

    const questionAggregateMatch: MongoMatch = {
      institutionId: oid(scope.institutionId),
      ...createdAtMatch(filter),
      ...keyArrayMatch('questionPaperId', papers.map((paper) => paper._id.toString())),
    };
    const [questionRows, sheetRows, jobRows, resultRows] = await Promise.all([
      aggregateByKey(QuestionModel, questionAggregateMatch, 'questionPaperId', null),
      aggregateByKey(AnswerSheetModel, selectedPaperMatch, 'questionPaperId', SUBMISSION_STATUSES, false, 'submissionStatus'),
      aggregateByKey(EvaluationJobModel, selectedPaperMatch, 'questionPaperId', EVALUATION_JOB_STATUSES),
      aggregateByKey(EvaluationResultModel, selectedPaperMatch, 'questionPaperId', null, true),
    ]);

    const items: QuestionPaperStatistics[] = papers.map((paper) => {
      const id = paper._id.toString();
      return {
        questionPaperId: id,
        title: paper.title,
        examId: paper.examId.toString(),
        subjectId: paper.subjectId.toString(),
        status: paper.status as QuestionPaperStatus,
        maxMarks: paper.maxMarks,
        totalQuestionMarks: paper.totalQuestionMarks,
        questionCount: questionRows.get(id)?.count ?? paper.questionCount,
        answerSheetProcessing: toAnswerSheetStats(sheetRows.get(id)),
        evaluations: toEvaluationStats(jobRows.get(id)),
        marks: toMarksStats(resultRows.get(id) as unknown as MarksRow | undefined),
      };
    });

    return { items, pagination: this.pagination(page, pageSize, total) };
  }

  async listTeacherStatistics(
    scope: AnalyticsScope,
    filter: AnalyticsFilter,
    page: number,
    pageSize: number,
  ): Promise<PaginatedStats<TeacherStatistics>> {
    const common = tenantMatch(scope, filter, await this.resolveSubjectRefs(scope, filter));
    const [sheetRows, jobRows, resultRows] = await Promise.all([
      aggregateByKey(AnswerSheetModel, common, 'teacherId', SUBMISSION_STATUSES, false, 'submissionStatus'),
      aggregateByKey(EvaluationJobModel, common, 'teacherId', EVALUATION_JOB_STATUSES),
      aggregateByKey(EvaluationResultModel, common, 'teacherId', null, true),
    ]);

    const teacherIds = new Set<string>([...sheetRows.keys(), ...jobRows.keys(), ...resultRows.keys()]);
    const sortedIds = [...teacherIds].sort((a, b) => {
      const marksA = (resultRows.get(a) as unknown as MarksRow | undefined)?.totalMarksObtained ?? 0;
      const marksB = (resultRows.get(b) as unknown as MarksRow | undefined)?.totalMarksObtained ?? 0;
      if (marksB !== marksA) return marksB - marksA;
      return a.localeCompare(b);
    });
    const total = sortedIds.length;
    const pageIds = sortedIds.slice((page - 1) * pageSize, page * pageSize);

    const users = pageIds.length > 0
      ? await UserModel.find({
        _id: { $in: pageIds.map(oid) },
        institutionId: oid(scope.institutionId),
        role: 'teacher',
      }).select('name email').lean()
      : [];

    const userById = new Map(users.map((user) => [user._id.toString(), user]));
    const items: TeacherStatistics[] = pageIds.map((teacherId) => {
      const user = userById.get(teacherId);
      return {
        teacherId,
        teacherName: user?.name ?? null,
        teacherEmail: user?.email ?? null,
        answerSheetProcessing: toAnswerSheetStats(sheetRows.get(teacherId)),
        evaluations: toEvaluationStats(jobRows.get(teacherId)),
        marks: toMarksStats(resultRows.get(teacherId) as unknown as MarksRow | undefined),
      };
    });

    return { items, pagination: this.pagination(page, pageSize, total) };
  }

  private async paperIdsMatching(paperMatch: MongoMatch): Promise<Types.ObjectId[]> {
    const docs = await QuestionPaperModel.find(paperMatch).select('_id').lean();
    return docs.map((doc) => doc._id);
  }

  private async resolveSubjectRefs(scope: AnalyticsScope, filter: AnalyticsFilter): Promise<SubjectRefs> {
    if (!filter.subjectId) return NO_SUBJECT_REFS;
    const period = createdAtMatch(filter);
    const [exams, papers] = await Promise.all([
      ExamModel.find({
        institutionId: oid(scope.institutionId),
        ...period,
        subjectId: oid(filter.subjectId),
        ...(filter.examId ? { _id: oid(filter.examId) } : {}),
      }).select('_id').lean(),
      QuestionPaperModel.find({
        institutionId: oid(scope.institutionId),
        ...period,
        subjectId: oid(filter.subjectId),
        ...(filter.examId ? { examId: oid(filter.examId) } : {}),
        ...(filter.questionPaperId ? { _id: oid(filter.questionPaperId) } : {}),
      }).select('_id').lean(),
    ]);
    return {
      examIds: exams.map((exam) => exam._id),
      questionPaperIds: papers.map((paper) => paper._id),
    };
  }

  private async relevantPaperAndExamIds(
    scope: AnalyticsScope,
    filter: AnalyticsFilter,
    subjectRefs: SubjectRefs,
  ): Promise<[string[], string[]]> {
    const teacherOid = oid(filter.teacherId ?? scope.actorId);
    const base = tenantMatch(scope, { ...filter, teacherId: teacherOid.toString() }, subjectRefs);
    const [sheetPapers, sheetExams, jobPapers, jobExams, resultPapers, resultExams, createdPaperDocs] = await Promise.all([
      AnswerSheetModel.distinct('questionPaperId', base),
      AnswerSheetModel.distinct('examId', base),
      EvaluationJobModel.distinct('questionPaperId', base),
      EvaluationJobModel.distinct('examId', base),
      EvaluationResultModel.distinct('questionPaperId', base),
      EvaluationResultModel.distinct('examId', base),
      QuestionPaperModel.find({
        institutionId: oid(scope.institutionId),
        createdBy: teacherOid,
        ...createdAtMatch(filter),
        ...(filter.examId ? { examId: oid(filter.examId) } : {}),
        ...(filter.subjectId ? { subjectId: oid(filter.subjectId) } : {}),
        ...(filter.questionPaperId ? { _id: oid(filter.questionPaperId) } : {}),
      }).select('examId').lean(),
    ]);

    const paperIds = [
      ...new Set([
        ...sheetPapers,
        ...jobPapers,
        ...resultPapers,
        ...createdPaperDocs.map((paper) => paper._id),
      ].map((id) => id.toString())),
    ];
    const examIds = [
      ...new Set([
        ...sheetExams,
        ...jobExams,
        ...resultExams,
        ...createdPaperDocs.map((paper) => paper.examId),
      ].map((id) => id.toString())),
    ];
    return [paperIds, examIds];
  }

  private pagination(page: number, pageSize: number, total: number) {
    return {
      page,
      pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
    };
  }
}

function toStatusCounts<T extends string>(row: GroupedRow, statuses: readonly T[]): StatusCounts<T> {
  const byStatus = {} as Record<T, number>;
  for (const status of statuses) {
    byStatus[status] = row.statuses?.filter((value) => value === status).length ?? 0;
  }
  return { total: row.count, byStatus };
}
