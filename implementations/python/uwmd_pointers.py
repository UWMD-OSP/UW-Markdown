"""RFC 6901 string pointers on the logical Envelope."""
import re


def resolve_pointer(root, path):
    """Follow literal members and canonical array indexes without selecting variants."""
    if path == "":
        return root
    if not isinstance(path, str) or not path.startswith("/") or re.search(r"~(?![01])", path):
        raise ValueError("Invalid JSON pointer")
    value = root
    for token in path[1:].split("/"):
        key = token.replace("~1", "/").replace("~0", "~")
        if isinstance(value, list):
            if (len(key) > len(str(len(value))) or not re.fullmatch(r"0|[1-9][0-9]*", key)
                    or int(key) >= len(value)):
                raise ValueError("Invalid JSON pointer array index")
            value = value[int(key)]
        elif isinstance(value, dict) and key in value:
            value = value[key]
        else:
            raise ValueError("Unresolved JSON pointer")
    return value
