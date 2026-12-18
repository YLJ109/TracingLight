FROM node:22-bookworm
WORKDIR /app
COPY package.json pnpm-lock.yaml .npmrc ./
RUN npm install -g pnpm@10.11.0 && pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
COPY tests ./tests
CMD ["node", "--import", "tsx", "--test", "tests/native-database.test.ts"]
