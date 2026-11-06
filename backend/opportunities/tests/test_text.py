"""HTML from job boards becomes plain text with line breaks; no markup survives."""

from opportunities.text import html_to_text


def test_paragraphs_and_lists_become_lines():
    html = "<p>Somos <strong>Acme</strong>.</p><ul><li>Python</li><li>Django</li></ul><p>Fin</p>"
    assert html_to_text(html) == "Somos Acme.\n\n- Python\n- Django\n\nFin"


def test_entities_are_decoded_and_breaks_kept():
    assert html_to_text("A &amp; B<br>C&nbsp;D") == "A & B\nC D"


def test_scripts_styles_and_attributes_are_dropped():
    html = '<p onclick="x()">Hola</p><script>alert(1)</script><style>p{}</style><img src="x" onerror="y">'
    assert html_to_text(html) == "Hola"


def test_blank_input():
    assert html_to_text("") == ""
    assert html_to_text(None) == ""


def test_whitespace_is_collapsed():
    assert html_to_text("<p>  a \n\n  b  </p>\n\n\n<p>c</p>") == "a b\n\nc"
