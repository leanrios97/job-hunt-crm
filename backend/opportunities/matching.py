"""Preference filters and the rule-based fit score of a normalized posting.

Pure functions: no database, no network. `prefs` is anything with the SearchPreferences
fields; `posting` is the dict `getonboard.normalize` returns.

Reasons are stored as codes with parameters ({"code": "cv_skills", "params": {...}}) and
translated by the UI, so no user-facing text lives in the database.
"""

import re
import unicodedata

# Where the user can work from: country slugs (as Get on Board names them) and "latam",
# meaning postings open to the whole region.
LATAM = "latam"
SOUTH_AMERICA = {
    "argentina", "bolivia", "brazil", "chile", "colombia", "ecuador", "paraguay", "peru", "uruguay", "venezuela",
}
CENTRAL_AMERICA = {"costa_rica", "el_salvador", "guatemala", "honduras", "nicaragua", "panama"}
NORTH_AMERICA = {"mexico", "united_states", "canada"}
EUROPE = {"spain", "portugal"}
GEOGRAPHY = [LATAM, *sorted(SOUTH_AMERICA | CENTRAL_AMERICA | NORTH_AMERICA | EUROPE | {"dominican_republic"})]
# Get on Board region slugs that cover Latin America as a whole.
LATAM_REGIONS = {"latam", "latin_america", "south_america", "central_america", "caribbean"}
REGION_OF = {
    **dict.fromkeys(SOUTH_AMERICA, "south_america"),
    **dict.fromkeys(CENTRAL_AMERICA, "central_america"),
    **dict.fromkeys(NORTH_AMERICA, "north_america"),
    **dict.fromkeys(EUROPE, "europe"),
    "dominican_republic": "caribbean",
}
LATAM_COUNTRIES = SOUTH_AMERICA | CENTRAL_AMERICA | {"mexico", "dominican_republic"}

# Points per reason. The total is capped at 100.
POINTS = {
    "keyword_in_title": 30,
    "keyword_in_tags": 15,
    "keyword_in_description": 5,
    "salary_listed": 10,
    "salary_meets_minimum": 5,
    "remote": 10,
    "seniority_match": 10,
}
POINTS_PER_SKILL = 6
MAX_SKILL_POINTS = 36
MAX_LISTED_SKILLS = 5
MAX_SCORE = 100


def _plain(text):
    """Lowercase without accents, for matching "Ingeniería" with "ingenieria"."""
    decomposed = unicodedata.normalize("NFKD", text or "")
    return "".join(c for c in decomposed if not unicodedata.combining(c)).casefold()


def _contains(haystack, needle):
    """`needle` as a whole word of `haystack` (both already plain). Handles "c++", "node.js"."""
    needle = needle.strip()
    if not needle:
        return False
    return re.search(rf"(?<![\w]){re.escape(needle)}(?![\w])", haystack) is not None


def _allowed_regions(wanted):
    regions = set()
    for place in wanted:
        if place == LATAM:
            regions |= LATAM_REGIONS
        else:
            regions.add(REGION_OF.get(place, ""))
            if place in LATAM_COUNTRIES:
                regions |= {"latam", "latin_america"}
    regions.discard("")
    return regions


def _place_ok(posting, wanted):
    if not wanted:
        return True
    modality = posting.get("remote_modality")
    places = set(posting.get("countries") or [])
    if modality == "fully_remote":
        return True
    if modality == "remote_local":
        return bool(places & wanted) or bool(places & _allowed_regions(wanted))
    # An office (or hybrid) posting: the office must be in a wanted country.
    return not places or bool(places & wanted)


# Salary periods that convert to a monthly amount, and the divisor. Hourly pay has no safe
# conversion (hours per month vary) and other currencies need exchange rates: both stay
# "unknown", which never excludes a posting.
MONTHS_PER_PERIOD = {"monthly": 1, "yearly": 12}


def top_salary(posting):
    """The best monthly USD amount the posting offers (a yearly one divided by 12), or None."""
    months = MONTHS_PER_PERIOD.get(posting.get("salary_period"))
    if posting.get("salary_currency") != "USD" or months is None:
        return None
    top = posting.get("salary_max") or posting.get("salary_min")
    return None if top is None else top / months


