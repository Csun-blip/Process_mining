FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    graphviz \
    && rm -rf /var/lib/apt/lists/*

COPY ./shared /app/shared
RUN pip install --no-cache-dir -e /app/shared

COPY ./celery-worker/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY ./celery-worker /app

CMD ["celery", "-A", "celery_app", "worker", "--loglevel=info", "--concurrency=4", "-Q", "celery"]
