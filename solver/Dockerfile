# LineIQ optimiser: FastAPI + OR-Tools CP-SAT. Only the API container calls it (compose network).
FROM python:3.12-slim
WORKDIR /app
COPY solver/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY solver/app ./app
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:4100/health')"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "4100"]
