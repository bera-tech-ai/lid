FROM node:20-bookworm-slim
RUN apt-get update && apt-get install -y ffmpeg python3 python3-pil fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
ENV PORT=8099
EXPOSE 8099
CMD ["node","server.js"]
