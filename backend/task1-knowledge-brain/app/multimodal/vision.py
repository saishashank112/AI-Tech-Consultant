import base64

from app.scraping.source import media


def image_block(data: bytes) -> dict:
    if len(data) > 3_500_000:
        raise ValueError("Image exceeds limit")
    return {
        "type": "image",
        "source": {
            "type": "base64",
            "media_type": media(data),
            "data": base64.b64encode(data).decode("ascii"),
        },
    }
