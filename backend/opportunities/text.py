"""Job board HTML to plain text. The inbox renders text only: no markup is ever stored."""

import re
from html.parser import HTMLParser

# Tags that end a block; blocks are separated by a blank line.
BLOCK_TAGS = {"p", "div", "section", "article", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "table", "blockquote"}
LINE_TAGS = {"br", "li", "tr"}
SKIPPED_TAGS = {"script", "style", "template", "noscript"}
# Markers that survive the whitespace collapse, turned into line breaks at the end.
PARAGRAPH = "\x00P\x00"
LINE = "\x00L\x00"


class _Collector(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.skipping = 0

    def handle_starttag(self, tag, attrs):
        if tag in SKIPPED_TAGS:
            self.skipping += 1
        elif tag in BLOCK_TAGS:
            self.parts.append(PARAGRAPH)
        elif tag == "li":
            self.parts.append(LINE + "- ")
        elif tag in LINE_TAGS:
            self.parts.append(LINE)

    def handle_startendtag(self, tag, attrs):
        if tag in LINE_TAGS:
            self.parts.append(LINE)

    def handle_endtag(self, tag):
        if tag in SKIPPED_TAGS:
            self.skipping = max(self.skipping - 1, 0)
        elif tag in BLOCK_TAGS:
            self.parts.append(PARAGRAPH)

    def handle_data(self, data):
        if not self.skipping:
            self.parts.append(data)


def html_to_text(html):
    """Readable text: one line per list item or <br>, a blank line between blocks."""
    if not html:
        return ""
    collector = _Collector()
    collector.feed(html)
    collector.close()
    # Source whitespace (newlines included) carries no meaning in HTML: collapse it first.
    text = re.sub(r"\s+", " ", "".join(collector.parts).replace("\xa0", " "))
    blocks = []
    for block in text.split(PARAGRAPH):
        rows = [row.strip() for row in block.split(LINE)]
        rows = [row for row in rows if row]
        if rows:
            blocks.append("\n".join(rows))
    return "\n\n".join(blocks)
