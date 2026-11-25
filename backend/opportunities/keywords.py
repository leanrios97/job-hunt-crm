"""Keywords per dismissal category: what the postings of one category say that the others do not.

TF-IDF (scikit-learn) over title + description of the dismissed postings, unigrams and bigrams.
The text is lowercased, without accents, URLs, emails or numbers; tokens are letters only, at
least 3 of them; English (scikit-learn's list) and Spanish (stopwords_es.txt, shipped with the
code) stopwords are dropped before the bigrams are built. A term must appear in MIN_DF postings
overall and in 2 postings of the category.

A term's score is its mean TF-IDF weight inside the category minus its mean weight in the other
categories (only positive scores count): a word every dismissal shares, like "experiencia", does
not stand out. A category with fewer than MIN_DOCS postings gets no terms (too little data).

Pure and deterministic: no database, no network, the input order does not matter.
"""

import re
import unicodedata
from collections import Counter
from functools import cache
from pathlib import Path

import numpy as np
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer

TOP_TERMS = 10
MIN_DOCS = 5
MIN_DF = 2
MIN_CATEGORY_DOCS = 2
TOKEN_PATTERN = r"(?u)\b[a-z]{3,}\b"
STOPWORDS_FILE = Path(__file__).with_name("stopwords_es.txt")

_URL = re.compile(r"(?:https?://|www\.)\S+")
_EMAIL = re.compile(r"\S+@\S+")
_NUMBER = re.compile(r"\b\d+(?:[.,]\d+)*\b")
_TOKEN = re.compile(TOKEN_PATTERN)


def _plain(text):
    decomposed = unicodedata.normalize("NFKD", text or "")
    return "".join(c for c in decomposed if not unicodedata.combining(c)).lower()


def normalize(text):
    """Lowercase, no accents, URLs, emails or standalone numbers, single spaces."""
    plain = _plain(text)
    for pattern in (_URL, _EMAIL, _NUMBER):
        plain = pattern.sub(" ", plain)
    return " ".join(plain.split())


@cache
def spanish_stopwords():
    lines = STOPWORDS_FILE.read_text(encoding="utf-8").splitlines()
    return frozenset(normalize(line) for line in lines if line.strip() and not line.startswith("#"))


@cache
def _stopwords():
    # Only words the tokenizer can produce: scikit-learn warns about the others.
    words = {normalize(word) for word in ENGLISH_STOP_WORDS} | spanish_stopwords()
    return sorted(word for word in words if _TOKEN.fullmatch(word))


def _empty(docs, min_docs):
    return {"docs": docs, "enough_data": docs >= min_docs, "terms": []}


def extract(docs, top=TOP_TERMS, min_docs=MIN_DOCS):
    """{category: {docs, enough_data, terms: [{term, score, docs}]}} for `docs`, (category, text) pairs."""
    counts = Counter(category for category, _ in docs)
    result = {category: _empty(n, min_docs) for category, n in sorted(counts.items())}
    eligible = [category for category, entry in result.items() if entry["enough_data"]]
    if not eligible:
        return result
    items = sorted((category, normalize(text)) for category, text in docs)
    categories = np.array([category for category, _ in items])
    vectorizer = TfidfVectorizer(
        lowercase=False, token_pattern=TOKEN_PATTERN, stop_words=_stopwords(), ngram_range=(1, 2),
        min_df=MIN_DF, sublinear_tf=True,
    )
    try:
        matrix = vectorizer.fit_transform([text for _, text in items])
    except ValueError:  # no term survives (only stopwords, or nothing appears twice)
        return result
    terms = vectorizer.get_feature_names_out()
    for category in eligible:
        inside = categories == category
        mean_in = np.asarray(matrix[inside].mean(axis=0)).ravel()
        rest = matrix[~inside]
        mean_out = np.asarray(rest.mean(axis=0)).ravel() if rest.shape[0] else np.zeros(len(terms))
        scores = mean_in - mean_out
        present = np.asarray((matrix[inside] > 0).sum(axis=0)).ravel()
        ranked = sorted(
            (i for i in range(len(terms)) if scores[i] > 0 and present[i] >= MIN_CATEGORY_DOCS),
            key=lambda i: (-round(float(scores[i]), 6), terms[i]),
        )[:top]
        result[category]["terms"] = [
            {"term": str(terms[i]), "score": round(float(scores[i]), 4), "docs": int(present[i])} for i in ranked
        ]
    return result
