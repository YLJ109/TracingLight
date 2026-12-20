FROM node:24-bookworm-slim
WORKDIR /app
ENV PNPM_HOME=/pnpm
ENV PATH=/pnpm:$PATH
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-docx && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@10.11.0
COPY package.json pnpm-lock.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && mkdir -p data public/uploads && chown node:node data public/uploads
USER node
ENV NODE_ENV=production TL_HOST=0.0.0.0 PORT=5000 DATABASE_PATH=/app/data/tracinglight.db
EXPOSE 5000
ENTRYPOINT ["sh","services/container/start.sh"]
