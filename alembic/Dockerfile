FROM python:3.11-slim

WORKDIR /app

RUN pip install --no-cache-dir alembic psycopg2-binary sqlalchemy pydantic

COPY ./shared /app/shared
RUN pip install --no-cache-dir -e /app/shared

COPY ./alembic /app/alembic
COPY ./alembic/alembic.ini /app/alembic.ini

CMD ["alembic", "-c", "/app/alembic.ini", "upgrade", "head"]
