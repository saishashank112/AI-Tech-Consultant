def chunks(text: str, size: int = 620, overlap: int = 90) -> list[str]:
    if not 0 <= overlap < size:
        raise ValueError("Require 0 <= overlap < size")
    text = " ".join(text.split())
    start = 0
    result = {}
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            boundary = text.rfind(" ", start + max(size // 2, overlap + 1), end)
            if boundary > start:
                end = boundary
        result[text[start:end].strip()] = None
        if end == len(text):
            break
        start = end - overlap
    return list(result)
