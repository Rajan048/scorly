import asyncio
import os
from app.database import init_db
from app.models.question_paper import Question
from app.models.evaluation import EvaluationResult

async def main():
    await init_db()
    questions = await Question.find().to_list()
    print(f"Total questions: {len(questions)}")
    target_q = None
    for q in questions:
        if "chocolate" in (q.question_text or "").lower() or "chocolate" in (q.reference_answer or "").lower():
            print(f"Found Question: id={q.id}, text={q.question_text}, ref={q.reference_answer}, marks={q.marks}")
            target_q = q

    evals = await EvaluationResult.find().to_list()
    print(f"Total evaluations: {len(evals)}")
    for e in evals:
        for q_id, s_ans in (e.answers or {}).items():
            if "200" in str(s_ans) or (target_q and str(target_q.id) == q_id):
                print(f"Eval {e.id}: student={e.student_name}, q_id={q_id}, ans={s_ans}, mark={e.marks.get(q_id)}, sim={e.similarity_scores.get(q_id)}")

if __name__ == "__main__":
    asyncio.run(main())
