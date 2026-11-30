# The digitizer service (docs/DIGITIZATION.md §5). Build from apps/digitizer:
#   docker build -t tuval-digitizer .
#   docker run --rm -p 127.0.0.1:8000:8000 -e DIGITIZER_SECRET=... -e DIGITIZER_STORAGE_HOSTS=... tuval-digitizer
FROM python:3.12-slim-bookworm

COPY --from=ghcr.io/astral-sh/uv:0.13.9 /uv /bin/uv

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

# Dependencies first, so code changes do not reinstall them.
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-project

COPY app ./app
COPY pipeline ./pipeline
# S1's segmentation model (ROADMAP 9.7): ONNX, run on the CPU by onnxruntime.
COPY models ./models

RUN useradd --system --uid 10001 --no-create-home digitizer
USER digitizer

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"]

CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--no-server-header"]
