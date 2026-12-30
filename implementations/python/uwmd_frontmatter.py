"""Format Appendix D restricted YAML, independently decoded from source bytes.

No YAML library, defaults, schema coercion, host date parser or underwriting
selection is involved. Tokens retain their original UTF-8 spans and spelling.
"""
from dataclasses import dataclass
import math
import re

from uwmd_source import JSON_NUMBER, NumberToken, SourceError, Span


class ScopeError(SourceError):
    code = "INVALID_FRONTMATTER_SCOPE"


def check_scopes(values):
    for key, allowed in (("financing_scope", ("all_equity", "financed")),
                         ("distribution_scope", ("single_owner", "waterfall"))):
        if key in values and values[key] not in allowed:
            error = ScopeError(f"Invalid frontmatter.{key}")
            error.path = "/frontmatter/" + key
            raise error


class FrontmatterError(SourceError):
    """Existing Format Appendix D refusal, not a new validation family."""

    code = "UNSUPPORTED_YAML_FEATURE"


@dataclass(frozen=True)
class FrontmatterSource:
    value: dict
    numbers: tuple[NumberToken, ...]


_ESCAPES = {
    "0": "\0", "a": "\a", "b": "\b", "t": "\t", "\t": "\t", "n": "\n", "v": "\v",
    "f": "\f", "r": "\r", "e": "\x1b", " ": " ", '"': '"', "/": "/",
    "\\": "\\", "N": "\x85", "_": "\xa0", "L": "\u2028", "P": "\u2029",
}
_DECIMAL = re.compile(r"[-+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?")
# Identify YAML numeric candidates; only the Format decimal subset is admitted.
_INTEGER = re.compile(r"0[xob][0-9a-f]+", re.ASCII | re.IGNORECASE)


def _quoted(text: str) -> tuple[str, int]:
    quote, output, position = text[0], [], 1
    while position < len(text):
        char = text[position]
        position += 1
        if char == quote:
            if quote == "'" and text[position:position + 1] == "'":
                output.append("'")
                position += 1
                continue
            return "".join(output), position
        if char == "\\" and quote == '"':
            if position == len(text):
                raise FrontmatterError("unfinished YAML escape")
            escape = text[position]
            position += 1
            if escape in "xuU":
                width = {"x": 2, "u": 4, "U": 8}[escape]
                digits = text[position:position + width]
                if len(digits) != width or re.fullmatch(r"[0-9a-fA-F]+", digits) is None:
                    raise FrontmatterError("malformed YAML Unicode escape")
                point = int(digits, 16)
                if point > 0x10ffff or 0xd800 <= point <= 0xdfff:
                    raise FrontmatterError("YAML escape is not a Unicode scalar")
                output.append(chr(point))
                position += width
            elif escape in _ESCAPES:
                output.append(_ESCAPES[escape])
            else:
                raise FrontmatterError("unsupported YAML escape")
        else:
            output.append(char)
    raise FrontmatterError("unclosed one-line YAML scalar")


def _scalar(text: str):
    """Return value and numeric spelling, if any; comments are not values."""
    text = text.strip(" \t")
    if text.startswith(("'", '"')):
        decoded, end = _quoted(text)
        tail = text[end:]
        if tail.strip(" \t") and re.fullmatch(r"[ \t]+#.*", tail) is None:
            raise FrontmatterError("content after quoted YAML scalar")
        return decoded, None
    text = re.split(r"[ \t]+#", text, maxsplit=1)[0].rstrip(" \t")
    if text.startswith("#") or text in ("", "~", "null", "Null", "NULL"):
        return None, None
    if text in ("true", "True", "TRUE", "false", "False", "FALSE"):
        return text.lower() == "true", None
    if text == "[]":
        return [], None
    if JSON_NUMBER.fullmatch(text):
        value = float(text)
        if not math.isfinite(value):
            raise FrontmatterError("non-finite YAML number")
        return value, text
    if _DECIMAL.fullmatch(text) or _INTEGER.fullmatch(text):
        raise FrontmatterError("invalid YAML number")
    if text.lower() in (".inf", "+.inf", "-.inf", ".nan"):
        raise FrontmatterError("non-finite YAML number")
    if (text[0] in "&*!|>{}[],%@`" or text in ("-", "?", ":") or text.endswith(":")
            or text.startswith(("? ", "- ", ": ")) or re.search(r":[ \t]", text)):
        raise FrontmatterError("YAML feature outside Appendix D")
    return text, None


def _mapping_entry(text: str) -> tuple[str, str, int]:
    if text.startswith(("'", '"')):
        key, end = _quoted(text)
        while end < len(text) and text[end] in " \t":
            end += 1
        if end == len(text) or text[end] != ":":
            raise FrontmatterError("expected colon after scalar mapping key")
    else:
        match = re.search(r":(?=[ \t]|$)", text)
        if match is None:
            raise FrontmatterError("expected YAML mapping entry")
        end = match.start()
        if re.search(r"[ \t]#", text[:end]):
            raise FrontmatterError("a comment ends the line before the mapping separator")
        key, token = _scalar(text[:end])
        if token is not None or not isinstance(key, str) or not key:
            raise FrontmatterError("mapping key must be a simple string")
    # An empty quoted scalar is a valid string key. Bare empty/non-string
    # keys have already refused above; do not conflate those source forms.
    if end + 1 < len(text) and text[end + 1] not in " \t":
        raise FrontmatterError("invalid YAML mapping delimiter")
    start = end + 1
    while start < len(text) and text[start] in " \t":
        start += 1
    return key, text[start:], start


