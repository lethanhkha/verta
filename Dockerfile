FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    CONVERTER_PORT=8088 \
    NO_BROWSER=1

WORKDIR /app

# Install LibreOffice Writer + Vietnamese-friendly fonts for Word -> PDF -> PNG on Linux
RUN apt-get update -y && apt-get install -y --no-install-recommends \
    libreoffice-writer \
    fonts-dejavu \
    fonts-liberation \
    fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8088

CMD ["uvicorn", "web.app:app", "--host", "0.0.0.0", "--port", "8088"]
