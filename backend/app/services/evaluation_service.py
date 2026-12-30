"""Service for evaluating student answers using hybrid keyword, numerical, and semantic analysis."""
import logging
import re
import os
from typing import Optional, List, Tuple
from ..config import get_settings

settings = get_settings()

model = None
HAS_MODEL = False

try:
    from sentence_transformers import SentenceTransformer, util
    logging.info("Loading sentence-transformers model...")
    try:
        model = SentenceTransformer('paraphrase-MiniLM-L6-v2', local_files_only=True)
        HAS_MODEL = True
        logging.info("Loaded sentence-transformers model from local cache.")
    except Exception as e_local:
        logging.info(f"Local model load skipped ({e_local}), attempting online fetch...")
        model = SentenceTransformer('paraphrase-MiniLM-L6-v2')
        HAS_MODEL = True
        logging.info("Loaded sentence-transformers model successfully.")
except Exception as e:
    HAS_MODEL = False
    logging.warning(f"sentence-transformers model could not be loaded: {e}. Similarity evaluation will fail.")

# Unit normalization mapping
UNIT_MAP = {
    "centimetres": "cm",
    "centimeter": "cm",
    "centimetre": "cm",
    "centimeters": "cm",
    "metres": "m",
    "meter": "m",
    "metre": "m",
    "meters": "m",
    "kilometres": "km",
    "kilometer": "km",
    "kilometre": "km",
    "kilometers": "km",
    "millimetres": "mm",
    "millimeter": "mm",
    "millimetre": "mm",
    "millimeters": "mm",
    "grams": "g",
    "gram": "g",
    "kilograms": "kg",
    "kilogram": "kg",
    "seconds": "s",
    "second": "s",
    "sec": "s",
    "secs": "s",
    "minutes": "min",
    "minute": "min",
    "hours": "h",
    "hour": "h",
    "hr": "h",
    "hrs": "h",
    "litres": "l",
    "litre": "l",
    "liter": "l",
    "liters": "l",
    "millilitres": "ml",
    "millilitre": "ml",
    "milliliter": "ml",
    "milliliters": "ml",
}

STOP_WORDS = {
    "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
    "in", "on", "at", "to", "for", "of", "with", "by", "about", "against",
    "between", "into", "through", "during", "before", "after", "above",
    "below", "from", "up", "down", "it", "its", "that", "this", "these",
    "those", "and", "or", "as", "if"
}

def clean_tokens(text: str) -> List[str]:
    """Tokenize and normalize text, standardizing units and stripping formatting."""
    t = re.sub(r'(?<=\D)[.,;:!?()\[\]{}"\']|[.,;:!?()\[\]{}"\'](?=\D)|[.,;:!?()\[\]{}"\']$', ' ', text.lower())
    tokens = t.split()
    normalized = []
    for tok in tokens:
        clean_tok = tok.strip(".,;:!?()[]{}\"'`*")
        if not clean_tok:
            continue
        mapped = UNIT_MAP.get(clean_tok, clean_tok)
        normalized.append(mapped)
    return normalized

def extract_numbers(text: str) -> List[str]:
    """Extract numbers including integers, decimals, and simple fractions."""
    return re.findall(r'-?\b\d+(?:\.\d+)?(?:/\d+)?\b', text)

def extract_core_answer(text: str) -> Optional[str]:
    """Extract primary answer if wrapped in Answer: or markdown bolding/code blocks."""
    m = re.search(r'(?:\*\*Answer:\*\*|Answer:)\s*[`*]*([^`*\(\n\r]+)', text, re.IGNORECASE)
    if m:
        val = m.group(1).strip()
        if val:
            return val
    return None

