import pytest

from app.scraping.source import allowed, sitemap
from tests.unit.test_source import XML


def test_invalid_feed():
    for xml in (
        "<urlset/>",
        XML.replace("support.brilliantdirectories.com", "invalid.example"),
    ):
        with pytest.raises(ValueError):
            sitemap(xml.encode())
    assert not allowed("https://support.brilliantdirectories.com.example.com/path")
    assert not allowed("https://s3.amazonaws.com/unrelated/file")
    assert not allowed("http://127.0.0.1/test")
