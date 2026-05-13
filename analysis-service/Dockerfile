FROM python:3.11-slim

WORKDIR /app

COPY ./shared /app/shared
RUN pip install --no-cache-dir -e /app/shared

COPY ./analysis-service/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY ./analysis-service /app

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8002"]
