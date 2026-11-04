"""Reads model prices from Anthropic's pricing page (its Markdown version).

Pure functions: fetching lives in prices.py, so this is tested on a saved copy.

The page has a "## Model pricing" table with the columns Model, Base input tokens,
5m cache writes, 1h cache writes, Cache hits and refreshes, Output tokens, prices
written as "$4 / MTok", and footnotes as "<sup>N text</sup>" lines below it.
"""

import datetime as dt
import re
from dataclasses import dataclass, field
from decimal import Decimal

# The page people read, and its Markdown version that the refresh fetches.
PRICING_PAGE_URL = "https://platform.claude.com/docs/en/about-claude/pricing"
PRICING_URL = f"{PRICING_PAGE_URL}.md"

# The page is fetched from the network: every pattern below is bounded (no unbounded
# repetition that can rescan the rest of the text), and the section they run on is capped,
# so a hostile page costs linear time.
MAX_SECTION_CHARS = 200_000
# A price above this is a misread, not a price.
MAX_PRICE_PER_MTOK = Decimal(1000)

SECTION = re.compile(r"^##[ \t]+Model pricing[ \t]*$", re.IGNORECASE | re.MULTILINE)
NEXT_SECTION = re.compile(r"^##\s", re.MULTILINE)
LINK = re.compile(r"\[([^\[\]]{0,300})\]\([^()]{0,500}\)")
PARENTHESES = re.compile(r"\([^()]{0,300}\)")
TAG = re.compile(r"<[^<>]{1,200}>")
SUP = re.compile(r"<sup>\s{0,5}(\d{1,3})\s{0,5}</sup>")
# Up to five integer digits and six decimals, not followed by more of a number.
PRICE = re.compile(r"\$\s{0,3}(\d{1,5}(?:\.\d{1,6})?)(?![\d,.])")
# A footnote ends at its </sup>, never past the next <sup>.
FOOTNOTE = re.compile(r"<sup>\s{0,5}(\d{1,3})\s{1,5}((?:(?!<sup>).){1,2000}?)</sup>", re.DOTALL)
DATE_PHRASE = re.compile(
    r"\b(?:effective|starting|beginning|as of)\s+(?:on\s+|from\s+)?"
    r"((?:January|February|March|April|May|June|July|August|September|October|November|December)"
    r"\s+\d{1,2},\s+\d{4})",
    re.IGNORECASE,
)

# Column keys in the order ParsedPrice uses them, and the header words that find them.
COLUMNS = {
    "input": ("base input",),
    "cache_write_5m": ("5m cache",),
    "cache_write_1h": ("1h cache",),
    "cache_read": ("cache hits",),
    "output": ("output",),
}


class PricingPageError(Exception):
    """The page has no model pricing table this parser can read."""


@dataclass(frozen=True)
class ParsedPrice:
    model: str
    input: Decimal
    output: Decimal
    cache_write_5m: Decimal
    cache_write_1h: Decimal
    cache_read: Decimal
    # A date the page gives for this row's price (from a footnote), if any.
    effective_from: dt.date | None = None


@dataclass
class ParseResult:
    prices: list[ParsedPrice] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)


def model_id(name):
    """'Claude Sonnet 5.5' -> 'claude-sonnet-5-5'."""
    words = re.sub(r"\s+", " ", name).strip().lower().replace(".", "-")
    return words.replace(" ", "-")


def _cells(line):
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def _section(markdown):
    match = SECTION.search(markdown)
    if not match:
        raise PricingPageError("The page has no 'Model pricing' section.")
    # One character past the cap is enough to tell a section that is too large.
    rest = markdown[match.end(): match.end() + MAX_SECTION_CHARS + 1]
    end = NEXT_SECTION.search(rest)
    section = rest[: end.start()] if end else rest
    if len(section) > MAX_SECTION_CHARS:
        raise PricingPageError(f"The 'Model pricing' section is too large (over {MAX_SECTION_CHARS} characters).")
    return section


def _footnotes(section):
    return {number: TAG.sub("", text) for number, text in FOOTNOTE.findall(section)}


def _footnote_date(cell_text, footnotes):
    for number in SUP.findall(cell_text):
        match = DATE_PHRASE.search(footnotes.get(number, ""))
        if match:
            return dt.datetime.strptime(match.group(1).title(), "%B %d, %Y").date()
    return None


def _columns(header):
    names = [c.lower() for c in header]
    positions = {}
    for key, words in COLUMNS.items():
        for index, name in enumerate(names):
            if any(w in name for w in words):
                positions[key] = index
                break
        else:
            raise PricingPageError(f"The pricing table has no '{words[0]}' column.")
    return positions


def _skip(name_cell):
    lowered = name_cell.lower()
    # Retired models; Haiku 5.5's higher tier for long prompts (the base row is kept).
    return "retired" in lowered or re.search(r"\bover [\d,]{1,15} tokens\b", lowered) is not None


def parse(markdown):
    """Every current model's prices on the page. Raises PricingPageError without a table."""
    section = _section(markdown)
    rows = [line for line in section.splitlines() if line.strip().startswith("|")]
    if len(rows) < 3:
        raise PricingPageError("The 'Model pricing' section has no table.")
    positions = _columns(_cells(rows[0]))
    footnotes = _footnotes(section)
    result = ParseResult()
    for line in rows[2:]:
        cells = _cells(line)
        if not cells or _skip(cells[0]):
            continue
        name = PARENTHESES.sub("", TAG.sub("", SUP.sub("", LINK.sub(r"\1", cells[0])))).strip()
        if not name.lower().startswith("claude"):
            continue
        try:
            values = {}
            for key, index in positions.items():
                found = PRICE.search(cells[index])
                if not found:
                    raise ValueError(f"no price in '{cells[index]}'")
                value = Decimal(found.group(1))
                if value > MAX_PRICE_PER_MTOK:
                    raise ValueError(f"price {value} is above ${MAX_PRICE_PER_MTOK} / MTok")
                values[key] = value
        except (IndexError, ValueError) as exc:
            result.errors.append(f"{name}: {exc}")
            continue
        # A footnote on the model name or on any of its prices.
        date = None
        for index in (0, *positions.values()):
            date = date or _footnote_date(cells[index], footnotes)
        result.prices.append(ParsedPrice(model=model_id(name), effective_from=date, **values))
    if not result.prices:
        raise PricingPageError("No model prices could be read from the table.")
    return result
