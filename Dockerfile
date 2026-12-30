FROM node:22-slim AS web-builder

WORKDIR /web
COPY apps/web/package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY apps/web ./
RUN npm run build

FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOST=0.0.0.0 \
    CONVERTER_PORT=8088 \
    NO_BROWSER=1

WORKDIR /app

# Install LibreOffice (Writer/Calc/Impress) + Tesseract OCR (vie+eng) + Vietnamese fonts
RUN apt-get update -y && apt-get install -y --no-install-recommends \
    libreoffice-writer \
    libreoffice-calc \
    libreoffice-impress \
    tesseract-ocr \
    tesseract-ocr-vie \
    tesseract-ocr-eng \
    ffmpeg \
    libavcodec-extra \
    p7zip-full \
    libarchive-tools \
    fonts-dejavu \
    fonts-liberation \
    fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
COPY --from=web-builder /web/dist ./apps/web/dist

EXPOSE 8088

CMD ["uvicorn", "web.app:app", "--host", "0.0.0.0", "--port", "8088"]
