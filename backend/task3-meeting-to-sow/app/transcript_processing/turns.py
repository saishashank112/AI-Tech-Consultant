import re
from dataclasses import dataclass

SPEAKER = re.compile(
    r"^(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s+)?([\w][\w .'-]{0,36}):\s+(.*)$"
)


@dataclass(frozen=True)
class Turn:
    id: int
    speaker: str
    text: str

    def render(self) -> str:
        return f"[{self.id}] {self.speaker}: {self.text}"


def split_turns(transcript: str, limit: int) -> list[Turn]:
    speaker = "Unknown"
    turns = []
    for line in transcript.splitlines():
        text = " ".join(line.split())
        if not text:
            continue
        match = SPEAKER.fullmatch(text)
        if match:
            speaker, text = match.groups()
        # Long utterances receive consecutive stable turn IDs with the same speaker.
        while text:
            stop = min(len(text), limit - 70)
            if stop < len(text):
                boundary = text.rfind(" ", 0, stop)
                if boundary > 0:
                    stop = boundary
            turns.append(Turn(len(turns) + 1, speaker, text[:stop]))
            text = text[stop:].lstrip()
    return turns


def windows(turns: list[Turn], limit: int, overlap: int) -> list[list[Turn]]:
    groups = []
    start = 0
    while start < len(turns):
        end, size = start, 0
        while end < len(turns) and (
            size + len(turns[end].render()) + 1 <= limit or end == start
        ):
            size += len(turns[end].render()) + 1
            end += 1
        groups.append(turns[start:end])
        if end == len(turns):
            break
        # Leave room for at least one new turn to avoid mostly repeated windows.
        start = max(start + 1, end - overlap)
        while (
            start < end
            and sum(len(turn.render()) + 1 for turn in turns[start : end + 1]) > limit
        ):
            start += 1
    return groups