def parse_frontmatter(raw: bytes, *, byte_offset: int = 0) -> FrontmatterSource:
    """Decode top-level entries and one mapping layer, including sequence items."""
    try:
        text = raw.decode("utf-8", errors="strict")
    except UnicodeDecodeError as error:
        raise FrontmatterError("frontmatter is not UTF-8") from error
    if any((ord(char) < 32 and char not in "\t\r\n") or 0x7f <= ord(char) <= 0x84
           or 0x86 <= ord(char) <= 0x9f or ord(char) in (0xfffe, 0xffff) for char in text):
        raise FrontmatterError("raw YAML character is not printable; use a quoted escape")
    rows, offset = [], byte_offset
    # str.splitlines also splits NEL/Unicode line separators and VT/FF. YAML
    # 1.2 physical line breaks are CR/LF; those printable Unicode characters
    # inside a quoted scalar must not become new mapping entries.
    for match in re.finditer(r"[^\r\n]*(?:\r\n|\r|\n|$)", text):
        raw_line = match.group()
        line = raw_line.rstrip("\r\n")
        if line.strip(" \t") and not line.lstrip(" \t").startswith("#"):
            indent = len(line) - len(line.lstrip(" "))
            if line[indent:].startswith("\t"):
                raise FrontmatterError("a tab is not YAML indentation")
            rows.append((indent, line[indent:], offset + indent))
        offset += len(raw_line.encode("utf-8"))
    values, tokens, index = {}, [], 0

    def assign(text, start, pointer):
        decoded, spelling = _scalar(text)
        if spelling is not None:
            leading = len(text) - len(text.lstrip(" \t"))
            begin = start + len(text[:leading].encode("utf-8"))
            tokens.append(NumberToken(pointer, spelling, Span(begin, begin + len(spelling.encode("utf-8")))))
        return decoded

    def child_pointer(parent, key):
        return parent + "/" + key.replace("~", "~0").replace("/", "~1")

    def is_item(text):
        return re.match(r"-(?:[ \t]|$)", text) is not None

    while index < len(rows):
        indent, line, start = rows[index]
        if indent:
            raise FrontmatterError("unexpected indented YAML entry")
        key, scalar, scalar_start = _mapping_entry(line)
        if key in values:
            raise FrontmatterError("duplicate decoded YAML mapping key")
        pointer = child_pointer("", key)
        index += 1
        # YAML 1.2 lets a sequence start at the indentation of its own key.
        sequence = index < len(rows) and is_item(rows[index][1])
        if index == len(rows) or rows[index][0] == 0 and not sequence:
            values[key] = assign(scalar, start + len(line[:scalar_start].encode("utf-8")), pointer)
            continue
        if scalar.strip(" \t") and not scalar.lstrip(" \t").startswith("#"):
            raise FrontmatterError("scalar entry cannot also contain nested entries")
        def map_entry(target, entry, entry_start, parent):
            item_key, item, item_offset = _mapping_entry(entry)
            if item_key in target:
                raise FrontmatterError("duplicate decoded nested YAML key")
            target[item_key] = assign(item, entry_start + len(entry[:item_offset].encode("utf-8")),
                                      child_pointer(parent, item_key))

        # Appendix D narrows a nested mapping to two spaces; a sequence keeps
        # YAML's own rule, one indentation for all of its entries.
        level = rows[index][0]
        if not sequence and level != 2:
            raise FrontmatterError("a nested mapping is indented by two spaces")
        nested = [] if sequence else {}
        while index < len(rows) and rows[index][0] == level:
            _, child, child_start = rows[index]
            if sequence != is_item(child):
                if level == 0:
                    break
                raise FrontmatterError("mixed YAML mapping and sequence")
            if sequence:
                item = child[1:].lstrip(" \t")
                item_offset = len(child) - len(item)
                item_start = child_start + len(child[:item_offset].encode("utf-8"))
                item_pointer = child_pointer(pointer, str(len(nested)))
                # Format 2.2a's modules example combines Appendix D's sequence
                # with one mapping layer. Continuations align with the first key.
                # A scalar item still cannot acquire a nested value.
                mapping, column = None, level + item_offset
                if item and not item.startswith("#"):
                    try:
                        _mapping_entry(item)
                        mapping = {}
                    except FrontmatterError:
                        pass
                    if mapping is not None and "\t" in child[1:item_offset]:
                        raise FrontmatterError("a tab is not YAML indentation")
                elif index + 1 < len(rows) and rows[index + 1][0] > level and not is_item(rows[index + 1][1]):
                    mapping, column = {}, rows[index + 1][0]
                if mapping is None:
                    nested.append(assign(item, item_start, item_pointer))
                    index += 1
                    if index < len(rows) and rows[index][0] > level:
                        raise FrontmatterError("scalar sequence item cannot contain nested entries")
                else:
                    if item and not item.startswith("#"):
                        map_entry(mapping, item, item_start, item_pointer)
                    index += 1
                    while index < len(rows) and rows[index][0] == column and not is_item(rows[index][1]):
                        _, continuation, continuation_start = rows[index]
                        map_entry(mapping, continuation, continuation_start, item_pointer)
                        index += 1
                    nested.append(mapping)
            else:
                map_entry(nested, child, child_start, pointer)
                index += 1
        if index < len(rows) and rows[index][0] != 0:
            raise FrontmatterError("unexpected YAML continuation indentation")
        values[key] = nested
    return FrontmatterSource(values, tuple(tokens))