def evaluate_answer(
    student_answer: str,
    reference_answer: str,
    max_marks: float,
    mode: Optional[str] = None
) -> Tuple[float, float]:
    """
    Computes hybrid similarity and assigned marks between student and reference answer.
    Combines exact match, numerical equivalence, unit normalization,
    keyword recall, and semantic sentence-transformer embeddings.
    Returns (similarity_score, marks_obtained).
    """
    if not student_answer or not reference_answer:
        return 0.0, 0.0

    eval_mode = mode or getattr(settings, "EVALUATION_MODE", "medium").lower()

    s_clean = student_answer.strip()
    r_clean = reference_answer.strip()

    # 1. Exact raw match
    if s_clean.lower() == r_clean.lower():
        return 1.0, float(max_marks)

    s_tokens = clean_tokens(s_clean)
    r_tokens = clean_tokens(r_clean)

    s_norm = " ".join(s_tokens)
    r_norm = " ".join(r_tokens)

    # 2. Exact normalized match (e.g., '100 cm' vs '100 centimetres')
    if s_norm == r_norm:
        return 1.0, float(max_marks)

    # 3. Check against extracted core answer if reference is verbose
    core_ref = extract_core_answer(r_clean)
    if core_ref:
        core_tokens = clean_tokens(core_ref)
        if core_tokens and " ".join(core_tokens) == s_norm:
            return 1.0, float(max_marks)
        core_numbers = extract_numbers(core_ref)
        s_numbers = extract_numbers(s_clean)
        if core_numbers and s_numbers and set(core_numbers) == set(s_numbers):
            return 1.0, float(max_marks)

    # 4. Numerical and Short-Answer Matching (enhanced numeric mismatch handling)
    r_numbers = extract_numbers(r_clean)
    s_numbers = extract_numbers(s_clean)
    is_short_ref = len(r_tokens) <= 6

    if r_numbers:
        r_num_set = set(r_numbers)
        s_num_set = set(s_numbers)
        if r_num_set == s_num_set:
            # Exact numeric match – full marks (or partial for short refs as before)
            if is_short_ref:
                r_non_nums = [t for t in r_tokens if t not in r_num_set and t not in STOP_WORDS]
                s_non_nums = [t for t in s_tokens if t not in s_num_set and t not in STOP_WORDS]
                if not r_non_nums or set(r_non_nums).issubset(set(s_non_nums)) or not s_non_nums:
                    return 1.0, float(max_marks)
                overlap = len(set(r_non_nums).intersection(set(s_non_nums))) / len(set(r_non_nums))
                if overlap >= 0.5:
                    return 1.0, float(max_marks)
            # For longer references, exact numeric match yields full marks directly
            return 1.0, float(max_marks)
        else:
            # Numeric mismatch – assign zero regardless of reference length
            return 0.0, 0.0

    # 5. Short Phrase & Containment Matching
    s_phrase = " ".join(s_tokens)
    r_phrase = " ".join(r_tokens)

    # Reference is short and contained in student answer (e.g. ref '100', student '100 centimetres')
    if is_short_ref and r_phrase in s_phrase:
        if r_numbers:
            if set(r_numbers).issubset(set(s_numbers)):
                return 1.0, float(max_marks)
        else:
            return 1.0, float(max_marks)

    # Student answer is short and contained in reference answer (e.g. student '40 pencils', ref 'Rahul now has 40 pencils...')
    if len(s_tokens) <= 5 and s_phrase in r_phrase:
        if any(t not in STOP_WORDS for t in s_tokens):
            if s_numbers:
                if set(s_numbers).issubset(set(r_numbers)):
                    return 1.0, float(max_marks)
            else:
                return 1.0, float(max_marks)

    # 6. Keyword Overlap / Recall
    r_keywords = [t for t in r_tokens if t not in STOP_WORDS]
    s_keywords = [t for t in s_tokens if t not in STOP_WORDS]

    if r_keywords:
        keyword_overlap = sum(1 for kw in r_keywords if kw in s_keywords) / len(r_keywords)
    else:
        keyword_overlap = 1.0 if s_tokens == r_tokens else 0.5

    # 7. Semantic Embedding Similarity
    sem_sim = 0.0
    if HAS_MODEL:
        emb1 = model.encode(s_clean, convert_to_tensor=True)
        emb2 = model.encode(r_clean, convert_to_tensor=True)
        cos_score = util.cos_sim(emb1, emb2)
        sem_sim = float(cos_score[0][0])
        sem_sim = max(0.0, min(1.0, sem_sim))

    # 8. Hybrid Score Blending
    if is_short_ref:
        blended_sim = max(sem_sim, keyword_overlap)
    else:
        blended_sim = 0.65 * sem_sim + 0.35 * keyword_overlap

    # 9. Strictness Mode Thresholding
    if eval_mode == "strict":
        full_thresh = 0.88
        zero_thresh = 0.25
    elif eval_mode == "lenient":
        full_thresh = 0.75
        zero_thresh = 0.15
    else:  # medium
        full_thresh = 0.80
        zero_thresh = 0.20

    if blended_sim >= full_thresh:
        marks = float(max_marks)
    elif blended_sim <= zero_thresh:
        marks = 0.0
    else:
        norm_score = (blended_sim - zero_thresh) / (full_thresh - zero_thresh)
        marks = round(norm_score * max_marks, 2)

    return round(blended_sim, 2), marks
