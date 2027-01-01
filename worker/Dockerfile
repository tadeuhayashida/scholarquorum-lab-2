FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080

WORKDIR /app

COPY pyproject.toml ./
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir "astropy==8.0.3" "numpy==2.6.0" "fastapi>=0.115,<1.0" "uvicorn>=0.32,<1.0"

COPY worker/ ./worker/

RUN useradd --create-home --shell /usr/sbin/nologin sqworker && \
    chown -R sqworker:sqworker /app
USER sqworker

EXPOSE 8080

CMD ["sh", "-c", "uvicorn worker.server:app --host 0.0.0.0 --port ${PORT} --workers 1"]
