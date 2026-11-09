# Cloud-only worker image. Build and run this on an actual cloud platform (see README.md)
# -- never on a contributor's own machine, per the brief this was built against.
FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY worker.py .

ENTRYPOINT ["python", "worker.py"]
CMD ["--help"]
