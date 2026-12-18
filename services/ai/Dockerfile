FROM python:3.12-slim
RUN pip install --no-cache-dir uv==0.13.8
WORKDIR /app
COPY pyproject.toml uv.lock ./
COPY src ./src
RUN uv sync --frozen --no-dev && useradd --create-home app && mkdir /data && chown app /data
ENV PATH="/app/.venv/bin:$PATH" AI_JOBS_PATH=/data/ai-jobs.db
USER app
CMD ["uvicorn", "tracinglight_ai.api:api", "--host", "0.0.0.0", "--port", "8000"]