# The preference filters, most decisive first: the order failures are reported in, and the one that
# picks a dismissal's category when several fail (dismissals.primary_category). Each name is also a
# DismissCategory value.
FILTER_PRIORITY = ("location", "work_mode", "seniority", "salary")


def _places_found(posting):
    """What a location failure reports: the places the posting names, or its remote modality."""
    return ", ".join(sorted(posting.get("countries") or [])) or posting.get("remote_modality") or ""


def filter_failures(posting, prefs):
    """Every preference filter the posting fails, in FILTER_PRIORITY order, as JSON-safe dicts
    {"filter": name, "expected": [what the preferences accept], "found": what the posting has}.
    Missing posting data never fails a filter; [] means it passes them all."""
    failures = []
    wanted_places = list(prefs.countries or [])
    if not _place_ok(posting, set(wanted_places)):
        failures.append({"filter": "location", "expected": wanted_places, "found": _places_found(posting)})
    if prefs.work_modes and posting.get("work_mode") and posting["work_mode"] not in prefs.work_modes:
        failures.append({"filter": "work_mode", "expected": list(prefs.work_modes), "found": posting["work_mode"]})
    if prefs.seniorities and posting.get("seniority") and posting["seniority"] not in prefs.seniorities:
        failures.append({"filter": "seniority", "expected": list(prefs.seniorities), "found": posting["seniority"]})
    if prefs.min_salary_usd:
        top = top_salary(posting)
        if top is not None and top < prefs.min_salary_usd:
            # Decimal is not JSON: the monthly amount as a whole number of dollars.
            failures.append({"filter": "salary", "expected": [prefs.min_salary_usd], "found": int(round(top))})
    return failures


def passes_filters(posting, prefs):
    """Whether the posting fits the preferences. Missing posting data never excludes it."""
    return not filter_failures(posting, prefs)


def _matched(keywords, text):
    return [k for k in keywords if _contains(text, _plain(k))]


def score(posting, prefs, skills):
    """(score 0-100, reasons) of a posting for the CV's `skills` (names)."""
    title = _plain(posting.get("title"))
    tags = " | ".join(_plain(t) for t in posting.get("tags") or [])
    description = _plain(posting.get("description"))
    everything = " | ".join((title, tags, description))
    keywords = [k for k in prefs.keywords or [] if k.strip()]
    reasons = []

    def add(code, points=None, **params):
        reasons.append({"code": code, "params": params, "points": POINTS[code] if points is None else points})

    in_title = _matched(keywords, title)
    in_tags = _matched(keywords, tags)
    if in_title:
        add("keyword_in_title", keywords=in_title)
    if in_tags:
        add("keyword_in_tags", keywords=in_tags)
    if not in_title and not in_tags:
        in_description = _matched(keywords, description)
        if in_description:
            add("keyword_in_description", keywords=in_description)

    seen = set()
    matched_skills = []
    for skill in skills:
        key = _plain(skill).strip()
        if key and key not in seen and _contains(everything, key):
            seen.add(key)
            matched_skills.append(skill)
    if matched_skills:
        points = min(len(matched_skills) * POINTS_PER_SKILL, MAX_SKILL_POINTS)
        add("cv_skills", points, skills=matched_skills[:MAX_LISTED_SKILLS], count=len(matched_skills))

    top = top_salary(posting)
    if posting.get("salary_min") is not None or posting.get("salary_max") is not None:
        add("salary_listed")
    if prefs.min_salary_usd and top is not None and top >= prefs.min_salary_usd:
        add("salary_meets_minimum", minimum=prefs.min_salary_usd)
    if posting.get("work_mode") == "remote" and "remote" in (prefs.work_modes or []):
        add("remote")
    if posting.get("seniority") and posting["seniority"] in (prefs.seniorities or []):
        add("seniority_match", seniority=posting["seniority"])

    total = min(sum(r.pop("points") for r in reasons), MAX_SCORE)
    return int(total), reasons
