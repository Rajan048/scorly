"""Test numeric mismatch handling in evaluation_service"""
import sys, os
sys.path.append(os.path.abspath('d:/ai_evaluation-main'))

from backend.app.services.evaluation_service import evaluate_answer

def test_numeric_mismatch_zero_score():
    sim, marks = evaluate_answer('200 chocolates', 'Each child will get 8 chocolates. (40 ÷ 5 = 8)', 1)
    assert sim == 0.0
    assert marks == 0.0
