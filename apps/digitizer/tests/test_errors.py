import re
from pathlib import Path

from app.errors import ERROR_STATUS

SHARED_ERRORS = Path(__file__).parents[3] / "packages" / "shared" / "src" / "errors.ts"


def test_codes_match_the_shared_list():
    """The API maps these codes back (ROADMAP 9.4), so both sides agree on each status."""
    shared = dict(re.findall(r"^\s+([A-Z_]+): (\d{3}),", SHARED_ERRORS.read_text("utf-8"), re.M))
    for code, status in ERROR_STATUS.items():
        assert shared.get(code) == str(status), code
